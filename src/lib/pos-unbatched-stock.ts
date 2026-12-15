import { randomUUID } from "node:crypto"
import { Prisma } from "@prisma/client"
import { checkAndCreateLowStockAlert } from "@/lib/stock-alerts"

type Debit = { itemId: string; quantity: number; note: string }

/** POS already holds the outlet stock-flow lock and permits negative stock.
 * Unbatched ingredients can be posted together without changing FEFO handling
 * for any order that consumes a positive batch. No other stock flow uses this.
 */
export async function consumeUnbatchedPosStock(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; locationId: string; orderId: string; createdById?: string | null; debits: Debit[] },
): Promise<boolean> {
  if (!input.debits.length) return true
  if (input.debits.some(d => !Number.isFinite(d.quantity) || d.quantity <= 0) || new Set(input.debits.map(d => d.itemId)).size !== input.debits.length) {
    throw new Error("Invalid aggregated POS stock quantities")
  }
  const location = await tx.location.findFirst({
    where: { id: input.locationId, organizationId: input.organizationId, type: "OUTLET" }, select: { id: true },
  })
  if (!location) return false
  const itemIds = input.debits.map(d => d.itemId)
  const batch = await tx.stockBatch.findFirst({ where: {
    organizationId: input.organizationId, locationId: input.locationId,
    itemId: { in: itemIds }, quantity: { gt: 0 },
  }, select: { id: true } })
  if (batch) return false

  const at = new Date()
  const values = input.debits.map(d => Prisma.sql`(${randomUUID()}, ${input.organizationId}, ${d.itemId}, ${input.locationId}, ${-d.quantity}::numeric, ${at})`)
  const changed = await tx.$queryRaw<{ itemId: string }[]>(Prisma.sql`
    INSERT INTO "StockBalance" (id, "organizationId", "itemId", "locationId", quantity, "updatedAt")
    VALUES ${Prisma.join(values)}
    ON CONFLICT ("itemId", "locationId") DO UPDATE
      SET quantity = "StockBalance".quantity + EXCLUDED.quantity, "updatedAt" = EXCLUDED."updatedAt"
      WHERE "StockBalance"."organizationId" = EXCLUDED."organizationId"
    RETURNING "itemId"
  `)
  if (changed.length !== input.debits.length) throw new Error("POS stock organization mismatch")
  await tx.stockMovement.createMany({ data: input.debits.map(d => ({
    organizationId: input.organizationId, itemId: d.itemId, locationId: input.locationId,
    type: "POS_SALE", quantity: -d.quantity, note: d.note, referenceId: input.orderId,
    createdById: input.createdById ?? null, effectiveAt: at, createdAt: at,
  })) })

  // Outlets without a per-location minimum deliberately do not raise alerts.
  // Check all configured ingredients after the complete debit is posted.
  const settings = await tx.inventoryLocationSetting.findMany({ where: {
    organizationId: input.organizationId, locationId: input.locationId,
    itemId: { in: itemIds }, minStock: { not: null },
  }, select: { itemId: true } })
  for (const setting of settings) {
    await checkAndCreateLowStockAlert(tx, input.organizationId, setting.itemId, input.locationId)
  }
  return true
}
