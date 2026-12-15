import assert from "node:assert/strict"
import test from "node:test"
import type { Prisma } from "@prisma/client"
import { parseModifierQuantity } from "../src/lib/modifier-quantity"
import { assertPricedStockAvailable, deductOrderStock, type PricedOrderItem } from "../src/lib/pos-orders"

function transaction(reduction = -180) {
  const movements: { itemId: string; quantity: number }[] = []
  const ingredient = (cost: number) => ({ isTrackable: true, costPrice: cost })
  const tx = {
    location: { findFirst: async () => null },
    pOSOrderItem: { findMany: async () => [{ menuItemId: "latte", qty: 2, modifiers: [{ optionId: "oat" }] }] },
    inventoryItem: { findMany: async () => [{ id: "latte", isTrackable: false, costPrice: null }] },
    recipeItem: { findMany: async () => [{ parentItemId: "latte", childItemId: "milk", quantity: 180, childItem: ingredient(18.416667) }] },
    modifierRecipeItem: { findMany: async () => [
      { optionId: "oat", itemId: "milk", quantity: reduction, item: ingredient(18.416667) },
      { optionId: "oat", itemId: "oat-milk", quantity: 180, item: ingredient(40) },
    ] },
    stockBalance: {
      findMany: async () => [{ itemId: "milk", quantity: -10 }, { itemId: "oat-milk", quantity: 1000 }],
      findUnique: async ({ where }: { where: { itemId_locationId: { itemId: string } } }) => {
        assert.equal(where.itemId_locationId.itemId, "oat-milk", "replaced milk must not be consumed")
        return { quantity: 1000, item: { name: "Oat Milk", locationSettings: [] }, location: { type: "OUTLET" } }
      },
      upsert: async () => ({}),
    },
    stockBatch: { findMany: async () => [] },
    stockMovement: { create: async ({ data }: { data: { itemId: string; quantity: number } }) => { movements.push(data); return data } },
  } as unknown as Prisma.TransactionClient
  return { tx, movements }
}

test("modifier quantities accept recipe reductions with the same precision as additions", () => {
  assert.equal(parseModifierQuantity("-180"), -180)
  assert.equal(parseModifierQuantity("-0,05"), -0.05)
  assert.equal(parseModifierQuantity("0,001"), 0.001)
  for (const value of [0, "", null, "x", Infinity, -0.0001, -1e12]) assert.throws(() => parseModifierQuantity(value))
})

test("oat substitution consumes oat only and costs two portions without posting zero milk", async () => {
  const { tx, movements } = transaction()
  const result = await deductOrderStock(tx, { organizationId: "business", locationId: "gresik", orderId: "order", orderNumber: "receipt" })
  assert.deepEqual(movements.map(m => ({ itemId: m.itemId, quantity: m.quantity })), [{ itemId: "oat-milk", quantity: -360 }])
  assert.equal(result.amount, 14400)
  assert.equal(result.complete, true)
})

test("over-removing an ingredient rejects the order before any stock movement", async () => {
  const { tx, movements } = transaction(-181)
  await assert.rejects(deductOrderStock(tx, { organizationId: "business", locationId: "gresik", orderId: "order", orderNumber: "receipt" }), /melebihi takaran resep/)
  assert.equal(movements.length, 0)
})

test("stock availability ignores replaced milk even if its old balance is negative", async () => {
  const { tx } = transaction()
  await assert.doesNotReject(assertPricedStockAvailable(tx, {
    organizationId: "business", locationId: "gresik",
    items: [{ menuItemId: "latte", qty: 2, modifiers: [{ optionId: "oat" }] } as PricedOrderItem],
  }))
})
