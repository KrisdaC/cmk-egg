-- Run right after deploy/uat_migrate.sql (migration 0042), BEFORE pulling the new code.
-- Expect: links = with_code + link_only; codes_without_link = 0.
-- link_only are item-customer links that never had a code (they show as code-less rows in the item form).
SELECT count(*) AS links,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM item_customer_codes c WHERE c.item_id = ibp.item_id AND c.partner_id = ibp.partner_id)) AS with_code,
  count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM item_customer_codes c WHERE c.item_id = ibp.item_id AND c.partner_id = ibp.partner_id)) AS link_only
FROM item_business_partners ibp;
SELECT count(*) AS codes_without_link FROM item_customer_codes c
WHERE NOT EXISTS (SELECT 1 FROM item_business_partners b WHERE b.item_id = c.item_id AND b.partner_id = c.partner_id);
SELECT channel, count(*) FROM item_customer_codes GROUP BY 1 ORDER BY 1;  -- UAT on 2026-12-10: (none) 37, store 12, dc 12
