-- Run after deploy/uat_migrate.sql (migration 0044).
\echo '== customers that order by file (expect Makro, BigC, Thaifood) =='
SELECT code, nickname FROM business_partners WHERE orders_by_file ORDER BY code;
\echo '== duplicate branch codes among active sites (expect no rows) =='
SELECT bp.nickname, ds.partner_branch_code, count(*) AS sites, string_agg(ds.display_name, ' | ' ORDER BY ds.id) AS site_names
FROM delivery_sites ds JOIN business_partners bp ON bp.id = ds.partner_id
WHERE ds.is_active AND btrim(coalesce(ds.partner_branch_code, '')) <> ''
GROUP BY 1, 2 HAVING count(*) > 1;
\echo '== active sites of file-ordering customers with no branch code (expect no rows) =='
SELECT bp.nickname, ds.site_code, ds.display_name FROM delivery_sites ds JOIN business_partners bp ON bp.id = ds.partner_id
WHERE bp.orders_by_file AND ds.is_active AND btrim(coalesce(ds.partner_branch_code, '')) = '' ORDER BY 1, 2;
\echo '== unique index present (expect 1 row; none while duplicates exist) =='
SELECT indexname FROM pg_indexes WHERE indexname = 'ds_partner_branch_unique';
