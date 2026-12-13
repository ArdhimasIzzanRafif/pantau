import assert from "node:assert/strict"
import test from "node:test"
import { attachOpnameActors, opnameActorIds, opnameMembershipScope } from "../src/lib/opname-history"

test("owners keep unrestricted history; members also see opnames explicitly assigned to them", () => {
  assert.deepEqual(opnameMembershipScope("owner"), {})
  const joinedAt = new Date("2026-12-13T00:00:00Z")
  assert.deepEqual(opnameMembershipScope("supervisor", joinedAt), { OR: [
    { createdAt: { gte: joinedAt } }, { status: { in: ["DRAFT", "SUBMITTED"] } },
    { createdById: "supervisor" }, { reviewedById: "supervisor" },
  ] })
})

test("actor labels come from scoped organization members and preserve opname values", () => {
  const opnames = [
    { id: "one", createdById: "supervisor", reviewedById: "supervisor", physicalQty: "1.000", notes: null },
    { id: "two", createdById: null, reviewedById: "missing", physicalQty: "2.000", notes: null },
  ]
  assert.deepEqual(opnameActorIds(opnames), ["supervisor", "missing"])
  const result = attachOpnameActors(opnames, [{ role: "SUPERVISOR", user: { id: "supervisor", name: "Supervisor" } }])
  assert.deepEqual(result[0].createdBy, { id: "supervisor", name: "Supervisor", role: "SUPERVISOR" })
  assert.deepEqual(result[0].reviewedBy, result[0].createdBy)
  assert.equal(result[0].physicalQty, "1.000")
  assert.equal(result[1].createdBy, null)
  assert.equal(result[1].reviewedBy, null)
  assert.deepEqual(opnameActorIds([]), [])
})
