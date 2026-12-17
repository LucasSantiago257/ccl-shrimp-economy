package br.com.camarao.correction;

import br.com.camarao.shared.*;
import br.com.camarao.stock.StockService;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.stereotype.Service;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import static br.com.camarao.shared.Sql.*;

@Service
final class PurchaseRevision {
    private final Sql sql;
    PurchaseRevision(Sql sql) { this.sql=sql; }

    // The business guard serializes postings. Both receipts still contribute to
    // balances here, so neither MySQL trigger ever needs a negative interim lot.
    Mono<Void> finish(long previous,long replacement,long correction) {
        return sql.all("""
            SELECT old.id,old.product_id,l.id lot_id,l.origin,old.quantity_delta,old.value_delta,p.name,
                   COALESCE(old.legacy_position,old.id) position_id,n.id new_id,
                   l.quantity,l.stock_value,n.quantity_delta new_kg,n.value_delta new_cost
            FROM purchase_items i JOIN stock_movements old ON old.purchase_item_id=i.id
            JOIN products p ON p.id=i.product_id
            LEFT JOIN stock_lots l ON l.id=old.lot_id OR
                (old.lot_id IS NULL AND l.product_id=i.product_id AND l.origin='PREVIOUS')
            LEFT JOIN purchase_items j ON j.purchase_id=:replacement AND j.product_id=i.product_id
            LEFT JOIN stock_movements n ON n.purchase_item_id=j.id AND n.lot_id=l.id
            WHERE i.purchase_id=:previous
            """,Map.of("previous",previous,"replacement",replacement)).collectList()
            .flatMapMany(rows -> {
                var legacy=rows.stream().filter(r -> "PREVIOUS".equals(r.get("origin"))).toList();
                Mono<Void> prepare=legacy.isEmpty() ? Mono.empty() : replayPrevious(legacy,correction);
                return prepare.thenMany(Flux.fromIterable(rows));
            }).concatMap(row -> {
                long product=id(row,"product_id");
                BigDecimal received=decimal(row,"new_kg");
                BigDecimal left=decimal(row,"quantity").subtract(decimal(row,"quantity_delta"));
                if(left.signum()<0) throw Rules.conflict(row.get("name")+" · compra #"+previous+
                    ": já foram utilizados "+received.subtract(left).stripTrailingZeros().toPlainString().replace('.',',')+
                    " kg deste lote. Informe pelo menos esse peso recebido, incluindo o ganho.");
                Mono<Void> recost=Mono.empty();
                if("PURCHASE".equals(row.get("origin")) && received.signum()>0) {
                    recost=reprice(correction,id(row,"lot_id"),received,decimal(row,"new_cost"),decimal(row,"value_delta"));
                } else if(!"PREVIOUS".equals(row.get("origin")) && decimal(row,"stock_value").compareTo(decimal(row,"value_delta"))<0) {
                    throw Rules.conflict("O valor disponível no saldo anterior é insuficiente para esta correção.");
                }
                return recost.then(sql.insert("INSERT INTO correction_stock(correction_id,movement_id) VALUES(:c,:m)",
                    Map.of("c",correction,"m",id(row,"id")))).then(sync(product));
            }).then();
    }

    // Before V16, several receipts shared a product balance. Replay that pool
    // in movement order, including processing chains that cross product IDs.
    private Mono<Void> replayPrevious(List<Map<String,Object>> receipts,long correction) {
        Map<Long,Map<String,Object>> originals=new HashMap<>();
        Map<Long,BigDecimal> pending=new HashMap<>();
        for(var r:receipts) {
            originals.put(id(r,"id"),r);
            pending.put(id(r,"product_id"),decimal(r,"value_delta"));
        }
        return Flux.fromIterable(receipts).filter(r -> r.get("new_id")!=null)
            .concatMap(r -> sql.update("UPDATE stock_movements SET legacy_position=:pos WHERE id=:id",
                Map.of("pos",r.get("position_id"),"id",r.get("new_id"))))
            .thenMany(sql.all("""
                SELECT m.*,i.sale_id,l.id pool,l.quantity,l.stock_value,p.name
                FROM stock_movements m JOIN stock_lots l ON l.product_id=m.product_id AND l.origin='PREVIOUS'
                JOIN products p ON p.id=m.product_id
                LEFT JOIN correction_stock r ON r.movement_id=m.id
                LEFT JOIN sale_items i ON i.id=m.sale_item_id
                WHERE (m.lot_id IS NULL OR m.lot_id=l.id) AND r.id IS NULL
                ORDER BY COALESCE(m.legacy_position,m.id),m.id
                """,Map.of())).collectList().flatMap(rows -> {
                Map<Long,Balance> balances=new HashMap<>();
                Map<Long,Long> pools=new HashMap<>();
                // Residual balances include initial stock with no movement row.
                for(var r:rows) {
                    long product=id(r,"product_id");
                    pools.put(product,id(r,"pool"));
                    var b=balances.computeIfAbsent(product,k -> new Balance(decimal(r,"quantity"),decimal(r,"stock_value")));
                    balances.put(product,new Balance(b.kg().subtract(decimal(r,"quantity_delta")),b.cost().subtract(decimal(r,"value_delta"))));
                }
                Set<Long> affected=new HashSet<>();
                Map<Long,BigDecimal> transfers=new HashMap<>();
                List<Mono<Void>> changes=new ArrayList<>();
                for(var r:rows) {
                    long product=id(r,"product_id");
                    if(originals.containsKey(id(r,"id"))) {
                        affected.add(product);
                        continue;
                    }
                    var b=balances.get(product);
                    BigDecimal weight=decimal(r,"quantity_delta"),value=decimal(r,"value_delta");
                    if(weight.signum()>0 && r.get("processing_id")!=null && transfers.containsKey(id(r,"processing_id"))) {
                        affected.add(product);
                        value=transfers.get(id(r,"processing_id"));
                        changes.add(change(correction,r,value));
                    }
                    if(affected.contains(product) && weight.signum()<0) {
                        if(b.kg().add(weight).signum()<0) throw Rules.conflict(r.get("name")+
                            ": faltariam "+b.kg().add(weight).negate().stripTrailingZeros().toPlainString().replace('.',',')+
                            " kg no saldo anterior ao movimento #"+r.get("id")+". Confira o peso recebido.");
                        var used=StockService.calculate(b.kg(),b.cost(),weight.negate());
                        value=used.totalCost().negate();
                        if(r.get("processing_id")!=null && r.get("lot_id")==null) {
                            long batch=id(r,"processing_id");
                            transfers.put(batch,used.totalCost());
                            changes.add(change(correction,r,value).then(sql.update(
                                "UPDATE processing_batches SET transferred_cost=:v WHERE id=:id",
                                Map.of("v",used.totalCost(),"id",batch))).then());
                        } else changes.add(revalue(correction,r,used));
                    }
                    balances.put(product,new Balance(b.kg().add(weight),b.cost().add(value)));
                }
                return Flux.concat(changes).thenMany(Flux.fromIterable(affected).concatMap(product ->
                    sql.update("UPDATE stock_lots SET stock_value=:v WHERE id=:id",
                        Map.of("v",balances.get(product).cost().add(pending.getOrDefault(product,BigDecimal.ZERO)),"id",pools.get(product)))
                        .then(sync(product)))).then();
            });
    }

    private Mono<Void> sync(long product) {
        return sql.update("""
            UPDATE stock_balances b JOIN (
                SELECT product_id,SUM(quantity) kg,SUM(stock_value) cost FROM stock_lots
                WHERE product_id=:p GROUP BY product_id
            ) l ON l.product_id=b.product_id
            SET b.quantity=l.kg,b.stock_value=l.cost,b.average_cost=IF(l.kg=0,0,ROUND(l.cost/l.kg,6))
            """,Map.of("p",product)).then();
    }

    private record Balance(BigDecimal kg,BigDecimal cost) {}

    private Mono<Void> reprice(long correction,long lot,BigDecimal kg,BigDecimal cost,BigDecimal pendingReversal) {
        return sql.all("""
            SELECT m.*,i.sale_id FROM stock_movements m
            LEFT JOIN correction_stock r ON r.movement_id=m.id
            LEFT JOIN sale_items i ON i.id=m.sale_item_id
            WHERE m.lot_id=:lot AND m.quantity_delta<0 AND r.id IS NULL ORDER BY m.id
            """,Map.of("lot",lot)).collectList().flatMap(rows -> {
                Balance balance=new Balance(kg,cost);
                List<Mono<Void>> changes=new ArrayList<>();
                for(var row:rows) {
                    BigDecimal out=decimal(row,"quantity_delta").negate();
                    var used=StockService.calculate(balance.kg(),balance.cost(),out);
                    balance=new Balance(balance.kg().subtract(out),balance.cost().subtract(used.totalCost()));
                    changes.add(revalue(correction,row,used));
                }
                return Flux.concat(changes).then(sql.update("UPDATE stock_lots SET stock_value=:cost WHERE id=:lot",
                    Map.of("lot",lot,"cost",balance.cost().add(pendingReversal)))).then();
            });
    }

    private Mono<Void> change(long correction,Map<String,Object> row,BigDecimal value) {
        BigDecimal delta=value.subtract(decimal(row,"value_delta"));
        if(delta.signum()==0) return Mono.empty();
        long movement=id(row,"id");
        return sql.update("INSERT INTO lot_cost_changes(correction_id,movement_id,delta) VALUES(:c,:m,:d)",
                Map.of("c",correction,"m",movement,"d",delta))
            .then(sql.update("UPDATE stock_movements SET value_delta=:v WHERE id=:m",Map.of("v",value,"m",movement))).then();
    }

    private Mono<Void> revalue(long correction,Map<String,Object> row,StockService.Consumption used) {
        BigDecimal cost=used.totalCost();
        Mono<Void> update=change(correction,row,cost.negate());
        if(row.get("sale_id")!=null) {
            return update.then(sql.update("UPDATE sale_items SET cost_unit=:unit,cost_total=:cost WHERE id=:id",
                    Map.of("unit",used.unitCost(),"cost",cost,"id",row.get("sale_item_id"))))
                .then(sql.update("UPDATE sales SET cost_total=(SELECT SUM(cost_total) FROM sale_items WHERE sale_id=:id) WHERE id=:id",
                    Map.of("id",row.get("sale_id")))).then();
        }
        if(row.get("processing_id")==null || cost.negate().compareTo(decimal(row,"value_delta"))==0) return update;
        long batch=id(row,"processing_id");
        return update.then(sql.update("UPDATE processing_batches SET transferred_cost=:v WHERE id=:id",Map.of("v",cost,"id",batch)))
            .then(sql.one("SELECT * FROM stock_movements WHERE processing_id=:id AND quantity_delta>0",Map.of("id",batch)))
            .switchIfEmpty(Mono.error(Rules.conflict("Saída do beneficiamento não encontrada.")))
            .flatMap(output -> change(correction,output,cost)
                .then(reprice(correction,id(output,"lot_id"),decimal(output,"quantity_delta"),cost,BigDecimal.ZERO))
                .then(sync(id(output,"product_id"))));
    }
}
