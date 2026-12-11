ALTER TABLE purchases
 ADD COLUMN broker_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 ADD COLUMN comb_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 ADD COLUMN ice_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 ADD COLUMN driver_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 ADD COLUMN invoice_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 ADD COLUMN box_amount DECIMAL(19,2) NOT NULL DEFAULT 0,
 ADD COLUMN purchase_expenses_total DECIMAL(19,2)
  GENERATED ALWAYS AS (freight_amount + broker_amount + comb_amount + ice_amount + driver_amount + invoice_amount + box_amount) VIRTUAL,
 DROP CHECK ck_purchase_amounts,
 ADD CONSTRAINT ck_purchase_amounts CHECK (
  discount_amount>=0 AND freight_amount>=0 AND broker_amount>=0 AND comb_amount>=0 AND ice_amount>=0
  AND driver_amount>=0 AND invoice_amount>=0 AND box_amount>=0 AND total>=purchase_expenses_total
 );
