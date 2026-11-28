// Uses the disposable local database created by run-confirmation-qa.cjs only.
import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"

test("supplier receipt and outlet transfer stay separate, with complete stock movements on a slow database", { timeout: 120_000 }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!)
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname))
  assert.equal(url.pathname, "/pantau_confirmation_test")
  const base = new URL(process.env.TEST_APP_URL!)
  assert.equal(base.hostname, "127.0.0.1")
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }) })
  const baseline = process.env.EXPECT_TRANSFER_TIMEOUT === "true"
  try {
    const org = await db.organization.create({ data: { name: "Transfer QA", slug: `transfer-qa-${randomUUID()}`, status: "ACTIVE", plan: "PRO" } })
    const warehouse = await db.location.create({ data: { organizationId: org.id, name: "Gudang QA", type: "WAREHOUSE" } })
    const outlet = await db.location.create({ data: { organizationId: org.id, name: "Outlet QA", type: "OUTLET", fulfillmentWarehouseId: warehouse.id } })
    const beef = await db.inventoryItem.create({ data: { organizationId: org.id, name: "Beef", unit: "pcs", costPrice: 10_000 } })
    await db.inventoryLocationSetting.create({ data: { organizationId: org.id, itemId: beef.id, locationId: outlet.id, minStock: 2 } })
    await db.stockBalance.createMany({ data: [warehouse, outlet].map(location => ({ organizationId: org.id, locationId: location.id, itemId: beef.id, quantity: 0 })) })
    const cookies: Record<string, string> = {}
    for (const role of ["OWNER", "SUPERVISOR"] as const) {
      const user = await db.user.create({ data: { name: role, email: `${randomUUID()}@transfer-qa.invalid` } })
      await db.organizationUser.create({ data: { organizationId: org.id, userId: user.id, role, ...(role === "SUPERVISOR" ? { assignedLocations: { create: { locationId: outlet.id } } } : {}) } })
      const jwt = await encode({ secret: process.env.AUTH_SECRET!, salt: "authjs.session-token", token: {
        id: user.id, email: user.email, organizationId: org.id, role, orgStatus: "ACTIVE", orgPlan: "PRO", orgExpiresAt: null,
        locationIds: role === "OWNER" ? [] : [outlet.id], identityCheckedAt: Math.floor(Date.now() / 1000),
      } })
      cookies[role] = `authjs.session-token=${jwt}`
    }
    const request = async (path: string, body?: unknown, role = "OWNER") => {
      const response = await fetch(new URL(path, base), { method: body === undefined ? "GET" : "POST", headers: { Cookie: cookies[role], "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      const text = await response.text()
      let data: { id: string; items: Array<{ id: string; status: string }>; transfers?: unknown; order?: unknown; error?: string }
      try { data = JSON.parse(text) } catch { data = { id: "", items: [], error: text.slice(0, 100) } }
      return { status: response.status, data }
    }
    const balance = async (locationId: string) => Number((await db.stockBalance.findUniqueOrThrow({ where: { itemId_locationId: { itemId: beef.id, locationId } } })).quantity)
    await t.test("Barang Masuk from a supplier increases warehouse stock and does not create an outlet transfer", async () => {
      const supplier = await db.supplier.create({ data: { organizationId: org.id, name: "Supplier QA" } })
      const result = await request("/api/goods-receipts", { locationId: warehouse.id, supplierId: supplier.id, clientRequestId: randomUUID(), items: [{ itemId: beef.id, inputQuantity: 10, inputUnit: "base", inputUnitCost: 10_000 }] })
      assert.equal(result.status, 201, JSON.stringify(result))
      assert.equal(await balance(warehouse.id), 10)
      assert.equal(await balance(outlet.id), 0)
      assert.equal(await db.stockTransfer.count({ where: { organizationId: org.id } }), 0)
    })
    if (!baseline) {
      await db.$executeRawUnsafe(`CREATE FUNCTION qa_slow_transfer_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(5.5); RETURN NEW; END $$`)
      await db.$executeRawUnsafe(`CREATE TRIGGER qa_slow_transfer_insert BEFORE INSERT ON "StockTransfer" FOR EACH ROW EXECUTE FUNCTION qa_slow_transfer_insert()`)
    }
    const need = await request("/api/replenishment", { locationId: outlet.id, itemId: beef.id, quantity: 4, inputUnit: "base" })
    assert.equal(need.status, 201, JSON.stringify(need))
    const id = need.data.id
    const transfer = await db.stockTransfer.findUniqueOrThrow({ where: { id }, include: { items: true } })
    assert.equal(await db.purchaseRequest.count({ where: { organizationId: org.id } }), 0)
    assert.equal(await db.purchaseOrder.count({ where: { organizationId: org.id } }), 0)

    // Delay the status change INSIDE the real PostgreSQL transaction.
    await db.$executeRawUnsafe(`CREATE FUNCTION qa_slow_transfer() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status <> OLD.status THEN PERFORM pg_sleep(5.5); END IF; RETURN NEW; END $$`)
    await db.$executeRawUnsafe(`CREATE TRIGGER qa_slow_transfer BEFORE UPDATE ON "StockTransfer" FOR EACH ROW EXECUTE FUNCTION qa_slow_transfer()`)
    await t.test("approval only reserves stock; it does not send, receive, or buy from a supplier", async () => {
      const result = await request(`/api/transfers/${id}/review`, { action: "approve", sentItems: [{ id: transfer.items[0].id, quantity: 4, inputUnit: "base" }] })
      assert.equal(result.status, baseline ? 500 : 200, JSON.stringify(result))
      assert.equal((await db.stockTransfer.findUniqueOrThrow({ where: { id } })).status, baseline ? "PENDING" : "APPROVED")
      assert.equal(await balance(warehouse.id), 10)
      assert.equal(await balance(outlet.id), 0)
      assert.equal(await db.stockReservation.count({ where: { stockTransferId: id, status: "ACTIVE" } }), baseline ? 0 : 1)
      assert.equal(await db.purchaseRequest.count({ where: { organizationId: org.id } }), 0)
    })
    if (baseline) return
    await t.test("an outlet-only supervisor cannot send goods from an unassigned warehouse", async () => {
      assert.equal((await request(`/api/transfers/${id}/dispatch`, {}, "SUPERVISOR")).status, 403)
      assert.equal(await balance(warehouse.id), 10)
    })
    await t.test("dispatch deducts warehouse stock once, while the outlet still has no goods", async () => {
      const result = await request(`/api/transfers/${id}/dispatch`, {})
      assert.equal(result.status, 200, JSON.stringify(result))
      assert.equal(await balance(warehouse.id), 6)
      assert.equal(await balance(outlet.id), 0)
      assert.equal((await request(`/api/transfers/${id}/dispatch`, {})).status, 409)
      assert.equal(await balance(warehouse.id), 6)
    })
    await t.test("only good goods increase outlet stock; damage and remaining demand stay traceable", async () => {
      const result = await request(`/api/transfers/${id}/confirm`, { action: "receive", notes: "Satu kemasan rusak", receivedItems: [{ id: transfer.items[0].id, receivedQty: 3, damagedQty: 1 }] }, "SUPERVISOR")
      assert.equal(result.status, 200, JSON.stringify(result))
      assert.equal(await balance(warehouse.id), 6)
      assert.equal(await balance(outlet.id), 3)
      assert.equal((await db.stockTransfer.findUniqueOrThrow({ where: { id } })).status, "RECEIVED")
      const damage = await db.stockAdjustment.findFirstOrThrow({ where: { organizationId: org.id, type: "DAMAGE" } })
      assert.equal(Number(damage.quantity), 1)
      assert.equal(Number(damage.totalCost), 10_000)
      const followup = await db.stockTransfer.findFirstOrThrow({ where: { organizationId: org.id, status: "PENDING", items: { some: { sourceOutstandingItemId: transfer.items[0].id } } }, include: { items: true } })
      assert.equal(Number(followup.items[0].quantity), 1)
      assert.equal(await db.purchaseRequest.count({ where: { organizationId: org.id } }), 0)
      assert.equal((await request(`/api/transfers/${id}/confirm`, { action: "receive", receivedItems: [{ id: transfer.items[0].id, receivedQty: 4 }] })).status, 409)
      assert.equal(await balance(outlet.id), 3)
    })
    await t.test("active transfers, completed history, and needs are separate server-paginated lists", async () => {
      const supplier = await db.supplier.findFirstOrThrow({ where: { organizationId: org.id } })
      const purchase = await db.purchaseOrder.create({ data: { organizationId: org.id, supplierId: supplier.id, locationId: warehouse.id, shortCode: "QA-ONLY", message: "Purchased separately", isManual: true } })
      const active = await request("/api/transfers?status=PENDING,APPROVED,SENT&perPage=5")
      const history = await request("/api/transfers?status=RECEIVED,REJECTED&perPage=5")
      const needs = await request("/api/replenishment?unsubmitted=true&page=1")
      assert.equal(active.status, 200)
      assert.equal(history.status, 200)
      assert.equal(needs.status, 200)
      assert.ok(active.data.items.every((entry: { status: string }) => ["PENDING", "APPROVED", "SENT"].includes(entry.status)))
      assert.ok(history.data.items.some((entry: { id: string }) => entry.id === id))
      assert.ok(!active.data.items.some(entry => entry.id === purchase.id))
      assert.ok(!history.data.items.some(entry => entry.id === purchase.id))
      assert.equal(needs.data.transfers, undefined)
      assert.equal(needs.data.order, undefined)
      assert.equal(await db.purchaseOrder.count({ where: { organizationId: org.id } }), 1)
    })
    await t.test("several outlet items create one request without placing a supplier order", async () => {
      const nextOutlet = await db.location.create({ data: { organizationId: org.id, name: "Outlet Kedua", type: "OUTLET", fulfillmentWarehouseId: warehouse.id } })
      const bun = await db.inventoryItem.create({ data: { organizationId: org.id, name: "Bun", unit: "pcs", costPrice: 2_000 } })
      await db.stockBalance.createMany({ data: [
        { organizationId: org.id, locationId: warehouse.id, itemId: bun.id, quantity: 5 },
        { organizationId: org.id, locationId: nextOutlet.id, itemId: bun.id, quantity: 0 },
        { organizationId: org.id, locationId: nextOutlet.id, itemId: beef.id, quantity: 0 },
      ] })
      await db.inventoryLocationSetting.createMany({ data: [beef, bun].map(item => ({ organizationId: org.id, locationId: nextOutlet.id, itemId: item.id, minStock: 2 })) })
      const result = await request("/api/replenishment", { locationId: nextOutlet.id, lines: [beef, bun].map(item => ({ itemId: item.id, quantity: 1, inputUnit: "base" })) })
      assert.equal(result.status, 201, JSON.stringify(result))
      const created = await db.stockTransfer.findMany({ where: { toLocationId: nextOutlet.id }, include: { items: true } })
      assert.equal(created.length, 1)
      assert.equal(created[0].items.length, 2)
      assert.equal(created[0].status, "PENDING")
      assert.equal(await balance(warehouse.id), 6)
      assert.equal(await db.purchaseOrder.count({ where: { organizationId: org.id } }), 1)
    })
    await t.test("a failed audit rolls back a newly created transfer, rather than leaving a hidden saved request", async () => {
      const before = await db.stockTransfer.count({ where: { organizationId: org.id } })
      await db.$executeRawUnsafe(`CREATE FUNCTION qa_fail_transfer_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'REQUEST_TRANSFER_APPROVAL' THEN RAISE EXCEPTION 'QA_ONLY_TECHNICAL_AUDIT_FAILURE'; END IF; RETURN NEW; END $$`)
      await db.$executeRawUnsafe(`CREATE TRIGGER qa_fail_transfer_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION qa_fail_transfer_audit()`)
      const result = await request("/api/transfers", { fromLocationId: warehouse.id, toLocationId: outlet.id, items: [{ itemId: beef.id, quantity: 1 }] })
      assert.equal(result.status, 500)
      assert.ok(!result.data.error?.includes("QA_ONLY"))
      assert.equal(await db.stockTransfer.count({ where: { organizationId: org.id } }), before)
      assert.equal(await balance(warehouse.id), 6)
    })
  } finally { await db.$disconnect() }
})
