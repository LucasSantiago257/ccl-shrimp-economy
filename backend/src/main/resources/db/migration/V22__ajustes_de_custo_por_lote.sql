-- Current costs live on the movements. Restore the original basis for historical
-- reports and recognize each difference on the day the purchase was corrected.
CREATE TABLE lot_cost_changes (
 correction_id BIGINT NOT NULL,
 movement_id BIGINT NOT NULL,
 delta DECIMAL(19,6) NOT NULL,
 PRIMARY KEY(correction_id,movement_id),
 FOREIGN KEY(correction_id) REFERENCES corrections(id),
 FOREIGN KEY(movement_id) REFERENCES stock_movements(id)
);

CREATE OR REPLACE VIEW stock_events AS
 SELECT m.id,m.product_id,m.type COLLATE utf8mb4_unicode_ci AS type,m.quantity_delta,m.value_delta-COALESCE(ch.delta,0) AS value_delta,m.purchase_item_id,m.sale_item_id,m.reason,
        m.occurred_at,m.created_by,NULL AS correction_id,m.id AS source_movement_id,CONCAT('MOVEMENT:',m.id) AS event_key
 FROM stock_movements m LEFT JOIN (SELECT movement_id,SUM(delta) delta FROM lot_cost_changes GROUP BY movement_id) ch ON ch.movement_id=m.id
 UNION ALL
 SELECT -a.id,m.product_id,m.type,-m.quantity_delta,-m.value_delta,m.purchase_item_id,m.sale_item_id,
        CONCAT('CorreÃ§Ã£o #',c.id,': ',LEFT(c.reason,180)),c.occurred_at,c.created_by,c.id,m.id,CONCAT('CORRECTION:',a.id)
 FROM correction_stock a JOIN corrections c ON c.id=a.correction_id JOIN stock_movements m ON m.id=a.movement_id
 UNION ALL
 SELECT s.id,s.product_id,'OPENING',s.quantity,s.total_cost,NULL,NULL,CONCAT('Saldo inicial #',b.id),
        b.occurred_at,b.created_by,NULL,NULL,CONCAT('OPENING:',s.id)
 FROM opening_stock s JOIN opening_balances b ON b.id=s.opening_id
 UNION ALL
 SELECT s.id,s.product_id,'OPENING',-s.quantity,-s.total_cost,NULL,NULL,CONCAT('Estorno do saldo inicial #',r.opening_id,': ',LEFT(r.reason,150)),
        r.occurred_at,r.created_by,NULL,NULL,CONCAT('OPENING_REVERSAL:',s.id)
 FROM opening_stock s JOIN opening_reversals r ON r.opening_id=s.opening_id
 UNION ALL
 SELECT m.id,m.product_id,m.type,0,a.delta,NULL,m.sale_item_id,CONCAT('Ajuste de custo #',c.id),
        c.occurred_at,c.created_by,c.id,m.id,CONCAT('COST:',a.correction_id,':',a.movement_id)
 FROM lot_cost_changes a JOIN corrections c ON c.id=a.correction_id JOIN stock_movements m ON m.id=a.movement_id;

CREATE OR REPLACE VIEW sale_events AS
 SELECT s.id,s.total,s.gross_total,s.discount_amount,s.cost_total+COALESCE(ch.delta,0) AS cost_total,s.occurred_at
 FROM sales s LEFT JOIN (
   SELECT i.sale_id,SUM(a.delta) delta FROM lot_cost_changes a
   JOIN stock_movements m ON m.id=a.movement_id JOIN sale_items i ON i.id=m.sale_item_id GROUP BY i.sale_id
 ) ch ON ch.sale_id=s.id
 UNION ALL
 SELECT -c.id,-s.total,-s.gross_total,-s.discount_amount,-s.cost_total,c.occurred_at
 FROM corrections c JOIN sales s ON c.kind='SALE' AND c.source_id=s.id
 UNION ALL
 SELECT -c.id,0,0,0,-a.delta,c.occurred_at
 FROM lot_cost_changes a JOIN corrections c ON c.id=a.correction_id
 JOIN stock_movements m ON m.id=a.movement_id WHERE m.type='SALE';
