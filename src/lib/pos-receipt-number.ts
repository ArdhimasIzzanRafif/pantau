import type { Prisma } from "@prisma/client"
import { FOCUSED_INVENTORY_PERIOD } from "@/lib/focused-inventory-account"

const GRESIK_ORGANIZATION_ID = "cmww7qxkm0001id3y48rsrijk"
const GRESIK_RECEIPT_PREFIX = "9F93261205"
const GRESIK_LAST_IMPORTED_SEQUENCE = 13530
const GRESIK_SEQUENCE_WIDTH = 8

// Payment callers hold the location lock through order creation/finalization.
// The next payment can therefore read the latest committed receipt safely.
export async function nextPosReceiptNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
  locationId: string,
  existingBatchOrderNumber?: string,
) {
  if (organizationId === GRESIK_ORGANIZATION_ID && locationId === FOCUSED_INVENTORY_PERIOD.locationId) {
    const pattern = `^${GRESIK_RECEIPT_PREFIX}[0-9]{${GRESIK_SEQUENCE_WIDTH}}$`
    const [result] = await tx.$queryRaw<{ lastReceipt: string | null }[]>`
      SELECT MAX("orderNumber") AS "lastReceipt"
      FROM "POSOrder"
      WHERE "organizationId" = ${organizationId}
        AND "orderNumber" ~ ${pattern}
    `
    const lastSequence = result?.lastReceipt
      ? Number(result.lastReceipt.slice(GRESIK_RECEIPT_PREFIX.length))
      : GRESIK_LAST_IMPORTED_SEQUENCE
    const nextSequence = Math.max(lastSequence, GRESIK_LAST_IMPORTED_SEQUENCE) + 1
    if (nextSequence >= 10 ** GRESIK_SEQUENCE_WIDTH) throw new Error("Nomor struk Gresik habis")
    return `${GRESIK_RECEIPT_PREFIX}${String(nextSequence).padStart(GRESIK_SEQUENCE_WIDTH, "0")}`
  }

  if (existingBatchOrderNumber !== undefined) return existingBatchOrderNumber

  const today = new Date()
  const date = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("")
  const { orderCounter } = await tx.organization.update({
    where: { id: organizationId },
    data: { orderCounter: { increment: 1 } },
    select: { orderCounter: true },
  })
  return `ORD-${date}-${String(orderCounter).padStart(4, "0")}`
}
