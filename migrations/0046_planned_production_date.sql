-- Planned production date (UAT findings S1, S2).
-- The planner chooses the day an order is produced; delivery_date stays the day it is delivered.
-- NULL = nobody selected the order yet: every plan and forecast then falls back to delivery_date,
-- so adding the column changes nothing until the planner starts selecting.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS planned_production_date date;
CREATE INDEX IF NOT EXISTS orders_planned_production_idx ON orders (planned_production_date);
