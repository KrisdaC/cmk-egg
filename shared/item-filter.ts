// Search and filters for the item list (UAT finding K3).
// The search used to look at SKU, name and item number only, so 'BigC', 'Makro' and 'FG' found
// nothing. It now reads everything the list shows: customer, role, type, status, units, customer codes.

export interface FilterableItem {
  sku?: string | null;
  name?: string | null;
  itemNumber?: string | null;
  barcodeLabel?: string | null;
  itemRole?: string | null;
  itemType?: string | null;
  isActive?: string | null;
  sellingUnit?: string | null;
  packUnit?: string | null;
  primarySize?: string | null;
  partners?: { partnerId: number; partnerCode?: string | null; partnerName?: string | null }[];
  customerCodes?: { partnerId: number; customerProductCode: string; barcode?: string | null; isActive?: boolean | null }[];
}

export interface ItemFilters {
  query?: string;
  role?: string | null;                 // 'FG' | 'WIP' ... | null = all
  partnerId?: number | "none" | null;   // a customer, 'none' = items with no customer, null = all
  status?: "active" | "inactive" | null;
}

/** Customers of an item: its links plus any customer that has a code for it. */
export function itemPartnerIds(item: FilterableItem): number[] {
  return Array.from(new Set([
    ...(item.partners ?? []).map(p => p.partnerId),
    ...(item.customerCodes ?? []).map(c => c.partnerId),
  ]));
}

/** One lowercase string holding everything a user may type to find the item. */
export function itemSearchText(item: FilterableItem, partnerNames: ReadonlyMap<number, string>): string {
  const customerWords: string[] = [];
  for (const id of itemPartnerIds(item)) {
    const link = item.partners?.find(p => p.partnerId === id);
    customerWords.push(partnerNames.get(id) ?? "", link?.partnerCode ?? "", link?.partnerName ?? "");
  }
  const active = item.isActive === "active";
  return [
    item.sku, item.name, item.itemNumber, item.barcodeLabel, item.itemRole, item.itemType,
    item.sellingUnit, item.packUnit, item.primarySize,
    active ? "active ใช้งาน" : "inactive ไม่ใช้งาน",
    ...customerWords,
    ...(item.customerCodes ?? []).flatMap(c => [c.customerProductCode, c.barcode ?? ""]),
  ].filter(Boolean).join(" ").toLowerCase();
}

/** Every word typed must be found somewhere ("bigc fg" = BigC finished goods). */
export function matchesItemSearch(item: FilterableItem, query: string, partnerNames: ReadonlyMap<number, string>): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const hay = itemSearchText(item, partnerNames);
  return tokens.every(t => hay.includes(t));
}

export function filterItems<T extends FilterableItem>(items: readonly T[], f: ItemFilters, partnerNames: ReadonlyMap<number, string>): T[] {
  return items.filter(item => {
    if (f.role && (item.itemRole ?? "") !== f.role) return false;
    if (f.status === "active" && item.isActive !== "active") return false;
    if (f.status === "inactive" && item.isActive === "active") return false;
    if (f.partnerId === "none") { if (itemPartnerIds(item).length > 0) return false; }
    else if (typeof f.partnerId === "number" && !itemPartnerIds(item).includes(f.partnerId)) return false;
    return matchesItemSearch(item, f.query ?? "", partnerNames);
  });
}

/** Counts per value for the filter chips, ignoring that filter itself so the numbers stay meaningful. */
export function countBy<T>(items: readonly T[], key: (i: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) { const k = key(i); out[k] = (out[k] ?? 0) + 1; }
  return out;
}
