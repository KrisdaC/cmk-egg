-- Held lines (UAT finding T1). A line of an uploaded PO that cannot be turned into an order line
-- (no item for its customer code, or the item cannot convert the ordered unit) is kept here
-- instead of being dropped. It is NOT an order line: planning, packing, trips and totals never
-- read this table. Mapping a held line creates the real order line.
CREATE TABLE IF NOT EXISTS order_held_lines (
  id                serial PRIMARY KEY,
  order_id          integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  partner_id        integer REFERENCES business_partners(id),
  customer_item_code text NOT NULL,
  item_name         text,                        -- name as the file gives it
  qty               numeric(12,2) NOT NULL,      -- quantity as the file gives it
  file_unit         text,                        -- unit the file gives it in (BigC: carton)
  packing_size      integer,                     -- packs per carton as the file states
  unit_price        numeric(12,2),               -- price from the file (BigC: per pack)
  channel           text,                        -- 'store' | 'dc' (BigC PO type)
  reason            text,                        -- why it is held
  candidate_item_id integer REFERENCES items(id),-- item found but unable to convert
  status            text NOT NULL DEFAULT 'waiting',  -- waiting | mapped | discarded
  mapped_item_id    integer REFERENCES items(id),
  mapped_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ohl_order_idx ON order_held_lines (order_id);
CREATE INDEX IF NOT EXISTS ohl_waiting_idx ON order_held_lines (status) WHERE status = 'waiting';
