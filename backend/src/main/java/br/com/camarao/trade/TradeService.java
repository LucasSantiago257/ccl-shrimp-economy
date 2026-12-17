package br.com.camarao.trade;

import br.com.camarao.catalog.CatalogService;
import br.com.camarao.closing.PeriodGuard;
import br.com.camarao.finance.FinanceService;
import br.com.camarao.shared.*;
import br.com.camarao.stock.StockService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.LocalDate;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

@Service
public class TradeService {
    public record Item(@Positive long productId,
        @NotNull @DecimalMin("0.001") @Digits(integer=10,fraction=3) BigDecimal quantity,
        @NotNull @DecimalMin("0.000001") @Digits(integer=12,fraction=6) BigDecimal unitPrice,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
        @DecimalMin("0.001") @Digits(integer=10,fraction=3) BigDecimal boxCount,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
        @DecimalMin("0.001") @Digits(integer=6,fraction=3) BigDecimal boxWeightKg, @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) @Positive Long lotId, @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) @DecimalMin("0.000001") @Digits(integer=12,fraction=6) BigDecimal suggestedPrice,
        @JsonInclude(JsonInclude.Include.NON_NULL) @DecimalMin("0") @Digits(integer=6,fraction=3) BigDecimal gainPerBoxKg,
        @JsonInclude(JsonInclude.Include.NON_NULL) @DecimalMin("0.001") @Digits(integer=6,fraction=3) BigDecimal gainBoxWeightKg) {
        public Item(long p,BigDecimal q,BigDecimal u,BigDecimal b,BigDecimal w){this(p,q,u,b,w,null,null,null,null);}
        public Item(long productId,BigDecimal quantity,BigDecimal unitPrice){this(productId,quantity,unitPrice,null,null);}
        public void validateBoxes() {
            Rules.require((boxCount==null)==(boxWeightKg==null),"Informe a quantidade de caixas e o peso de cada caixa juntos.");
            if(boxCount!=null) Rules.require(boxCount.signum()>0 && boxWeightKg.signum()>0 && quantity.compareTo(boxCount.multiply(boxWeightKg))==0,
                "Os quilos devem corresponder à quantidade de caixas multiplicada pelo peso de cada caixa, sem arredondamento.");
        }
        private BigDecimal gainReferenceWeight() {
            return boxWeightKg==null ? gainBoxWeightKg : boxWeightKg;
        }
        private BigDecimal gainKg() {
            if(gainPerBoxKg==null || gainPerBoxKg.signum()==0) return BigDecimal.ZERO;
            BigDecimal reference=gainReferenceWeight();
            Rules.require(gainPerBoxKg.signum()>0 && reference!=null && reference.signum()>0,
                "Informe o peso de referência da caixa para calcular o ganho.");
            Rules.require(boxWeightKg==null || gainBoxWeightKg==null || boxWeightKg.compareTo(gainBoxWeightKg)==0,
                "Use o mesmo peso da caixa comprada como referência do ganho.");
            BigDecimal gain=quantity.multiply(gainPerBoxKg).divide(reference,3,RoundingMode.HALF_UP);
            Rules.require(quantity.add(gain).compareTo(new BigDecimal("9999999999.999"))<=0,"O peso recebido com ganho excede o limite permitido.");
            return gain;
        }
        public BigDecimal total() { return Rules.money(quantity.multiply(unitPrice)); }
    }
    private static final List<String> PURCHASE_EXPENSE_FIELDS=List.of("freight","broker","comb","ice","driver","invoice","box");

    public record PurchaseExpenses(
        @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal broker,
        @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal comb,
        @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal ice,
        @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal driver,
        @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal invoice,
        @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal box,
        @JsonInclude(JsonInclude.Include.NON_NULL) @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal freight) {

        private Map<String,BigDecimal> specifiedAmounts() {
            var amounts=new HashMap<String,BigDecimal>();
            amounts.put("broker",broker);
            amounts.put("comb",comb);
            amounts.put("ice",ice);
            amounts.put("driver",driver);
            amounts.put("invoice",invoice);
            amounts.put("box",box);
            amounts.put("freight",freight);
            return amounts;
        }
    }

    private static BigDecimal orZero(BigDecimal value) {
        return value==null ? BigDecimal.ZERO : value;
    }

    public record Trade(@Positive Long partyId,@NotEmpty @Size(max=100) List<@NotNull @Valid Item> items,
        @NotNull @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal paidAmount,
        @NotBlank @Pattern(regexp="CASH|PIX|TRANSFER|CARD") String method,@NotNull LocalDate dueDate,Boolean payInFull,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
        @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal discountAmount,
        @JsonInclude(JsonInclude.Include.NON_NULL) @DecimalMin("0") @Digits(integer=12,fraction=2) BigDecimal freightAmount,
        @JsonInclude(JsonInclude.Include.NON_NULL) @Valid PurchaseExpenses purchaseExpenses,
        @JsonInclude(JsonInclude.Include.NON_NULL) @Valid PurchaseExpenses purchaseExpenseRates) {
        public Trade(Long partyId,List<Item> items,BigDecimal paidAmount,String method,LocalDate dueDate,Boolean payInFull,BigDecimal discountAmount) {
            this(partyId,items,paidAmount,method,dueDate,payInFull,discountAmount,null,null,null);
        }
    }
    private final Sql sql;
    private final StockService stock;
    private final FinanceService finance;
    private final CatalogService catalog;
    private final Idempotency idempotency;
    private final PeriodGuard periods;
    public TradeService(Sql sql,StockService stock,FinanceService finance,CatalogService catalog,Idempotency idempotency,PeriodGuard periods) {
        this.sql=sql; this.stock=stock; this.finance=finance; this.catalog=catalog; this.idempotency=idempotency; this.periods=periods;
    }
    @Transactional
    public Mono<Map<String,Long>> confirm(boolean sale,String key,Trade trade,String actor) {
        return post(sale,key,trade,actor,null,null);
    }

    @Transactional
    public Mono<Map<String,Long>> confirmEdit(boolean sale,String key,Trade trade,String actor,long original,long correction) {
        return post(sale,key,trade,actor,sale?null:original,correction);
    }

    private Mono<Map<String,Long>> post(boolean sale,String key,Trade trade,String actor,Long editedPurchase,Long correction) {
        trade.items().forEach(Item::validateBoxes);
        Rules.require(!sale || trade.partyId()!=null,"Informe o cliente da venda.");
        if (sale) {
            Rules.require(trade.items().stream().allMatch(i -> i.gainPerBoxKg()==null && i.gainBoxWeightKg()==null),
                "O ganho por caixa está disponível apenas em compras.");
            var byProduct=trade.items().stream().collect(java.util.stream.Collectors.groupingBy(Item::productId));
            Rules.require(byProduct.values().stream().noneMatch(group -> group.size()>1 && group.stream().anyMatch(i -> i.lotId()==null)),
                "Selecione o lote em cada linha do mesmo produto.");
        } else {
            Rules.require(trade.items().stream().map(Item::productId).distinct().count()==trade.items().size(),
                "Agrupe o mesmo produto em um único item.");
        }
        Rules.require(trade.items().stream().allMatch(i -> i.total().signum()>0),"Cada item precisa totalizar ao menos um centavo.");
        BigDecimal gross=trade.items().stream().map(Item::total).reduce(BigDecimal.ZERO,BigDecimal::add);
        var amounts=SaleAmounts.calculate(gross,trade.discountAmount());
        var fixedExpenses=trade.purchaseExpenses()==null ? Map.<String,BigDecimal>of()
            : trade.purchaseExpenses().specifiedAmounts();
        var rates=trade.purchaseExpenseRates()==null ? Map.<String,BigDecimal>of()
            : trade.purchaseExpenseRates().specifiedAmounts();
        Rules.require(fixedExpenses.get("freight")==null,"Use o campo de frete da compra para informar o valor fixo.");
        BigDecimal purchasedKg=trade.items().stream().map(Item::quantity).reduce(BigDecimal.ZERO,BigDecimal::add);
        var expenseParams=new HashMap<String,Object>();
        BigDecimal expensesTotal=BigDecimal.ZERO;
        for(String field : PURCHASE_EXPENSE_FIELDS) {
            BigDecimal fixed=orZero(field.equals("freight") ? trade.freightAmount() : fixedExpenses.get(field));
            BigDecimal rate=rates.get(field);
            Rules.require(fixed.signum()>=0 && fixed.scale()<=2 && (rate==null || (rate.signum()>=0 && rate.scale()<=2)),
                "Informe as despesas da compra em reais e centavos.");
            Rules.require(rate==null || fixed.signum()==0,"Escolha valor fixo ou por kg para cada despesa.");
            Rules.require(!sale || (rate==null && fixed.signum()==0),"As despesas de compra estão disponíveis apenas em compras.");
            BigDecimal expense=rate==null ? fixed : Rules.money(purchasedKg.multiply(rate));
            expenseParams.put(field,expense);
            expenseParams.put(field+"Rate",rate);
            expensesTotal=expensesTotal.add(expense);
        }
        BigDecimal total=amounts.net().add(expensesTotal);
        Rules.require(gross.precision()-gross.scale()<=12 && total.precision()-total.scale()<=12,"Total da operação acima do limite permitido.");
        var orderedItems=trade.items().stream().sorted(Comparator.comparingLong(Item::productId)).toList();
        var purchaseCosts=sale ? Map.<Long,BigDecimal>of() : allocatePurchaseCost(orderedItems,gross,total);
        BigDecimal paidAmount=Boolean.TRUE.equals(trade.payInFull()) ? total : trade.paidAmount();
        Rules.require(paidAmount.compareTo(total)<=0,"O pagamento excede o total da operação.");
        return idempotency.run(key,sale?"SALE":"PURCHASE",trade,actor,() -> periods.requireOpenDay().flatMap(now -> {
            String table=sale?"sales":"purchases",party=sale?"customer_id":"supplier_id";
            String cost=sale?",cost_total,gross_total,discount_amount":",discount_amount,freight_amount,broker_amount,comb_amount,ice_amount,driver_amount,invoice_amount,box_amount,freight_per_kg,broker_per_kg,comb_per_kg,ice_per_kg,driver_per_kg,invoice_per_kg,box_per_kg";
            String costValue=sale?",0,:gross,:discount":",:discount,:freight,:broker,:comb,:ice,:driver,:invoice,:box,:freightRate,:brokerRate,:combRate,:iceRate,:driverRate,:invoiceRate,:boxRate";
            var params=new HashMap<String,Object>(Map.of("total",total,"at",now,"actor",actor));
            params.put("party",trade.partyId());
            params.put("discount",amounts.discount());
            if(sale) params.put("gross",gross);
            else params.putAll(expenseParams);
            Mono<Void> partner=trade.partyId()==null ? Mono.empty() : catalog.requireActivePartner(sale,trade.partyId());
            return partner.then(sale ? checkRepeatedLots(orderedItems) : Mono.empty()).then(sql.insert("INSERT INTO "+table+"("+party+",total,occurred_at,created_by"+cost+") VALUES(:party,:total,:at,:actor"+costValue+")",params))
                .flatMap(id -> Flux.fromIterable(orderedItems)
                    .concatMap(item -> {
                        if(sale) return stock.consume(item.productId(),item.quantity(),item.lotId()).flatMap(consumption ->
                            sql.insert("INSERT INTO sale_items(sale_id,product_id,quantity,unit_price,total,cost_unit,cost_total) VALUES(:doc,:product,:quantity,:price,:total,:unitCost,:cost)",
                                Map.of("doc",id,"product",item.productId(),"quantity",item.quantity(),"price",item.unitPrice(),"total",item.total(),"unitCost",consumption.unitCost(),"cost",consumption.totalCost()))
                                .flatMap(itemId -> saveBoxes("sale_items",itemId,item).then(stock.movement(item.productId(),"SALE",item.quantity().negate(),consumption.totalCost().negate(),itemId,consumption.lotId(),now,actor)))
                                .thenReturn(consumption.totalCost()));
                        BigDecimal gain=item.gainKg();
                        BigDecimal quantityReceived=item.quantity().add(gain);
                        BigDecimal gainPerBox=item.gainPerBoxKg()==null?BigDecimal.ZERO:item.gainPerBoxKg();
                        BigDecimal gainWeight=gainPerBox.signum()==0?BigDecimal.ZERO:item.gainReferenceWeight();
                        BigDecimal acquisitionCost=purchaseCosts.get(item.productId());
                        return stock.receive(item.productId(),quantityReceived,acquisitionCost)
                            .then(sql.insert("INSERT INTO purchase_items(purchase_id,product_id,quantity,unit_price,total,gain_per_box_kg,gain_box_weight_kg,gain_kg) VALUES(:doc,:product,:quantity,:price,:total,:gainPerBox,NULLIF(:gainWeight,0),:gain)",
                                Map.of("doc",id,"product",item.productId(),"quantity",item.quantity(),"price",item.unitPrice(),"total",item.total(),"gainPerBox",gainPerBox,"gainWeight",gainWeight,"gain",gain)))
                            .flatMap(itemId -> saveBoxes("purchase_items",itemId,item).then(purchaseLot(item,id,now,editedPurchase).flatMap(lot -> stock.movement(item.productId(),"PURCHASE",quantityReceived,acquisitionCost,itemId,lot,now,actor))))
                            .thenReturn(BigDecimal.ZERO);
                    }).reduce(BigDecimal.ZERO,BigDecimal::add)
                    .flatMap(costTotal -> sale ? sql.update("UPDATE sales SET cost_total=:cost WHERE id=:id",Map.of("cost",costTotal,"id",id)).thenReturn(id) : Mono.just(id))
                    .flatMap(doc -> total.signum()==0 ? Mono.just(id) : finance.tradeTitle(sale,doc,trade.partyId(),total,trade.dueDate(),now))
                    .flatMap(title -> settleTrade(title,paidAmount,trade.method(),now,actor,correction,sale).thenReturn(id)));
        }));
    }

    // Keep each line's unit, price and cost. Check the combined weight under
    // the business guard, after restoring the previous quantities on edits.
    private Mono<Void> checkRepeatedLots(List<Item> items) {
        var groups=items.stream().filter(item -> item.lotId()!=null)
            .collect(java.util.stream.Collectors.groupingBy(Item::lotId));
        return Flux.fromIterable(groups.values()).filter(lines -> lines.size()>1).concatMap(lines -> {
            long lot=lines.getFirst().lotId();
            BigDecimal requested=lines.stream().map(Item::quantity).reduce(BigDecimal.ZERO,BigDecimal::add);
            return sql.one("SELECT quantity FROM stock_lots WHERE id=:lot FOR UPDATE",Map.of("lot",lot))
                .switchIfEmpty(Mono.error(Rules.conflict("Lote indisponível.")))
                .doOnNext(row -> {
                    BigDecimal available=Sql.decimal(row,"quantity");
                    if(requested.compareTo(available)>0) throw Rules.conflict("As linhas do mesmo lote somam "+
                        requested.stripTrailingZeros().toPlainString().replace('.',',')+" kg, mas há apenas "+
                        available.stripTrailingZeros().toPlainString().replace('.',',')+" kg disponíveis.");
                });
        }).then();
    }

    // Payments entered after issuance can cover several documents. Only the
    // reversed share of this document is reapplied, preserving its method.
    private Mono<Void> settleTrade(long title,BigDecimal paid,String method,java.time.LocalDateTime now,
                                   String actor,Long correction,boolean sale) {
        if(correction==null) return settleAmount(title,paid,method,now,actor);
        String table=sale?"sales":"purchases",column=sale?"sale_id":"purchase_id";
        return sql.all("""
            SELECT r.amount,s.method,s.id FROM allocation_reversals r
            JOIN settlements s ON s.id=r.settlement_id JOIN financial_titles t ON t.id=r.title_id
            JOIN %s d ON d.id=t.%s WHERE r.correction_id=:c AND (s.occurred_at<>d.occurred_at OR s.reapplied_from IS NOT NULL) ORDER BY s.id
            """.formatted(table,column),Map.of("c",correction)).collectList().flatMap(rows -> {
                BigDecimal later=rows.stream().map(r -> Sql.decimal(r,"amount")).reduce(BigDecimal.ZERO,BigDecimal::add);
                if(paid.compareTo(later)<0) throw Rules.conflict("Há baixas posteriores de R$ "+
                    later.toPlainString().replace('.',',')+". Inclua esse valor no total pago ou revise as baixas no Financeiro.");
                return settleAmount(title,paid.subtract(later),method,now,actor)
                    .thenMany(Flux.fromIterable(rows).concatMap(r -> finance.settle(
                        List.of(new FinanceService.Allocation(title,Sql.decimal(r,"amount"))),(String)r.get("method"),now,actor)
                        .flatMap(id -> sql.update("UPDATE settlements SET reapplied_from=:previous WHERE id=:id",
                            Map.of("previous",r.get("id"),"id",id))))).then();
            });
    }

    private Mono<Void> settleAmount(long title,BigDecimal amount,String method,java.time.LocalDateTime now,String actor) {
        return amount.signum()==0 ? Mono.empty() :
            finance.settle(List.of(new FinanceService.Allocation(title,amount)),method,now,actor).then();
    }

    private Mono<Long> purchaseLot(Item item,long id,java.time.LocalDateTime now,Long previous) {
        var fresh=stock.createLot(item.productId(),"PURCHASE",id,now,item.suggestedPrice());
        if(previous==null) return fresh;
        return sql.one("""
            SELECT l.id,l.origin FROM purchase_items i JOIN stock_movements m ON m.purchase_item_id=i.id
            JOIN stock_lots l ON l.product_id=i.product_id AND (l.id=m.lot_id OR (m.lot_id IS NULL AND l.origin='PREVIOUS'))
            WHERE i.purchase_id=:doc AND i.product_id=:p FOR UPDATE
            """,
            Map.of("doc",previous,"p",item.productId())).flatMap(row -> {
                long lot=Sql.id(row,"id");
                if("PREVIOUS".equals(row.get("origin"))) return Mono.just(lot);
                var params=new HashMap<String,Object>(Map.of("lot",lot,"doc",id));
                params.put("price",item.suggestedPrice());
                return sql.update("UPDATE stock_lots SET origin_id=:doc,suggested_price=COALESCE(:price,suggested_price) WHERE id=:lot",params)
                    .thenReturn(lot);
            }).switchIfEmpty(fresh);
    }

    private Map<Long,BigDecimal> allocatePurchaseCost(List<Item> items,BigDecimal subtotal,BigDecimal total) {
        var result=new HashMap<Long,BigDecimal>();
        BigDecimal runningSubtotal=BigDecimal.ZERO;
        BigDecimal allocated=BigDecimal.ZERO;
        for(Item item : items) {
            runningSubtotal=runningSubtotal.add(item.total());
            // Rounding the cumulative shares keeps their sum equal to the document total.
            BigDecimal cumulative=total.multiply(runningSubtotal).divide(subtotal,2,RoundingMode.HALF_UP);
            result.put(item.productId(),cumulative.subtract(allocated));
            allocated=cumulative;
        }
        return result;
    }

    private Mono<Void> saveBoxes(String table,long id,Item item) {
        if(item.boxCount()==null)return Mono.empty();
        return sql.update("UPDATE "+table+" SET box_count=:count,box_weight_kg=:weight WHERE id=:id",
            Map.of("count",item.boxCount(),"weight",item.boxWeightKg(),"id",id)).then();
    }
    // The payment recorded at checkout shares the exact issuance timestamp.
    // A later payment reapplied while editing can share it too, but is not an entry payment.
    private static final String SALE_PAYMENTS = """
        ,COALESCE((SELECT SUM(a.amount) FROM financial_titles t
            JOIN settlement_allocations a ON a.title_id=t.id
            JOIN settlements s ON s.id=a.settlement_id
            WHERE t.sale_id=d.id AND s.occurred_at=d.occurred_at AND s.reapplied_from IS NULL),0) AS initial_paid
        ,COALESCE((SELECT SUM(a.amount) FROM financial_titles t
            JOIN settlement_allocations a ON a.title_id=t.id
            LEFT JOIN corrections pc ON pc.kind='PAYMENT' AND pc.source_id=a.settlement_id
            LEFT JOIN allocation_reversals ar ON ar.title_id=t.id AND ar.settlement_id=a.settlement_id
            WHERE t.sale_id=d.id AND pc.id IS NULL AND ar.id IS NULL),0) AS paid_amount
        """;

    @Transactional(readOnly=true)
    public Mono<PageResult> list(boolean sale,PageQuery page) {
        return list(sale,page,null,null);
    }

    @Transactional(readOnly=true)
    public Mono<PageResult> list(boolean sale,PageQuery page,LocalDate from,LocalDate to) {
        Rules.require((from==null)==(to==null),"Informe as duas datas do período.");
        if(from!=null) Rules.require(!from.isAfter(to) && java.time.temporal.ChronoUnit.DAYS.between(from,to)<=3660,"Informe um período válido de até dez anos.");
        String table=sale?"sales":"purchases",partyTable=sale?"customers":"suppliers",party=sale?"customer_id":"supplier_id",doc=sale?"sale_id":"purchase_id";
        String base="SELECT d.*,COALESCE(p.name,'Fornecedor não informado') AS party_name,(SELECT SUM(i.quantity) FROM "+(sale?"sale_items":"purchase_items")+" i WHERE i."+doc+"=d.id) AS quantity "
            +(sale?SALE_PAYMENTS:",d.total+d.discount_amount-d.purchase_expenses_total AS gross_total,(SELECT COALESCE(SUM(i.gain_kg),0) FROM purchase_items i WHERE i.purchase_id=d.id) AS gain_kg ")
            +"FROM "+table+" d LEFT JOIN corrections c ON c.kind='"+(sale?"SALE":"PURCHASE")+"' AND c.source_id=d.id LEFT JOIN "+partyTable+" p ON p.id=d."+party+" WHERE c.id IS NULL AND (COALESCE(p.name,'Fornecedor não informado') LIKE :q ESCAPE '!' OR CAST(d.id AS CHAR) LIKE :q ESCAPE '!')";
        var params=new HashMap<String,Object>();
        params.put("q",page.like());
        String window="";
        if(from!=null) {
            params.put("from",Rules.start(from));
            params.put("to",Rules.start(to.plusDays(1)));
            window=" AND d.occurred_at>=:from AND d.occurred_at<:to";
        }
        String visible=base+window;
        return sql.page(visible,"d.id DESC",params,page).flatMap(result -> {
            String extra=sale ? "" : ",COALESCE(SUM(gain_kg),0) AS gain_kg,COALESCE(SUM(freight_amount),0) AS freight_amount,COALESCE(SUM(purchase_expenses_total),0) AS purchase_expenses_total";
            return sql.one("SELECT COALESCE(SUM(total),0) AS total,COALESCE(SUM(quantity),0) AS quantity,COALESCE(SUM(gross_total),0) AS gross_total,COALESCE(SUM(discount_amount),0) AS discount_amount"
                +extra+" FROM ("+visible+") visible",params)
                .map(summary -> new PageResult(result.items(),result.page(),result.size(),result.total(),result.totalPages(),result.hasNext(),result.hasPrevious(),summary));
        });
    }
    @Transactional(readOnly=true)
    public Mono<Map<String,Object>> editDetails(boolean sale,long id) {
        return editableTrade(sale,id).flatMap(document -> items(sale,id).collectList()
            .map(lines -> Map.of("document",document,"items",lines)));
    }

    public Mono<Map<String,Object>> editableTrade(boolean sale,long id) {
        String table=sale?"sales":"purchases";
        String titleColumn=sale?"sale_id":"purchase_id";
        return sql.one("""
            SELECT d.*, t.due_date, c.id AS correction_id,
                COALESCE(SUM(a.amount),0) AS paid_amount,
                COALESCE(SUM(CASE WHEN s.occurred_at<>d.occurred_at OR s.reapplied_from IS NOT NULL THEN a.amount ELSE 0 END),0) AS later_paid,
                MAX(CASE WHEN s.occurred_at=d.occurred_at AND s.reapplied_from IS NULL THEN s.method END) AS payment_method
            FROM %s d
            LEFT JOIN financial_titles t ON t.%s=d.id
            LEFT JOIN allocation_events a ON a.title_id=t.id
            LEFT JOIN settlements s ON s.id=a.settlement_id
            LEFT JOIN corrections c ON c.kind=:kind AND c.source_id=d.id
            WHERE d.id=:id
            GROUP BY d.id,t.due_date,c.id
            """.formatted(table,titleColumn),Map.of("kind",sale?"SALE":"PURCHASE","id",id))
            .switchIfEmpty(Mono.error(Rules.missing("Lançamento não encontrado.")))
            .doOnNext(document -> {
                if(document.get("correction_id")!=null) throw Rules.conflict("Este lançamento já foi cancelado ou substituído.");
            });
    }

    public Flux<Map<String,Object>> items(boolean sale,long id) {
        return sql.all("SELECT i.*,p.name AS product_name,l.origin AS lot_origin,l.origin_id AS delivery_id,l.id AS lot_id,COALESCE(l.suggested_price,p.suggested_price) AS suggested_price,p.box_weight_kg AS default_box_weight"+(sale?"":",COALESCE(m.value_delta,i.total) AS acquisition_cost")+" FROM "+(sale?"sale_items":"purchase_items")+" i JOIN products p ON p.id=i.product_id LEFT JOIN stock_movements m ON m."+(sale?"sale_item_id":"purchase_item_id")+"=i.id LEFT JOIN stock_lots previous ON m.lot_id IS NULL AND previous.product_id=i.product_id AND previous.origin='PREVIOUS' AND previous.origin_id=0 LEFT JOIN stock_lots l ON l.id=COALESCE(m.lot_id,previous.id) WHERE i."+(sale?"sale_id":"purchase_id")+"=:id ORDER BY i.id",Map.of("id",id));
    }
}
