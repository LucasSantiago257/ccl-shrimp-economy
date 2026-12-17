package br.com.camarao.stock;

import br.com.camarao.shared.*;
import br.com.camarao.closing.PeriodGuard;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

@Service
public class StockOperations {
    public record Loss(@Positive long productId,@NotNull @DecimalMin("0.001") @Digits(integer=10,fraction=3) BigDecimal quantity,
        @NotBlank @Size(max=250) String reason, @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) @Positive Long lotId) {public Loss(long p,BigDecimal q,String r){this(p,q,r,null);} }
    private final Sql sql;
    private final StockService stock;
    private final Idempotency idempotency;
    private final PeriodGuard periods;
    public StockOperations(Sql sql,StockService stock,Idempotency idempotency,PeriodGuard periods) { this.sql=sql;this.stock=stock;this.idempotency=idempotency;this.periods=periods; }
    @Transactional
    public Mono<Map<String,Long>> loss(String key,Loss loss,String actor) {
        return idempotency.run(key,"LOSS",loss,actor,() -> periods.requireOpenDay().flatMap(now -> stock.consume(loss.productId(),loss.quantity(),loss.lotId()).flatMap(cost ->
            sql.insert("INSERT INTO stock_movements(product_id,type,quantity_delta,value_delta,lot_id,reason,occurred_at,created_by) VALUES(:product,'LOSS',:quantity,:value,:lot,:reason,:at,:actor)",
                Map.of("product",loss.productId(),"quantity",loss.quantity().negate(),"value",cost.totalCost().negate(),"lot",cost.lotId(),"reason",loss.reason().trim(),"at",now,"actor",actor)))));
    }
    public Flux<Map<String,Object>> lots(long product,boolean history) {
        return sql.all("SELECT *,IF(quantity=0,0,stock_value/quantity) AS unit_cost FROM stock_lots WHERE product_id=:p AND (:history=1 OR quantity>0) AND (origin<>'PREVIOUS' OR quantity>0) ORDER BY received_at,id", Map.of("p",product,"history",history?1:0));
    }
    public Mono<PageResult> movements(long productId,PageQuery page) {
        return sql.page("SELECT m.id,m.type,m.product_id,m.quantity_delta,COALESCE(src.value_delta,m.value_delta) AS value_delta,"
            +"m.reason,m.occurred_at,m.created_by,m.event_key,p.name AS product_name FROM stock_events m "
            +"LEFT JOIN stock_movements src ON src.id=m.source_movement_id LEFT JOIN correction_stock cs ON cs.movement_id=src.id "
            +"JOIN products p ON p.id=m.product_id WHERE cs.id IS NULL AND m.correction_id IS NULL "
            +"AND (m.type<>'OPENING' OR (m.quantity_delta>0 AND NOT EXISTS(SELECT 1 FROM opening_stock os JOIN opening_reversals r ON r.opening_id=os.opening_id WHERE os.id=m.id))) "
            +"AND (:product=0 OR m.product_id=:product) AND (p.name LIKE :q ESCAPE '!' OR p.code LIKE :q ESCAPE '!' OR m.reason LIKE :q ESCAPE '!')",
            "m.occurred_at DESC,m.id DESC,m.event_key",Map.of("product",productId,"q",page.like()),page);
    }
}
