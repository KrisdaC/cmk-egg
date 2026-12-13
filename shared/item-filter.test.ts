import test from "node:test";
import assert from "node:assert/strict";
import { filterItems, matchesItemSearch, itemPartnerIds, countBy } from "./item-filter";

const names = new Map<number, string>([[2, "BigC"], [1, "Makro"], [4, "Thaifood"]]);
const items = [
  { sku: "B02001014", name: "2000004617912 [Direct] WRF_ไข่ไก่เบอร์ 0", itemRole: "FG", itemType: "packed_egg_OEM", isActive: "active", sellingUnit: "ตะกร้า", packUnit: "แพ็ค10",
    partners: [{ partnerId: 2, partnerCode: "C002", partnerName: "BigC" }], customerCodes: [{ partnerId: 2, customerProductCode: "2000004617912" }] },
  { sku: "B01001014", name: "WRF_ไข่ไก่เบอร์ 0", itemRole: "FG", isActive: "active", partners: [], customerCodes: [{ partnerId: 2, customerProductCode: "2000004617912" }] },
  { sku: "M0001", name: "ARO ไข่ไก่เบอร์ 3", itemRole: "FG", isActive: "active", partners: [{ partnerId: 1, partnerCode: "C001", partnerName: "Makro" }] },
  { sku: "M0022", name: "ARO ไข่ไก่เบอร์ 3 (12)", itemRole: "FG", isActive: "inactive", partners: [{ partnerId: 1 }] },
  { sku: "30002", name: "ไข่ไก่เบอร์ 0 บรรจุ 10", itemRole: "FG", isActive: "active" },
  { sku: "P-TRAY", name: "ถาด 30", itemRole: "PACKAGING", isActive: "active" },
];
const skus = (r: { sku?: string | null }[]) => r.map(x => x.sku).join(",");

test("K3: 'BigC', 'Makro' and 'FG' now find items", () => {
  assert.equal(skus(filterItems(items, { query: "bigc" }, names)), "B02001014,B01001014");
  assert.equal(skus(filterItems(items, { query: "Makro" }, names)), "M0001,M0022");
  assert.equal(filterItems(items, { query: "fg" }, names).length, 5);
});

test("every word must match: 'makro inactive' is M0022 only", () => {
  assert.equal(skus(filterItems(items, { query: "makro inactive" }, names)), "M0022");
  assert.equal(skus(filterItems(items, { query: "bigc packaging" }, names)), "");
});

test("a customer code finds the item, also when the item has no link to that customer", () => {
  assert.equal(skus(filterItems(items, { query: "2000004617912" }, names)), "B02001014,B01001014");
  assert.deepEqual(itemPartnerIds(items[1]), [2]);
});

test("filters: role, customer, no customer, status", () => {
  assert.equal(skus(filterItems(items, { role: "PACKAGING" }, names)), "P-TRAY");
  assert.equal(skus(filterItems(items, { partnerId: 2 }, names)), "B02001014,B01001014");
  assert.equal(skus(filterItems(items, { partnerId: "none" }, names)), "30002,P-TRAY");
  assert.equal(skus(filterItems(items, { status: "inactive" }, names)), "M0022");
  assert.equal(skus(filterItems(items, { role: "FG", partnerId: 1, status: "active" }, names)), "M0001");
});

test("empty search and no filters return everything; unknown words return nothing", () => {
  assert.equal(filterItems(items, {}, names).length, items.length);
  assert.equal(matchesItemSearch(items[0], "   ", names), true);
  assert.equal(filterItems(items, { query: "zzz-nothing" }, names).length, 0);
});

test("countBy", () => {
  assert.deepEqual(countBy(items, i => i.itemRole ?? "-"), { FG: 5, PACKAGING: 1 });
});
