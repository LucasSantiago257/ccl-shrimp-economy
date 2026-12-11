package br.com.camarao.report;

import br.com.camarao.shared.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

@Service
public class ReportService {
    private final Sql sql;
    public ReportService(Sql sql) { this.sql=sql; }
    public Flux<Map<String,Object>> lots(LocalDate from, LocalDate to) {
        Rules.require(!from.isAfter(to) && ChronoUnit.DAYS.between(from,to)<=3660,"Informe um período válido de até dez anos.");
        // Old movements had no lot ID. Consolidate those events by product under Saldo anterior.
        return sql.all("""
            WITH lot_events AS (
                SELECT COALESCE(m.lot_id, initial.id, previous.id) AS lot_id,
                       e.type, e.quantity_delta, e.occurred_at
                FROM stock_events e
                LEFT JOIN stock_movements m ON m.id=e.source_movement_id
                LEFT JOIN opening_stock s ON e.source_movement_id IS NULL AND s.id=e.id
                LEFT JOIN stock_lots initial ON initial.product_id=e.product_id
                    AND initial.origin='OPENING' AND initial.origin_id=s.opening_id
                LEFT JOIN stock_lots previous ON previous.product_id=e.product_id
                    AND previous.origin='PREVIOUS' AND previous.origin_id=0
                    AND m.lot_id IS NULL AND initial.id IS NULL
                WHERE e.occurred_at<:to
            ), lot_totals AS (
                SELECT lot_id, SUM(quantity_delta) AS remaining_kg,
                       SUM(CASE WHEN type='SALE' AND occurred_at>=:from THEN -quantity_delta ELSE 0 END) AS sold_kg,
                       MAX(occurred_at) AS last_movement
                FROM lot_events WHERE lot_id IS NOT NULL GROUP BY lot_id
            )
            SELECT l.id AS lot_id, p.name AS product_name, l.origin AS lot_origin,
                   l.origin_id AS lot_document,
                   CASE WHEN l.origin<>'PREVIOUS' THEN l.received_at END AS received_at,
                   t.sold_kg, t.remaining_kg
            FROM lot_totals t JOIN stock_lots l ON l.id=t.lot_id
            JOIN products p ON p.id=l.product_id
            WHERE t.remaining_kg<>0 OR t.last_movement>=:from
            ORDER BY p.name, l.received_at, l.id
            """,Map.of("from",Rules.start(from),"to",Rules.start(to.plusDays(1))));
    }
    @Transactional(readOnly=true)
    public Mono<Map<String,Object>> report(LocalDate from,LocalDate to) {
        Rules.require(!from.isAfter(to) && ChronoUnit.DAYS.between(from,to)<=3660,"Informe um período válido de até dez anos.");
        var start=Rules.start(from); var end=Rules.start(to.plusDays(1));
        String query="""
            SELECT
              (SELECT COALESCE(SUM(gross_total),0) FROM sale_events WHERE occurred_at>=:from AND occurred_at<:to) AS gross_revenue,
              (SELECT COALESCE(SUM(discount_amount),0) FROM sale_events WHERE occurred_at>=:from AND occurred_at<:to) AS discounts,
              (SELECT COALESCE(SUM(total),0) FROM sale_events WHERE occurred_at>=:from AND occurred_at<:to) AS revenue,
              (SELECT COALESCE(SUM(cost_total),0) FROM sale_events WHERE occurred_at>=:from AND occurred_at<:to) AS cost_of_goods,
              (SELECT COALESCE(SUM(total),0) FROM purchase_events WHERE occurred_at>=:from AND occurred_at<:to) AS purchases,
              (SELECT COALESCE(SUM(total),0) FROM expense_events WHERE occurred_at>=:from AND occurred_at<:to) AS expenses,
              (SELECT COALESCE(-SUM(value_delta),0) FROM stock_events WHERE type='LOSS' AND occurred_at>=:from AND occurred_at<:to) AS losses,
              (SELECT COALESCE(SUM(IF(m.correction_id IS NULL,i.quantity,-i.quantity)),0)
                FROM stock_events m JOIN purchase_items i ON i.id=m.purchase_item_id
                WHERE m.type='PURCHASE' AND m.occurred_at>=:from AND m.occurred_at<:to) AS purchased_kg,
              (SELECT COALESCE(-SUM(quantity_delta),0) FROM stock_events WHERE type='SALE' AND occurred_at>=:from AND occurred_at<:to) AS sold_kg,
              (SELECT COALESCE(-SUM(quantity_delta),0) FROM stock_events WHERE type='LOSS' AND occurred_at>=:from AND occurred_at<:to) AS lost_kg,
              (SELECT COALESCE(SUM(amount),0) FROM settlement_events WHERE direction='IN' AND occurred_at>=:from AND occurred_at<:to) AS received,
              (SELECT COALESCE(SUM(amount),0) FROM settlement_events WHERE direction='OUT' AND occurred_at>=:from AND occurred_at<:to) AS paid,
              (SELECT COALESCE(SUM(CASE WHEN direction='IN' THEN amount ELSE -amount END),0) FROM cash_events WHERE occurred_at<:from) AS opening_cash,
              (SELECT COALESCE(SUM(amount),0) FROM cash_events WHERE origin='OPENING' AND occurred_at>=:from AND occurred_at<:to) AS initial_cash,
              (SELECT COALESCE(SUM(CASE WHEN direction='IN' THEN amount ELSE -amount END),0) FROM cash_events WHERE occurred_at<:to) AS closing_cash,
              (SELECT COALESCE(SUM(IF(t.cancelled_at<:to,0,t.amount)-COALESCE(a.paid,0)),0) FROM title_positions t
                LEFT JOIN (SELECT a.title_id,SUM(a.amount) paid FROM allocation_events a WHERE a.occurred_at<:to GROUP BY a.title_id) a ON a.title_id=t.id
                WHERE t.nature='RECEIVABLE' AND t.issued_at<:to) AS receivables,
              (SELECT COALESCE(SUM(IF(t.cancelled_at<:to,0,t.amount)-COALESCE(a.paid,0)),0) FROM title_positions t
                LEFT JOIN (SELECT a.title_id,SUM(a.amount) paid FROM allocation_events a WHERE a.occurred_at<:to GROUP BY a.title_id) a ON a.title_id=t.id
                WHERE t.nature='PAYABLE' AND t.issued_at<:to) AS payables,
              (SELECT COALESCE(SUM(IF(t.cancelled_at<:to,0,t.amount)-COALESCE(a.paid,0)),0) FROM title_positions t
                LEFT JOIN (SELECT a.title_id,SUM(a.amount) paid FROM allocation_events a WHERE a.occurred_at<:to GROUP BY a.title_id) a ON a.title_id=t.id
                WHERE (t.purchase_id IS NOT NULL OR t.opening_purchase=TRUE) AND t.issued_at<:to) AS purchase_payables
            """;
        return sql.one(query,Map.of("from",start,"to",end)).flatMap(metrics -> {
            var m=new LinkedHashMap<String,Object>(metrics);
            BigDecimal gross=Sql.decimal(metrics,"revenue").subtract(Sql.decimal(metrics,"cost_of_goods"));
            m.put("gross_profit",gross);
            m.put("operating_result",gross.subtract(Sql.decimal(metrics,"expenses")).subtract(Sql.decimal(metrics,"losses")));
            m.put("cash_flow",Sql.decimal(metrics,"received").subtract(Sql.decimal(metrics,"paid")));
            return sql.all("SELECT p.id,p.name,COALESCE(SUM(m.quantity_delta),0) AS quantity,COALESCE(SUM(m.value_delta),0) AS stock_value FROM products p "
                +"LEFT JOIN stock_events m ON m.product_id=p.id AND m.occurred_at<:to GROUP BY p.id ORDER BY p.name",Map.of("to",end)).collectList()
                .map(stock -> Map.<String,Object>of("from",from,"to",to,"timezone",Rules.ZONE.toString(),"metrics",m,"stock",stock));
        });
    }
}
