ALTER TABLE purchase_items
 ADD COLUMN gain_per_box_kg DECIMAL(9,3) NOT NULL DEFAULT 0,
 ADD COLUMN gain_box_weight_kg DECIMAL(9,3) NULL,
 ADD COLUMN gain_kg DECIMAL(14,3) NOT NULL DEFAULT 0,
 ADD CONSTRAINT ck_purchase_gain CHECK (
   gain_per_box_kg >= 0 AND gain_kg >= 0 AND
   ((gain_per_box_kg = 0 AND gain_box_weight_kg IS NULL AND gain_kg = 0)
    OR (gain_per_box_kg > 0 AND gain_box_weight_kg IS NOT NULL AND gain_box_weight_kg > 0
        AND (box_weight_kg IS NULL OR box_weight_kg = gain_box_weight_kg)
        AND gain_kg = ROUND(CAST(quantity * gain_per_box_kg AS DECIMAL(42,18)) / gain_box_weight_kg, 3)))
 );
