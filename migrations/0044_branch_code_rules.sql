-- Branch codes (UAT finding D1). The branch code is the key that matches a PO to a delivery site.
-- 1. customers that send POs as files must have a branch code on every active site
ALTER TABLE business_partners ADD COLUMN IF NOT EXISTS orders_by_file boolean NOT NULL DEFAULT false;
UPDATE business_partners SET orders_by_file = true
WHERE NOT orders_by_file AND nickname ~* '^(makro|big.?c|thai.?food)';

-- 2. one active site per customer and branch code. The index is created only when the data is
--    clean, so existing duplicates never block a deploy; the API refuses new ones either way.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM delivery_sites
    WHERE is_active AND btrim(coalesce(partner_branch_code, '')) <> ''
    GROUP BY partner_id, lower(btrim(partner_branch_code)) HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'ds_partner_branch_unique NOT created: duplicate branch codes exist (run deploy/uat_verify_branch_codes.sql, fix them, then re-run this migration)';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS ds_partner_branch_unique
      ON delivery_sites (partner_id, lower(btrim(partner_branch_code)))
      WHERE is_active AND btrim(coalesce(partner_branch_code, '')) <> '';
  END IF;
END $$;
