import "dotenv/config"
import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import { deleteOrganizationData } from "../src/lib/delete-organization"

test("opname saves once even when stock posting waits longer than five seconds", { timeout: 60_000 }, async () => {
  const databaseUrl = process.env.DATABASE_URL!
  assert.equal(new URL(databaseUrl).hostname, "127.0.0.1", "Use an isolated local test database")
  const pool = new Pool({ connectionString: databaseUrl })
  const db = new PrismaClient({ adapter: new PrismaPg(pool) })
  const base = process.env.TEST_APP_URL || "http://localhost:3000"
  const marker = randomUUID()
  let organizationId: string | undefined
  let userId: string | undefined

  try {
    const org = await db.organization.create({ data: { name: "Opname API test", slug: marker, status: "ACTIVE", plan: "PRO" } })
    organizationId = org.id
    const user = await db.user.create({ data: { name: "Opname test", email: marker + "@opname-test.invalid" } })
    userId = user.id
    await db.organizationUser.create({ data: { organizationId, userId, role: "OWNER" } })
    const location = await db.location.create({ data: { organizationId, name: "Outlet test", type: "OUTLET" } })
    const token = await encode({
      secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET!,
      salt: "authjs.session-token",
      token: {
        id: userId, email: user.email, organizationId, role: "OWNER", orgStatus: "ACTIVE", orgPlan: "PRO",
        locationIds: [location.id], identityCheckedAt: Math.floor(Date.now() / 1000),
      },
    })
    const headers = { Cookie: "authjs.session-token=" + token, "Content-Type": "application/json" }
    const items = []
    for (const [name, stock, physicalQty] of [
      ["Zero", 0, 0], ["Nontracking", 0, 0], ["Patty", 17, 16], ["Bun", 18, 18], ["Lettuce", 460, 450],
    ] as const) {
      const item = await db.inventoryItem.create({ data: { organizationId, name, unit: "pcs", costPrice: 100, isTrackable: name !== "Nontracking" } })
      if (stock) {
        const batch = await db.stockBatch.create({ data: {
          organizationId, locationId: location.id, itemId: item.id, batchNumber: name,
          initialQuantity: stock, quantity: stock, costPrice: 100,
        } })
        await db.stockBalance.create({ data: { organizationId, locationId: location.id, itemId: item.id, quantity: stock } })
        await db.stockMovement.create({ data: {
          organizationId, locationId: location.id, itemId: item.id, type: "INITIAL_STOCK",
          quantity: stock, batchId: batch.id, createdById: userId,
        } })
      }
      items.push({ itemId: item.id, physicalQty })
    }

    const post = (path: string, body: object) => fetch(base + path, {
      method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(35_000),
    })
    const sessionResponse = await post("/api/opnames/session", { locationId: location.id })
    assert.equal(sessionResponse.status, 201, await sessionResponse.clone().text())
    const draft = await sessionResponse.json()
    assert.equal((await fetch(base + "/api/opnames", { headers })).status, 200)

    // Simulate a busy hosted database by holding the same location lock used for stock posting.
    const lock = await pool.connect()
    let response: Response
    try {
      await lock.query("BEGIN")
      await lock.query('SELECT id FROM "Location" WHERE id = $1 FOR UPDATE', [location.id])
      const saving = post("/api/opnames", { locationId: location.id, draftId: draft.id, submit: true, items })
      await new Promise(resolve => setTimeout(resolve, 6500))
      await lock.query("COMMIT")
      response = await saving
    } finally {
      await lock.query("ROLLBACK")
      lock.release()
    }
    const body = await response.text()
    assert.equal(response.status, 201, body)
    assert.equal(JSON.parse(body).status, "REVIEWED")
    const balance = await db.stockBalance.findMany({ where: { organizationId, locationId: location.id } })
    for (const item of items) {
      assert.equal(Number(balance.find(row => row.itemId === item.itemId)?.quantity ?? 0), item.physicalQty)
    }
    const corrections = await db.stockMovement.findMany({ where: { organizationId, referenceId: draft.id, type: "OPNAME_CORRECTION" } })
    assert.equal(corrections.length, 2)
    assert.equal(await db.stockOpnameItem.count({ where: { opnameId: draft.id } }), 5)

    const retry = await post("/api/opnames", { locationId: location.id, draftId: draft.id, submit: true, items })
    assert.equal(retry.status, 409)
    assert.equal(await db.stockMovement.count({ where: { organizationId, referenceId: draft.id, type: "OPNAME_CORRECTION" } }), 2)
  } finally {
    try {
      if (organizationId) await deleteOrganizationData(db, organizationId)
      if (userId) await db.user.delete({ where: { id: userId } })
    } finally {
      await db.$disconnect()
      await pool.end()
    }
  }
})
