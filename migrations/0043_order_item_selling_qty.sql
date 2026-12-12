-- Two quantities on an order line (UAT finding X2 / B1).
-- quantity (existing) stays the PACK quantity that production, packing and trips read.
-- selling_qty / selling_unit hold what the customer ordered (BigC: cartons / ตะกร้า).
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS selling_qty  integer;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS selling_unit text;
