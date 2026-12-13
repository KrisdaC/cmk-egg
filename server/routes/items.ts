import { Router } from "express";
import { db } from "../db";
import { items, itemBusinessPartners, businessPartners, itemCustomerCodes } from "@shared/schema";
import { eq, desc, and, sql } from "drizzle-orm";
import { autoMapForCodes } from "../heldLines";

const router = Router();

/** SQL list of values for IN (...) — drizzle does not bind JS arrays as one parameter. */
const inList = (values: string[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);

router.get("/", async (_req, res) => {
  try {
    const rows = await db.query.items.findMany({
      orderBy: desc(items.id),
      with: {
        partners: {
          with: { partner: true },
          where: eq(itemBusinessPartners.isActive, true),
        },
      },
    });

    // customer codes per item, for the list's search and its code column
    const codes = await db.select().from(itemCustomerCodes).orderBy(itemCustomerCodes.partnerId, itemCustomerCodes.customerProductCode);
    const byItem = new Map<number, typeof codes>();
    for (const c of codes) byItem.set(c.itemId, [...(byItem.get(c.itemId) ?? []), c]);

    res.json(rows.map((r) => ({ ...r, customerCodes: byItem.get(r.id) ?? [] })));
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Internal server error" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid item id" });
    }

    const item = await db.query.items.findFirst({
      where: eq(items.id, id),
      with: {
        partners: {
          with: { partner: true },
          where: eq(itemBusinessPartners.isActive, true),
        },
      },
    });

    if (!item) {
      return res.status(404).json({ message: "Item not found" });
    }

    const customerCodes = await db
      .select()
      .from(itemCustomerCodes)
      .where(eq(itemCustomerCodes.itemId, id))
      .orderBy(itemCustomerCodes.partnerId, itemCustomerCodes.customerProductCode);

    res.json({ ...item, customerCodes });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Internal server error" });
  }
});

/**
 * POST /api/items/lookup-customer-codes
 * Body: { partnerId, codes[], channel? }  channel = 'store' | 'dc' (from the PO type)
 * Matches each code against THIS customer's codes (item_customer_codes) only.
 * A code that points at two different items is never guessed: it comes back as
 * null and is listed in "__ambiguous" with the candidates.
 * Response: { [code]: item | null, __ambiguous?: { [code]: item[] } }
 */
router.post("/lookup-customer-codes", async (req, res) => {
  try {
    const { partnerId, codes, channel } = req.body as { partnerId: number; codes: string[]; channel?: string | null };
    if (!partnerId || !Array.isArray(codes) || codes.length === 0) {
      return res.status(400).json({ message: "partnerId and codes[] required" });
    }
    const wanted = Array.from(new Set(codes.map((c) => String(c).trim()).filter(Boolean)));
    const ch = channel === "store" || channel === "dc" ? channel : null;

    const rows = (await db.execute(sql`
      SELECT c.customer_product_code AS code, c.channel,
             i.id, i.sku, i.name, i.primary_size, i.secondary_size, i.eggs_per_pack, i.selling_unit,
             i.pack_unit, i.basket_unit, i.pack_per_basket
      FROM item_customer_codes c
      JOIN items i ON i.id = c.item_id
      WHERE c.partner_id = ${partnerId}
        AND c.is_active = true
        AND (c.valid_from IS NULL OR c.valid_from <= CURRENT_DATE)
        AND (c.valid_to IS NULL OR c.valid_to >= CURRENT_DATE)
        AND c.customer_product_code IN (${inList(wanted)})
    `)).rows as any[];

    const byCode = new Map<string, any[]>();
    for (const r of rows) {
      const k = String(r.code).trim();
      byCode.set(k, [...(byCode.get(k) ?? []), r]);
    }

    // Fallback: the item's own barcode / item number / SKU, only items that are this customer's or shared
    const missing = wanted.filter((c) => !byCode.has(c));
    const own = new Map<string, any[]>();
    if (missing.length > 0) {
      const alt = (await db.execute(sql`
        SELECT i.id, i.sku, i.name, i.primary_size, i.secondary_size, i.eggs_per_pack, i.selling_unit,
               i.pack_unit, i.basket_unit, i.pack_per_basket,
               i.barcode_label, i.item_number
        FROM items i
        WHERE i.is_active = 'active'
          AND (i.partner_id = ${partnerId} OR i.partner_id IS NULL)
          AND (i.barcode_label IN (${inList(missing)}) OR i.item_number IN (${inList(missing)}) OR i.sku IN (${inList(missing)}))
      `)).rows as any[];
      for (const r of alt) {
        for (const k of [r.barcode_label, r.item_number, r.sku]) {
          const key = k ? String(k).trim() : "";
          if (key && missing.includes(key) && !(own.get(key) ?? []).some((x) => x.id === r.id)) {
            own.set(key, [...(own.get(key) ?? []), r]);
          }
        }
      }
    }

    const result: Record<string, any> = {};
    const ambiguous: Record<string, any[]> = {};
    for (const code of wanted) {
      let cands = byCode.get(code) ?? own.get(code) ?? [];
      if (ch && cands.length > 1) {
        // prefer the row for this channel, then rows that apply to any channel
        const exact = cands.filter((c) => c.channel === ch);
        const any = cands.filter((c) => !c.channel);
        cands = exact.length ? exact : any.length ? any : cands;
      }
      const distinct = Array.from(new Map(cands.map((c) => [c.id, c])).values());
      if (distinct.length === 1) result[code] = distinct[0];
      else {
        result[code] = null;
        if (distinct.length > 1) {
          ambiguous[code] = distinct.map((d) => ({ id: d.id, sku: d.sku, name: d.name, channel: d.channel ?? null }));
        }
      }
    }
    if (Object.keys(ambiguous).length) result.__ambiguous = ambiguous;
    return res.json(result);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Lookup failed" });
  }
});

/**
 * PUT /api/items/:id/customer-codes
 * Replaces the item's customer codes. 409 (naming the item) if a code already belongs
 * to another item of the same customer and channel.
 */
router.put("/:id/customer-codes", async (req, res) => {
  try {
    const itemId = Number(req.params.id);
    if (Number.isNaN(itemId)) return res.status(400).json({ message: "Invalid item id" });
    const list = Array.isArray(req.body?.codes) ? req.body.codes : null;
    if (!list) return res.status(400).json({ message: "codes[] required" });

    const clean = list
      .map((c: any) => ({
        partnerId: Number(c.partnerId),
        customerProductCode: String(c.customerProductCode ?? "").trim(),
        barcode: c.barcode ? String(c.barcode).trim() : null,
        channel: c.channel === "store" || c.channel === "dc" ? c.channel : null,
        orderUnit: c.orderUnit ? String(c.orderUnit).trim() : null,
        isActive: c.isActive !== false,
      }))
      .filter((c: any) => c.partnerId && c.customerProductCode);

    const seen = new Set<string>();
    for (const c of clean) {
      const k = `${c.partnerId}|${c.customerProductCode}|${c.channel ?? ""}`;
      if (c.isActive && seen.has(k)) {
        return res.status(409).json({ message: `รหัส ${c.customerProductCode} ซ้ำในรายการนี้ (ลูกค้าและช่องทางเดียวกัน)` });
      }
      seen.add(k);
    }

    // clash with another item
    for (const c of clean.filter((x: any) => x.isActive)) {
      const clash = (await db.execute(sql`
        SELECT i.sku FROM item_customer_codes k JOIN items i ON i.id = k.item_id
        WHERE k.partner_id = ${c.partnerId} AND k.customer_product_code = ${c.customerProductCode}
          AND coalesce(k.channel, '') = ${c.channel ?? ""} AND k.is_active AND k.item_id <> ${itemId}
        LIMIT 1
      `)).rows as any[];
      if (clash.length) {
        return res.status(409).json({
          message: `รหัส ${c.customerProductCode} ถูกใช้แล้วโดยสินค้า ${clash[0].sku} (ลูกค้าและช่องทางเดียวกัน)`,
        });
      }
    }

    await db.transaction(async (tx) => {
      await tx.delete(itemCustomerCodes).where(eq(itemCustomerCodes.itemId, itemId));
      if (clean.length) await tx.insert(itemCustomerCodes).values(clean.map((c: any) => ({ ...c, itemId })));
      // a customer with a code for this item is linked to it (the link table drives the partner chips)
      const partnerIds: number[] = Array.from(new Set<number>(clean.map((c: any) => c.partnerId)));
      for (const partnerId of partnerIds) {
        await tx.insert(itemBusinessPartners).values({ itemId, partnerId, isActive: true }).onConflictDoNothing();
      }
    });

    const saved = await db.select().from(itemCustomerCodes).where(eq(itemCustomerCodes.itemId, itemId));
    // uploaded PO lines that were waiting for one of these codes become order lines now
    const filled = await autoMapForCodes(itemId, clean).catch((e) => { console.error("auto-map held lines failed", e); return { mapped: 0, skipped: [] }; });
    res.setHeader("X-Held-Lines-Mapped", String(filled.mapped));
    return res.json(saved);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal server error" });
  }
});

/** Packs per basket: as sent, else eggs per basket ÷ eggs per pack when it divides evenly, else unchanged. */
function packPerBasketFor(data: any): number | null | undefined {
  if (data.pack_per_basket !== undefined) return data.pack_per_basket;
  const basket = Number(data.eggs_per_basket);
  const pack = Number(data.eggs_per_pack);
  if (basket > 0 && pack > 0 && basket % pack === 0) return basket / pack;
  return undefined;
}

router.post("/", async (req, res) => {
  try {
    const data = req.body;

    const payload = {
      sku: data.sku,
      name: data.name,
      description: data.description,
      partnerId: data.partner_id ?? null,
      itemNumber: data.item_number,
      barcodeLabel: data.barcode_label ?? null,
      itemType: data.item_type,
      itemRole: data.item_role,
      baseUnit: data.base_unit,
      sellingUnit: data.selling_unit ?? null,
      packUnit: data.pack_unit,
      paletteUnit: data.palette_unit,
      basketUnit: data.basket_unit ?? null,
      eggsPerBasket: data.eggs_per_basket ?? null,
      eggsPerPack: data.eggs_per_pack ?? null,
      // The item form does not send these three. A missing value must leave the stored one alone
      // (undefined is skipped by the update); only an explicit null clears it.
      eggsPerPalette: data.eggs_per_palette,
      packPerBasket: packPerBasketFor(data),
      basketPerPalette: data.basket_per_palette,
      isEgg: data.is_egg ?? false,
      primarySize: data.primary_size ?? null,
      secondarySize: data.secondary_size ?? null,
      minPrimary: data.min_primary ?? null,
      isActive: data.is_active,
      isSellable: data.is_sellable ?? false,
      isProducable: data.is_producable ?? false,
      isConsumable: data.is_consumable ?? false,
      storageUnit: data.storage_unit ?? null,
      basePerStorage: data.base_per_storage ?? null,
      basketSku: data.basket_sku ?? null,
      packagingProfile: data.packaging_profile ?? null,
      additionalMaterials: data.additional_materials ?? null,
      isEggItem: data.is_egg_item ?? data.is_egg ?? false,
      eggContentType: data.egg_content_type ?? null,
      primaryGrade: data.primary_grade ?? null,
      secondaryGrade: data.secondary_grade ?? null,
      minPrimaryGrade: data.min_primary_grade ?? null,
    };

    let savedItem: typeof items.$inferSelect;

    if (data.id) {
      const [updated] = await db
        .update(items)
        .set(payload)
        .where(eq(items.id, data.id))
        .returning();
      savedItem = updated;
    } else {
      if (data.sku) {
        const existing = await db
          .select({ id: items.id })
          .from(items)
          .where(eq(items.sku, data.sku))
          .limit(1);

        if (existing.length > 0) {
          return res
            .status(409)
            .json({ message: `SKU "${data.sku}" already exists` });
        }
      }

      const [created] = await db.insert(items).values(payload).returning();
      savedItem = created;
    }

    // Sync linked partners if provided
    if (Array.isArray(data.partner_ids)) {
      await syncItemPartners(savedItem.id, data.partner_ids);
    }

    return res.json(savedItem);
  } catch (err: any) {
    console.error(err);
    res.status(500).json({ message: "Internal server error" });
  }
});

// PUT /items/:id/partners — replace the full partner list for an item
router.put("/:id/partners", async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid item id" });
    }

    const { partner_ids } = req.body as { partner_ids: number[] };

    if (!Array.isArray(partner_ids)) {
      return res.status(400).json({ message: "partner_ids must be an array" });
    }

    await syncItemPartners(id, partner_ids);

    const updated = await db
      .select({
        id: itemBusinessPartners.id,
        partnerId: itemBusinessPartners.partnerId,
        customerItemNumber: itemBusinessPartners.customerItemNumber,
        barcodeLabel: itemBusinessPartners.barcodeLabel,
        partnerCode: businessPartners.code,
        partnerName: businessPartners.businessName,
      })
      .from(itemBusinessPartners)
      .leftJoin(
        businessPartners,
        eq(itemBusinessPartners.partnerId, businessPartners.id),
      )
      .where(eq(itemBusinessPartners.itemId, id));

    return res.json(updated);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (Number.isNaN(id)) {
      return res.status(400).json({ message: "Invalid item id" });
    }

    const deleted = await db.delete(items).where(eq(items.id, id)).returning();

    if (!deleted.length) {
      return res.status(404).json({ message: "Item not found" });
    }

    return res.status(204).send();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal server error" });
  }
});

async function syncItemPartners(itemId: number, partnerIds: number[]) {
  const existing = await db
    .select({ partnerId: itemBusinessPartners.partnerId })
    .from(itemBusinessPartners)
    .where(eq(itemBusinessPartners.itemId, itemId));

  const existingIds = new Set(existing.map((r) => r.partnerId));
  const newIds = new Set(partnerIds);

  // Insert new links
  const toInsert = partnerIds.filter((pid) => !existingIds.has(pid));
  if (toInsert.length > 0) {
    await db.insert(itemBusinessPartners).values(
      toInsert.map((pid) => ({ itemId, partnerId: pid, isActive: true })),
    );
  }

  // Delete removed links
  const toDelete = [...existingIds].filter((pid) => !newIds.has(pid));
  for (const pid of toDelete) {
    await db
      .delete(itemBusinessPartners)
      .where(
        and(
          eq(itemBusinessPartners.itemId, itemId),
          eq(itemBusinessPartners.partnerId, pid),
        ),
      );
  }
}

export default router;
