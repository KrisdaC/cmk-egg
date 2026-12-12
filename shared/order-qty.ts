// Two quantities on a customer order line (UAT finding X2 / B1).
//   selling quantity = what the customer ordered, in the item's selling unit (BigC: cartons / ตะกร้า)
//   pack quantity    = the same goods in packs; this is what production, packing and trips read
// The pack quantity is derived from the selling quantity, never typed in.

export interface UnitInfo {
  sellingUnit?: string | null;
  packUnit?: string | null;
  basketUnit?: string | null;
  packPerBasket?: number | null;
}

/** Packs in one selling unit, or null if it cannot be worked out from the item. */
export function packsPerSellingUnit(u: UnitInfo): number | null {
  const sel = (u.sellingUnit ?? "").trim();
  if (!sel) return null;
  if (u.basketUnit && sel === u.basketUnit.trim() && (u.packPerBasket ?? 0) > 0) return Number(u.packPerBasket);
  if (u.packUnit && sel === u.packUnit.trim()) return 1;
  return null;
}

export type QtyResult =
  | { ok: true; sellingQty: number; packQty: number; factor: number }
  | { ok: false; sellingQty: number; reason: string };

/** Pack quantity for an ordered selling quantity. */
export function toPackQty(sellingQty: number, u: UnitInfo): QtyResult {
  const factor = packsPerSellingUnit(u);
  if (factor === null) {
    return {
      ok: false,
      sellingQty,
      reason: !u.sellingUnit
        ? "สินค้ายังไม่มีหน่วยขาย"
        : `แปลง ${u.sellingUnit} เป็นแพ็คไม่ได้ — ตรวจ Pack per basket ของสินค้า`,
    };
  }
  return { ok: true, sellingQty, packQty: Math.round(sellingQty * factor), factor };
}

/** True when the file's packing size (packs per carton) disagrees with the item's. */
export function packingSizeMismatch(fileSize: number | null | undefined, itemPackPerBasket: number | null | undefined): boolean {
  if (!fileSize || !itemPackPerBasket) return false;
  return Number(fileSize) !== Number(itemPackPerBasket);
}
