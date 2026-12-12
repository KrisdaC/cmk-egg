import { db } from "./db";
import { sql } from "drizzle-orm";

export class SiteRuleError extends Error {
  constructor(public status: number, message: string, public field = "partnerBranchCode") {
    super(message);
  }
}

/**
 * Branch-code rules for a delivery site (UAT finding D1). `site` is the full record as it will be
 * saved (for an update: the stored row merged with the changes).
 *  - a customer that orders by file needs a branch code on every active site
 *  - a branch code belongs to one active site per customer
 */
export async function checkSiteBranchCode(site: {
  id?: number;
  partnerId: number;
  partnerBranchCode?: string | null;
  isActive?: boolean | null;
}) {
  if (site.isActive === false) return; // a retired site may keep any code
  const code = (site.partnerBranchCode ?? "").trim();

  if (!code) {
    const p = (await db.execute(sql`SELECT orders_by_file, nickname FROM business_partners WHERE id = ${site.partnerId}`)).rows[0] as any;
    if (p?.orders_by_file) {
      throw new SiteRuleError(400, `ลูกค้า ${p.nickname} ส่ง PO เป็นไฟล์ — ต้องระบุรหัสสาขาของสถานที่จัดส่ง`);
    }
    return;
  }

  const clash = (await db.execute(sql`
    SELECT display_name, site_code FROM delivery_sites
    WHERE partner_id = ${site.partnerId} AND is_active
      AND lower(btrim(partner_branch_code)) = ${code.toLowerCase()}
      AND id <> ${site.id ?? 0}
    LIMIT 1
  `)).rows[0] as any;
  if (clash) {
    throw new SiteRuleError(409, `รหัสสาขา ${code} ถูกใช้แล้วโดย "${clash.display_name}" (${clash.site_code}) — ลูกค้าเดียวกัน 1 รหัสต่อ 1 สถานที่`);
  }
}
