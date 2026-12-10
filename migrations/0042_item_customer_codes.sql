-- Customer product codes (UAT findings K2, X1).
-- One row per (customer, code, channel). An item can carry several codes for the
-- same customer (old and new code), and one code can belong to two items only if
-- they differ by channel (e.g. BigC store vs DC items sharing a code).
CREATE TABLE IF NOT EXISTS item_customer_codes (
  id                    serial PRIMARY KEY,
  item_id               integer NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  partner_id            integer NOT NULL REFERENCES business_partners(id) ON DELETE CASCADE,
  customer_product_code text NOT NULL,
  barcode               text,
  channel               text,            -- 'store' | 'dc' | NULL (applies to any channel)
  order_unit            text,            -- unit the customer orders in
  is_active             boolean NOT NULL DEFAULT true,
  valid_from            date,
  valid_to              date,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS icc_item_idx ON item_customer_codes (item_id);

-- Backfill 1: customer_item_number. A code that sits on two items of one customer
-- is split by channel: the "[Direct]" item is the store item, its twin is the DC item.
INSERT INTO item_customer_codes (item_id, partner_id, customer_product_code, barcode, channel, is_active)
SELECT ibp.item_id, ibp.partner_id, btrim(ibp.customer_item_number), ibp.barcode_label,
       CASE WHEN count(*) OVER (PARTITION BY ibp.partner_id, btrim(ibp.customer_item_number)) > 1
            THEN CASE WHEN i.name ILIKE '%[Direct]%' THEN 'store' ELSE 'dc' END END,
       COALESCE(ibp.is_active, true)
FROM item_business_partners ibp
JOIN items i ON i.id = ibp.item_id
WHERE btrim(coalesce(ibp.customer_item_number, '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM item_customer_codes);

-- Backfill 2: barcode_label values that differ from the customer code (e.g. the old
-- Thaifood code kept as a second code for the same item).
INSERT INTO item_customer_codes (item_id, partner_id, customer_product_code, barcode, is_active)
SELECT ibp.item_id, ibp.partner_id, btrim(ibp.barcode_label), btrim(ibp.barcode_label), COALESCE(ibp.is_active, true)
FROM item_business_partners ibp
WHERE btrim(coalesce(ibp.barcode_label, '')) <> ''
  AND btrim(ibp.barcode_label) IS DISTINCT FROM btrim(coalesce(ibp.customer_item_number, ''))
  AND NOT EXISTS (
    SELECT 1 FROM item_customer_codes c
    WHERE c.partner_id = ibp.partner_id AND c.customer_product_code = btrim(ibp.barcode_label)
  );

-- Same customer + code + channel cannot point at two items.
CREATE UNIQUE INDEX IF NOT EXISTS icc_partner_code_channel_unique
  ON item_customer_codes (partner_id, customer_product_code, (coalesce(channel, '')))
  WHERE is_active;
