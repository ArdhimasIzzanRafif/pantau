// Run against a local app/database; all fixtures belong to an isolated organization.
import "dotenv/config"
import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { deleteOrganizationData } from "../src/lib/delete-organization"

const cookieName = process.env.TEST_SECURE_COOKIES === "true" ? "__Secure-authjs.session-token" : "authjs.session-token"

test("transfer manual langsung kirim; outlet tetap disetujui; stok atomik dan tidak terpotong dua kali", { timeout: 120_000 }, async () => {
  const base = process.env.TEST_APP_URL || "http://localhost:3000"
  const connection = process.env.DATABASE_URL!
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(connection).hostname))
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) })
  let organizationId: string | undefined
  const userIds: string[] = []
  try {
    const marker = randomUUID()
    const future = new Date(Date.now() + 86400000)
    const org = await db.organization.create({ data: { name: "Manual transfer QA", slug: `manual-transfer-qa-${marker}`, status: "ACTIVE", plan: "PRO", trialEndsAt: future } })
    organizationId = org.id
    const from = await db.location.create({ data: { organizationId: org.id, name: "Gudang QA", type: "WAREHOUSE" } })
    const to = await db.location.create({ data: { organizationId: org.id, name: "Outlet QA", type: "OUTLET", fulfillmentWarehouseId: from.id } })
    async function actor(role: "OWNER" | "ADMIN_GUDANG" | "SUPERVISOR", locationId?: string) {
      const user = await db.user.create({ data: { email: `${role}-${marker}@transfer-test.invalid`, organizations: { create: {
        organizationId: org.id, role, ...(locationId ? { assignedLocations: { create: { locationId } } } : {}),
      } } } })
      userIds.push(user.id)
      const token = await encode({ secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET!, salt: cookieName, token: {
        id: user.id, email: user.email, organizationId: org.id, role, orgStatus: "ACTIVE", orgPlan: "PRO", orgExpiresAt: future.toISOString(),
        locationIds: locationId ? [locationId] : [], identityCheckedAt: Math.floor(Date.now() / 1000),
      } })
      return (route: string, body: unknown) => fetch(`${base}${route}`, { method: "POST", redirect: "manual",
        headers: { Cookie: `${cookieName}=${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) })
    }
    const owner = await actor("OWNER")
    const warehouse = await actor("ADMIN_GUDANG", from.id)
    const outlet = await actor("SUPERVISOR", to.id)
    const item = await db.inventoryItem.create({ data: { organizationId: org.id, name: "Beef QA", unit: "pcs", costPrice: 1000 } })
    const scarce = await db.inventoryItem.create({ data: { organizationId: org.id, name: "Bahan terbatas QA", unit: "pcs" } })
    await db.stockBalance.createMany({ data: [
      { organizationId: org.id, itemId: item.id, locationId: from.id, quantity: 10 },
      { organizationId: org.id, itemId: item.id, locationId: to.id, quantity: 0 },
      { organizationId: org.id, itemId: scarce.id, locationId: from.id, quantity: 1 },
    ] })
    const batch = await db.stockBatch.create({ data: { organizationId: org.id, itemId: item.id, locationId: from.id, batchNumber: marker, initialQuantity: 10, quantity: 10, costPrice: 1000 } })
    await db.inventoryLocationSetting.create({ data: { organizationId: org.id, itemId: item.id, locationId: to.id, minStock: 5 } })
    const quantity = async (locationId: string) => Number((await db.stockBalance.findUniqueOrThrow({ where: { itemId_locationId: { itemId: item.id, locationId } } })).quantity)
    const send = (qty: number) => ({ fromLocationId: from.id, toLocationId: to.id, items: [{ itemId: item.id, quantity: qty }] })
    const expectStatus = async (response: Response, status: number) => {
      const body = await response.json()
      assert.equal(response.status, status, JSON.stringify(body))
      return body
    }

    const manual = await expectStatus(await warehouse("/api/transfers", send(2)), 201)
    assert.equal(manual.status, "SENT")
    assert.ok(manual.sentAt)
    assert.equal(manual.approvedAt, null)
    assert.equal(manual.autoReplenishment, false)
    assert.equal(await quantity(from.id), 8)
    assert.equal(await quantity(to.id), 0)
    assert.equal(await db.stockReservation.count({ where: { stockTransferId: manual.id } }), 0)
    assert.equal(await db.stockTransferBatchAllocation.count({ where: { transferItem: { transferId: manual.id } } }), 1)
    assert.equal(await db.alert.count({ where: { organizationId: org.id, referenceId: manual.id, type: "TRANSFER_SENT" } }), 1)
    assert.equal(await db.auditLog.count({ where: { organizationId: org.id, entityId: manual.id, action: "REQUEST_TRANSFER_APPROVAL" } }), 0)
    await expectStatus(await warehouse(`/api/transfers/${manual.id}/dispatch`, {}), 409)
    assert.equal(await quantity(from.id), 8)
    await expectStatus(await owner(`/api/transfers/${manual.id}/confirm`, { action: "receive" }), 200)
    assert.equal(await quantity(to.id), 2)

    // A failure for any item rolls back the transfer, batch, ledger and notification.
    const count = await db.stockTransfer.count({ where: { organizationId: org.id } })
    await expectStatus(await warehouse("/api/transfers", { ...send(1), items: [{ itemId: item.id, quantity: 1 }, { itemId: scarce.id, quantity: 100 }] }), 409)
    assert.equal(await db.stockTransfer.count({ where: { organizationId: org.id } }), count)
    assert.equal(await quantity(from.id), 8)
    assert.equal(Number((await db.stockBatch.findUniqueOrThrow({ where: { id: batch.id } })).quantity), 8)
    await expectStatus(await warehouse("/api/transfers", send(0.0001)), 400)
    await expectStatus(await outlet("/api/transfers", send(1)), 403)

    const request = await expectStatus(await outlet("/api/replenishment", { locationId: to.id, itemId: item.id, quantity: 3 }), 201)
    const pending = await db.stockTransfer.findUniqueOrThrow({ where: { id: request.id }, include: { items: true } })
    assert.equal(pending.status, "PENDING")
    assert.equal(pending.outletRequested, true)
    assert.equal(pending.autoReplenishment, true)
    await expectStatus(await warehouse(`/api/transfers/${pending.id}/dispatch`, {}), 409)
    assert.equal(await quantity(from.id), 8)
    await expectStatus(await warehouse(`/api/transfers/${pending.id}/review`, { action: "approve", sentItems: [{ id: pending.items[0].id, quantity: 3 }] }), 200)
    assert.equal((await db.stockTransfer.findUniqueOrThrow({ where: { id: pending.id } })).status, "APPROVED")
    assert.equal(await quantity(from.id), 8)
    // Direct sends cannot spend stock already reserved for an outlet request.
    await expectStatus(await warehouse("/api/transfers", send(6)), 409)
    assert.equal(await quantity(from.id), 8)
    await expectStatus(await warehouse(`/api/transfers/${pending.id}/dispatch`, {}), 200)
    assert.equal(await quantity(from.id), 5)
    await expectStatus(await owner(`/api/transfers/${pending.id}/confirm`, { action: "receive", receivedItems: [{ id: pending.items[0].id, receivedQty: 3, damagedQty: 0 }] }), 200)
    assert.equal(await quantity(to.id), 5)

    // Existing manual requests can ship without review, only from their source location.
    const legacy = await db.stockTransfer.create({ data: { organizationId: org.id, fromLocationId: from.id, toLocationId: to.id, status: "PENDING", items: { create: { itemId: item.id, quantity: 1 } } } })
    await expectStatus(await outlet(`/api/transfers/${legacy.id}/dispatch`, {}), 403)
    await expectStatus(await warehouse(`/api/transfers/${legacy.id}/dispatch`, {}), 200)
    assert.equal(await quantity(from.id), 4)
    await expectStatus(await warehouse(`/api/transfers/${legacy.id}/dispatch`, {}), 409)

    // Concurrent manual sends cannot oversell the same balance.
    const concurrent = await Promise.all([warehouse("/api/transfers", send(3)), warehouse("/api/transfers", send(3))])
    assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 409])
    assert.equal(await quantity(from.id), 1)
    assert.equal(await db.stockMovement.count({ where: { organizationId: org.id, locationId: from.id, itemId: item.id, type: "TRANSFER_OUT" } }), 4)
  } finally {
    try {
      if (organizationId) await deleteOrganizationData(db, organizationId)
      if (userIds.length) await db.user.deleteMany({ where: { id: { in: userIds } } })
    } finally { await db.$disconnect() }
  }
})
