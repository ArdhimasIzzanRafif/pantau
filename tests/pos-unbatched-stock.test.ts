import assert from "node:assert/strict"
import test from "node:test"
import type { Prisma } from "@prisma/client"
import { consumeUnbatchedPosStock } from "../src/lib/pos-unbatched-stock"

const input = { organizationId: "business", locationId: "outlet", orderId: "sale", createdById: "cashier", debits: [
  { itemId: "bun", quantity: 2, note: "Sale" }, { itemId: "butter", quantity: 6.125, note: "Sale with modifier" },
] }
test("unbatched POS posts all debits in one ledger insert and one parameterized balance statement", async () => {
  let rows: Record<string, unknown>[] = []
  let statements = 0
  const tx = {
    location: { findFirst: async () => ({ id: "outlet" }) },
    stockBatch: { findFirst: async () => null },
    $queryRaw: async (sql: Prisma.Sql) => {
      statements++
      assert(sql.sql.includes('ON CONFLICT ("itemId", "locationId") DO UPDATE'))
      assert(sql.values.includes(-2) && sql.values.includes(-6.125))
      assert(!sql.sql.includes("business"), "input must stay bound as parameters")
      return input.debits.map(d => ({ itemId: d.itemId }))
    },
    stockMovement: { createMany: async ({ data }: { data: Record<string, unknown>[] }) => { rows = data } },
    inventoryLocationSetting: { findMany: async () => [{ itemId: "bun" }] },
    // A configured ingredient above its minimum must be checked after the debit.
    stockBalance: { findUnique: async () => ({ quantity: 8, item: { locationSettings: [{ minStock: 5 }] }, location: { type: "OUTLET" } }) },
  } as unknown as Prisma.TransactionClient
  assert.equal(await consumeUnbatchedPosStock(tx, input), true)
  assert.equal(statements, 1)
  assert.deepEqual(rows.map(r => [r.itemId, r.quantity, r.referenceId, r.createdById]), [["bun", -2, "sale", "cashier"], ["butter", -6.125, "sale", "cashier"]])
  assert(rows.every(r => r.type === "POS_SALE" && r.effectiveAt instanceof Date))
})

test("positive batches and non-outlets leave stock untouched for the existing FEFO path", async () => {
  let batch: { id: string } | null = { id: "dated-batch" }
  let location: { id: string } | null = { id: "outlet" }
  const tx = {
    location: { findFirst: async () => location }, stockBatch: { findFirst: async () => batch },
    $queryRaw: async () => { throw Error("must not write") },
  } as unknown as Prisma.TransactionClient
  assert.equal(await consumeUnbatchedPosStock(tx, input), false)
  batch = null; location = null
  assert.equal(await consumeUnbatchedPosStock(tx, input), false)
  await assert.rejects(consumeUnbatchedPosStock(tx, { ...input, debits: [{ ...input.debits[0], quantity: -1 }] }), /Invalid/)
  await assert.rejects(consumeUnbatchedPosStock(tx, { ...input, debits: [input.debits[0], input.debits[0]] }), /Invalid/)
})
