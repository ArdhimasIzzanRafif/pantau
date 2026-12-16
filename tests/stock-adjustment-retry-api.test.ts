import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { encode } from "next-auth/jwt"
import { deleteOrganizationData } from "../src/lib/delete-organization"

test("retries only record one adjustment and reduce stock once", { timeout: 60_000 }, async () => {
  const databaseUrl = process.env.DATABASE_URL
  const appUrl = process.env.TEST_APP_URL
  const secret = process.env.AUTH_SECRET
  assert(databaseUrl && appUrl && secret, "Use a local test database and server")
  for (const url of [databaseUrl, appUrl]) {
    assert(["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname), "This test runs locally only")
  }

  const database = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const marker = randomUUID()
  let organizationId: string | undefined
  const userIds: string[] = []
  try {
    const organization = await database.organization.create({ data: { name: "Waste test", slug: `waste-${marker}`, status: "ACTIVE", plan: "PRO" } })
    organizationId = organization.id
    const outlet = await database.location.create({ data: { organizationId, name: "Outlet test", type: "OUTLET" } })
    const signIn = async (role: "OWNER" | "KASIR") => {
      const user = await database.user.create({ data: { name: role, email: `${role}-${marker}@waste.test` } })
      userIds.push(user.id)
      await database.organizationUser.create({ data: { organizationId: organization.id, userId: user.id, role, assignedLocations: { create: { locationId: outlet.id } } } })
      const salt = "authjs.session-token"
      const token = await encode({ secret, salt, token: {
        id: user.id, email: user.email, organizationId: organization.id, role,
        orgStatus: "ACTIVE", orgPlan: "PRO", locationIds: [outlet.id], identityCheckedAt: Math.floor(Date.now() / 1000),
      } })
      return async (body: Record<string, unknown>) => {
        const response = await fetch(`${appUrl}/api/stock-adjustments`, {
          method: "POST", headers: { Cookie: `${salt}=${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
        })
        const data = await response.json()
        return { status: response.status, data }
      }
    }
    const saveAsOwner = await signIn("OWNER")
    const saveAsCashier = await signIn("KASIR")
    const item = await database.inventoryItem.create({ data: { organizationId, name: "Burger", unit: "pcs", isTrackable: true } })
    const scope = { organizationId, itemId: item.id, locationId: outlet.id }
    const balance = await database.stockBalance.create({ data: { ...scope, quantity: 9 } })
    const batch = await database.stockBatch.create({ data: { ...scope, batchNumber: "A", initialQuantity: 1, quantity: 1 } })
    const incident = { locationId: outlet.id, itemId: item.id, batchId: batch.id, type: "WASTE", quantity: 1, note: "Burger rusak" }
    const payload = { ...incident, clientRequestId: randomUUID() }

    assert.equal((await saveAsOwner(incident)).status, 400, "Unkeyed submissions must not write stock")
    const [first, second] = await Promise.all([saveAsOwner(payload), saveAsOwner(payload)])
    assert.deepEqual([first.status, second.status].sort(), [200, 201], JSON.stringify([first.data, second.data]))
    assert.equal(first.data.id, second.data.id)
    assert.equal(Number((await database.stockBalance.findUniqueOrThrow({ where: { id: balance.id } })).quantity), 8)
    assert.equal(Number((await database.stockBatch.findUniqueOrThrow({ where: { id: batch.id } })).quantity), 0)
    const movements = await database.stockMovement.findMany({ where: { ...scope, type: "WASTE" } })
    assert.equal(movements.length, 1)
    assert.equal(movements[0].referenceId, first.data.id)
    assert.equal(Number(movements[0].quantity), -1)
    assert.equal(await database.auditLog.count({ where: { organizationId, entityId: first.data.id, action: "CREATE_STOCK_ADJUSTMENT" } }), 1)

    const retry = await saveAsOwner(payload)
    assert.equal(retry.status, 200, "Retry must succeed even after the selected batch is depleted")
    assert.equal(retry.data.id, first.data.id)
    assert.equal((await saveAsOwner({ ...payload, note: "Keterangan lain" })).status, 409)
    assert.equal((await saveAsCashier(payload)).status, 409)
    assert.equal(await database.stockAdjustment.count({ where: scope }), 1)

    const cashierIncident = { ...incident, batchId: null, clientRequestId: randomUUID() }
    const saved = await saveAsCashier(cashierIncident)
    assert.equal(saved.status, 201, JSON.stringify(saved.data))
    assert.equal((await saveAsCashier(cashierIncident)).data.id, saved.data.id)
    const separate = await saveAsCashier({ ...cashierIncident, clientRequestId: randomUUID() })
    assert.equal(separate.status, 201, "A separate incident with the same details is allowed")
    assert.notEqual(separate.data.id, saved.data.id)

    const tooMany = { ...cashierIncident, clientRequestId: randomUUID(), quantity: 7 }
    assert.equal((await saveAsCashier(tooMany)).status, 409)
    assert.equal(await database.stockAdjustment.count({ where: { ...scope, clientRequestId: tooMany.clientRequestId } }), 0)
    assert.equal(Number((await database.stockBalance.findUniqueOrThrow({ where: { id: balance.id } })).quantity), 6)
    assert.equal((await saveAsCashier({ ...tooMany, quantity: 1 })).status, 201, "A failed transaction must not consume the key")
    assert.equal(Number((await database.stockBalance.findUniqueOrThrow({ where: { id: balance.id } })).quantity), 5)

    const delayedIncident = { ...cashierIncident, clientRequestId: randomUUID() }
    const lockKey = `stock-adjustment:${organizationId}:${delayedIncident.clientRequestId}`
    let delayedSave: ReturnType<typeof saveAsCashier> | undefined
    await database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`
      delayedSave = saveAsCashier(delayedIncident)
      // Simulate a concurrent save taking longer than Prisma's default five seconds.
      await new Promise((resolve) => setTimeout(resolve, 6_000))
    }, { timeout: 15_000 })
    assert(delayedSave)
    const delayedResult = await delayedSave
    assert.equal(delayedResult.status, 201, JSON.stringify(delayedResult.data))
    assert.equal((await saveAsCashier(delayedIncident)).data.id, delayedResult.data.id)
    assert.equal(Number((await database.stockBalance.findUniqueOrThrow({ where: { id: balance.id } })).quantity), 4)
  } finally {
    try {
      if (organizationId) await deleteOrganizationData(database, organizationId)
      await database.user.deleteMany({ where: { id: { in: userIds } } })
    } finally {
      await database.$disconnect()
    }
  }
})
