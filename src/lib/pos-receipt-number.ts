import type { Prisma } from "@prisma/client"
import { FOCUSED_INVENTORY_PERIOD } from "@/lib/focused-inventory-account"

const focusedReceiptOutlets: Readonly<Record<string, string>> = {
  [FOCUSED_INVENTORY_PERIOD.organizationId]: FOCUSED_INVENTORY_PERIOD.locationId,
  "cmy66g06n00018nxjs5o1y2qj": "cmy66g0vo00038nxjkvfnvo5b",
}
const GRESIK_RECEIPT_PREFIX = "9F93261205"
const GRESIK_LAST_IMPORTED_SEQUENCE = 13530
const GRESIK_SEQUENCE_WIDTH = 8

// Read-only preview. Only completed POS payments allocate a new number.
export async function previewFocusedReceiptNumber(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  organizationId: string,
) {
  if (!Object.hasOwn(focusedReceiptOutlets, organizationId)) return null
  const pattern = `^${GRESIK_RECEIPT_PREFIX}[0-9]{${GRESIK_SEQUENCE_WIDTH}}$`
  const [result] = await db.$queryRaw<{ lastReceipt: string | null }[]>`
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

// Payment callers hold the location lock through order creation/finalization.
export async function nextPosReceiptNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
  locationId: string,
  existingBatchOrderNumber?: string,
) {
  if (focusedReceiptOutlets[organizationId] === locationId) {
    const number = await previewFocusedReceiptNumber(tx, organizationId)
    if (number) return number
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
