import { db } from "./db";
import { sql } from "drizzle-orm";
import { toPackQty } from "@shared/order-qty";

export interface MapResult {
  mapped: number;
  skipped: { id: number; code: string; reason: string }[];
}

/**
 * Turn waiting held lines into real order lines for one item (T1).
 * A line ordered in cartons is converted with the item's packs per basket, exactly as the upload
 * does; a line that still cannot be converted stays waiting and is reported in `skipped`.
 */
export async function mapHeldLines(itemId: number, heldIds: number[]): Promise<MapResult> {
  const result: MapResult = { mapped: 0, skipped: [] };
  if (!heldIds.length) return result;

  const item = (await db.execute(sql`
    SELECT id, selling_unit, pack_unit, basket_unit, pack_per_basket
    FROM items WHERE id = ${itemId} AND is_active = 'active'
  `)).rows[0] as any;
  if (!item) throw new Error("ไม่พบสินค้า หรือสินค้าไม่ได้ใช้งาน");

  await db.transaction(async (tx) => {
    for (const heldId of heldIds) {
      const h = (await tx.execute(sql`SELECT * FROM order_held_lines WHERE id = ${heldId} AND status = 'waiting' FOR UPDATE`)).rows[0] as any;
      if (!h) continue; // already mapped or discarded

      const ordered = Number(h.qty);
      const inCartons = /^carton/i.test(h.file_unit ?? "");
      let quantity = Math.round(ordered);
      let sellingQty: number | null = null;
      let sellingUnit: string | null = null;
      if (inCartons) {
        const r = toPackQty(ordered, {
          sellingUnit: item.selling_unit, packUnit: item.pack_unit, basketUnit: item.basket_unit,
          packPerBasket: item.pack_per_basket != null ? Number(item.pack_per_basket) : null,
        });
        if (!r.ok) { result.skipped.push({ id: heldId, code: h.customer_item_code, reason: r.reason }); continue; }
        quantity = r.packQty; sellingQty = Math.round(ordered); sellingUnit = item.selling_unit;
      }
      if (quantity < 1) { result.skipped.push({ id: heldId, code: h.customer_item_code, reason: "จำนวนเป็น 0" }); continue; }

      const price = Number(h.unit_price ?? 0);
      const total = price * quantity;
      await tx.execute(sql`
        INSERT INTO order_items (order_id, item_id, quantity, unit_price, total_price, customer_item_code, selling_qty, selling_unit)
        VALUES (${h.order_id}, ${itemId}, ${quantity}, ${price}, ${total}, ${h.customer_item_code}, ${sellingQty}, ${sellingUnit})
      `);
      await tx.execute(sql`UPDATE orders SET total_amount = COALESCE(total_amount, 0) + ${total} WHERE id = ${h.order_id}`);
      await tx.execute(sql`UPDATE order_held_lines SET status = 'mapped', mapped_item_id = ${itemId}, mapped_at = now() WHERE id = ${heldId}`);
      result.mapped++;
    }
  });
  return result;
}

/** Waiting held lines that a customer code (optionally for one channel) now covers. */
export async function waitingIdsForCode(partnerId: number, code: string, channel: string | null): Promise<number[]> {
  const rows = (await db.execute(sql`
    SELECT id FROM order_held_lines
    WHERE status = 'waiting' AND partner_id = ${partnerId} AND customer_item_code = ${code}
      AND (${channel}::text IS NULL OR channel IS NULL OR channel = ${channel})
    ORDER BY id
  `)).rows as any[];
  return rows.map((r) => r.id);
}

/** After an item's customer codes are saved: fill the lines that were waiting for them. */
export async function autoMapForCodes(
  itemId: number,
  codes: { partnerId: number; customerProductCode: string; channel: string | null; isActive?: boolean }[],
): Promise<MapResult> {
  const total: MapResult = { mapped: 0, skipped: [] };
  for (const c of codes) {
    if (c.isActive === false) continue;
    const ids = await waitingIdsForCode(c.partnerId, c.customerProductCode, c.channel);
    const r = await mapHeldLines(itemId, ids);
    total.mapped += r.mapped;
    total.skipped.push(...r.skipped);
  }
  return total;
}
