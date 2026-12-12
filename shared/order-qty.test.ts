import test from "node:test";
import assert from "node:assert/strict";
import { toPackQty, packsPerSellingUnit, packingSizeMismatch } from "./order-qty";

const bigcTray = { sellingUnit: "ตะกร้า", packUnit: "ถาด", basketUnit: "ตะกร้า", packPerBasket: 2 };

test("BigC sample: 28 cartons of B02023002 = 56 trays", () => {
  const r = toPackQty(28, bigcTray);
  assert.deepEqual(r, { ok: true, sellingQty: 28, packQty: 56, factor: 2 });
});

test("pack-selling items are not multiplied", () => {
  const r = toPackQty(30, { sellingUnit: "แพ็ค10", packUnit: "แพ็ค10", basketUnit: "ตะกร้า", packPerBasket: 14 });
  assert.equal(r.ok && r.packQty, 30);
});

test("carton item without packs per basket cannot be converted", () => {
  const r = toPackQty(4, { sellingUnit: "ตะกร้า", packUnit: "แพ็ค10", basketUnit: "ตะกร้า", packPerBasket: null });
  assert.equal(r.ok, false);
});

test("no selling unit cannot be converted", () => {
  assert.equal(toPackQty(4, { packUnit: "ถาด" }).ok, false);
  assert.equal(packsPerSellingUnit({ sellingUnit: "ใบ", packUnit: "ถาด" }), null);
});

test("file packing size vs item", () => {
  assert.equal(packingSizeMismatch(14, 14), false);
  assert.equal(packingSizeMismatch(7, 14), true);
  assert.equal(packingSizeMismatch(null, 14), false);
});
