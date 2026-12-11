ALTER TABLE purchases
 ADD COLUMN discount_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 ADD COLUMN freight_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 DROP CHECK purchases_chk_1,
 ADD CONSTRAINT ck_purchase_amounts CHECK (
  discount_amount>=0 AND freight_amount>=0 AND total>=freight_amount
 );

ALTER TABLE stock_movements
 DROP CHECK ck_stock_movement_origin,
 ADD CONSTRAINT ck_stock_movement_origin CHECK (
  (processing_id IS NULL AND (
   (type='PURCHASE' AND quantity_delta>0 AND value_delta>=0 AND purchase_item_id IS NOT NULL AND sale_item_id IS NULL)
   OR (type='SALE' AND quantity_delta<0 AND value_delta<=0 AND sale_item_id IS NOT NULL AND purchase_item_id IS NULL)
   OR (type='LOSS' AND quantity_delta<0 AND value_delta<=0 AND purchase_item_id IS NULL AND sale_item_id IS NULL AND reason<>'')
  )) OR (type='PROCESS' AND processing_id IS NOT NULL AND purchase_item_id IS NULL AND sale_item_id IS NULL
         AND quantity_delta<>0 AND quantity_delta*value_delta>=0)
 );
