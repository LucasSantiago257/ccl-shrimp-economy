package br.com.camarao.trade;

import br.com.camarao.finance.FinanceService;
import br.com.camarao.correction.ReplacementCreationService;
import br.com.camarao.report.ReportService;
import br.com.camarao.stock.StockOperations;
import br.com.camarao.shared.*;
import jakarta.validation.Valid;
import java.security.Principal;
import java.time.LocalDate;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

@RestController
@RequestMapping("/api/v1")
public class OperationsController {
    private final TradeService trade;
    private final FinanceService finance;
    private final StockOperations stock;
    private final ReportService reports;
    private final ReplacementCreationService replacements;
    public OperationsController(TradeService trade,FinanceService finance,StockOperations stock,ReportService reports,ReplacementCreationService replacements) {
        this.trade=trade;this.finance=finance;this.stock=stock;this.reports=reports;this.replacements=replacements;
    }
    @GetMapping("/sales") public Mono<PageResult> sales(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String q,@RequestParam(required=false) LocalDate from,@RequestParam(required=false) LocalDate to) { return trade.list(true,new PageQuery(page,size,q),from,to); }
    @GetMapping("/purchases") public Mono<PageResult> purchases(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String q,@RequestParam(required=false) LocalDate from,@RequestParam(required=false) LocalDate to) { return trade.list(false,new PageQuery(page,size,q),from,to); }
    @GetMapping("/sales/{id}/items") public Flux<Map<String,Object>> saleItems(@PathVariable long id) { return trade.items(true,id); }
    @GetMapping("/purchases/{id}/items") public Flux<Map<String,Object>> purchaseItems(@PathVariable long id) { return trade.items(false,id); }
    @GetMapping({"/sales/{id}", "/sales/{id}/edit"})
    public Mono<Map<String,Object>> saleDetails(@PathVariable long id) { return trade.editDetails(true,id); }

    @GetMapping("/purchases/{id}/edit")
    public Mono<Map<String,Object>> purchaseEditDetails(@PathVariable long id) { return trade.editDetails(false,id); }

    @PostMapping("/sales/{id}/edit")
    public Mono<Map<String,Long>> editSale(@PathVariable long id,@RequestHeader("Idempotency-Key") String key,
        @Valid @RequestBody ReplacementCreationService.TradeEdit edit,Principal actor) {
        return replacements.editTrade(true,id,key,edit,actor.getName());
    }

    @PostMapping("/purchases/{id}/edit")
    public Mono<Map<String,Long>> editPurchase(@PathVariable long id,@RequestHeader("Idempotency-Key") String key,
        @Valid @RequestBody ReplacementCreationService.TradeEdit edit,Principal actor) {
        return replacements.editTrade(false,id,key,edit,actor.getName());
    }

    @PostMapping("/sales") public Mono<Map<String,Long>> sale(@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody TradeService.Trade body,Principal actor) {
        return trade.confirm(true,key,body,actor.getName());
    }
    @PostMapping("/purchases") public Mono<Map<String,Long>> purchase(@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody TradeService.Trade body,Principal actor) {
        return trade.confirm(false,key,body,actor.getName());
    }
    @GetMapping("/finance/pending-customers")
    public Mono<PageResult> pendingCustomers(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,
        @RequestParam(defaultValue="") String q) {
        return finance.pendingCustomers(new PageQuery(page,size,q));
    }

    @GetMapping("/titles") public Mono<PageResult> titles(@RequestParam(defaultValue="RECEIVABLE") String nature,@RequestParam(defaultValue="0") long customerId,@RequestParam(defaultValue="false") boolean openOnly,@RequestParam(defaultValue="false") boolean purchasesOnly,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String q) { return finance.titles(nature,customerId,openOnly,purchasesOnly,new PageQuery(page,size,q)); }
    @GetMapping("/settlements") public Mono<PageResult> settlements(@RequestParam(defaultValue="0") long customerId,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String q) { return finance.settlements(customerId,new PageQuery(page,size,q)); }
    @PostMapping("/settlements") public Mono<Map<String,Long>> settlement(@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody FinanceService.Payment payment,Principal actor) {
        return finance.payment(key,payment,actor.getName());
    }
    @GetMapping("/expenses") public Mono<PageResult> expenses(@RequestParam(defaultValue="ALL") String kind,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String q) { return finance.expenses(new PageQuery(page,size,q),kind); }
    @PostMapping("/expenses") public Mono<Map<String,Long>> expense(@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody FinanceService.Expense expense,Principal actor) {
        return finance.expense(key,expense,actor.getName());
    }
    @GetMapping("/stock/lots") public Flux<Map<String,Object>> lots(@RequestParam long productId,@RequestParam(defaultValue="false") boolean history){return stock.lots(productId,history);}
    @GetMapping("/stock/movements") public Mono<PageResult> movements(@RequestParam(defaultValue="0") long productId,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int size,@RequestParam(defaultValue="") String q) { return stock.movements(productId,new PageQuery(page,size,q)); }
    @PostMapping("/stock/losses") public Mono<Map<String,Long>> loss(@RequestHeader("Idempotency-Key") String key,@Valid @RequestBody StockOperations.Loss loss,Principal actor) {
        return stock.loss(key,loss,actor.getName());
    }
    @GetMapping("/reports/lots") public Flux<Map<String,Object>> reportLots(@RequestParam LocalDate from,@RequestParam LocalDate to) { return reports.lots(from,to); }
    @GetMapping("/reports/result") public Mono<Map<String,Object>> report(@RequestParam LocalDate from,@RequestParam LocalDate to) { return reports.report(from,to); }
}
