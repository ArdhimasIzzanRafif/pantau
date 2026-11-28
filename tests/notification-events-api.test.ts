import "dotenv/config"
import assert from "node:assert/strict"
import test from "node:test"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { encode } from "next-auth/jwt"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { deleteOrganizationData } from "../src/lib/delete-organization"

const cookieName = process.env.TEST_SECURE_COOKIES === "true" ? "__Secure-authjs.session-token" : "authjs.session-token"

test("SSE hanya mengirim invalidasi setelah commit, terisolasi per bisnis, dan tidak mengubah aturan API", { timeout: 60_000 }, async () => {
  const base = process.env.TEST_APP_URL || "http://127.0.0.1:3100"
  const connection = process.env.DATABASE_URL!
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(connection).hostname))
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection }) })
  const orgs: string[] = [], users: string[] = [], stops: Array<() => void> = []
  try {
    assert.equal((await fetch(`${base}/api/notifications/events`)).status, 401)
    async function fixture(status: "ACTIVE" | "EXPIRED" = "ACTIVE") {
      const marker = randomUUID(), deadline = new Date(Date.now() + 86400000)
      const org = await db.organization.create({ data: { name: "Notification SSE QA", slug: `sse-qa-${marker}`, plan: "PRO", status, trialEndsAt: deadline } })
      orgs.push(org.id)
      const user = await db.user.create({ data: { email: `${marker}@sse-test.invalid`, organizations: { create: { organizationId: org.id, role: "OWNER" } } } })
      users.push(user.id)
      const token = await encode({ secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET!, salt: cookieName, token: {
        id: user.id, email: user.email, organizationId: org.id, role: "OWNER", orgStatus: status, orgPlan: "PRO", orgExpiresAt: deadline.toISOString(), locationIds: [], identityCheckedAt: Math.floor(Date.now() / 1000),
      } })
      return { id: org.id, headers: { Cookie: `${cookieName}=${token}` } }
    }
    const a = await fixture(), b = await fixture(), expired = await fixture("EXPIRED")
    assert.equal((await fetch(`${base}/api/notifications/events`, { headers: expired.headers })).status, 403)
    async function open(headers: Record<string, string>) {
      const abort = new AbortController()
      stops.push(() => abort.abort())
      const response = await fetch(`${base}/api/notifications/events`, { headers, signal: abort.signal })
      assert.equal(response.status, 200)
      assert.match(response.headers.get("content-type")!, /text\/event-stream/)
      assert.match(response.headers.get("cache-control")!, /no-store/)
      const events: Array<{ event: string; data: string }> = []
      const reader = response.body!.getReader(), decoder = new TextDecoder()
      let buffer = ""
      void (async () => {
        try {
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let boundary: number
            while ((boundary = buffer.indexOf("\n\n")) >= 0) {
              const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2)
              const event = frame.match(/^event: (.+)$/m)?.[1]
              if (event) events.push({ event, data: frame.match(/^data: (.*)$/m)?.[1] ?? "" })
            }
          }
        } catch (error) { if (!abort.signal.aborted) throw error }
      })()
      async function wait(event: string, after = 0) {
        const until = Date.now() + 5000
        while (Date.now() < until) {
          const found = events.slice(after).find(entry => entry.event === event)
          if (found) return found
          await delay(20)
        }
        throw new Error(`Missing SSE ${event}`)
      }
      await wait("ready")
      return { events, wait }
    }
    const streamA = await open(a.headers), secondDevice = await open(a.headers), streamB = await open(b.headers)
    // Queries and aborted writes must not create notifications.
    const beforeA = streamA.events.length, beforeB = streamB.events.length
    await db.organization.findUniqueOrThrow({ where: { id: a.id } })
    await assert.rejects(db.$transaction(async tx => {
      await tx.alert.create({ data: { organizationId: a.id, type: "TRANSFER_SENT", severity: "INFO", title: "Rolled back", message: "Must stay invisible" } })
      throw new Error("Intentional rollback")
    }))
    await delay(500)
    assert.equal(streamA.events.length, beforeA)
    assert.equal(streamB.events.length, beforeB)
    assert.equal(await db.alert.count({ where: { organizationId: a.id } }), 0)

    await db.$transaction(async tx => {
      await tx.alert.createMany({ data: [
        { organizationId: a.id, type: "TRANSFER_SENT", severity: "INFO", title: "Sent", message: "Existing alert API remains authoritative" },
        { organizationId: a.id, type: "GOODS_RECEIVED", severity: "INFO", title: "Received", message: "Same committed transaction" },
      ] })
    })
    assert.deepEqual(await streamA.wait("change", beforeA), { event: "change", data: "{}" })
    await secondDevice.wait("change")
    await delay(400)
    assert.equal(streamA.events.length, beforeA + 1, "one transaction produces one invalidation")
    assert.equal(streamB.events.length, beforeB, "other businesses receive no activity signal")
    const alertsA = await fetch(`${base}/api/alerts`, { headers: a.headers }).then(r => r.json())
    const alertsB = await fetch(`${base}/api/alerts`, { headers: b.headers }).then(r => r.json())
    assert.equal(alertsA.length, 2)
    assert.equal(alertsB.length, 0)
    // An actual transfer uses the unchanged business handler and wakes the
    // other session only after its stock/notification transaction commits.
    const warehouse = await db.location.create({ data: { organizationId: a.id, name: "SSE warehouse", type: "WAREHOUSE" } })
    const outlet = await db.location.create({ data: { organizationId: a.id, name: "SSE outlet", type: "OUTLET" } })
    const item = await db.inventoryItem.create({ data: { organizationId: a.id, name: "SSE item", unit: "pcs" } })
    await db.stockBalance.create({ data: { organizationId: a.id, itemId: item.id, locationId: warehouse.id, quantity: 3 } })
    await delay(400)
    const beforeTransfer = secondDevice.events.length
    const sentResponse = await fetch(`${base}/api/transfers`, { method: "POST", headers: { ...a.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ fromLocationId: warehouse.id, toLocationId: outlet.id, items: [{ itemId: item.id, quantity: 1 }] }) })
    const sent = await sentResponse.json()
    assert.equal(sentResponse.status, 201)
    assert.equal(sent.status, "SENT")
    await secondDevice.wait("change", beforeTransfer)
    const updated = await fetch(`${base}/api/alerts`, { headers: a.headers }).then(r => r.json())
    assert.ok(updated.some((alert: { referenceId: string; type: string }) => alert.referenceId === sent.id && alert.type === "TRANSFER_SENT"))
  } finally {
    for (const stop of stops) stop()
    try {
      for (const id of orgs) await deleteOrganizationData(db, id)
      if (users.length) await db.user.deleteMany({ where: { id: { in: users } } })
    } finally { await db.$disconnect() }
  }
})
