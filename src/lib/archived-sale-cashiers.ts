import { prisma } from "@/lib/db"
import { sourceCashierName } from "@/lib/sales-history"

// Historical sale notes can be cleared without losing the cashier recorded
// in the source. Only resolve archived notes for orders in this organization.
export async function archivedSaleCashiers(
  organizationId: string,
  orders: { id: string; cashierId: string | null; notes: string | null }[],
) {
  const missing = new Set(orders.filter(order => !order.cashierId && !sourceCashierName(order.notes)).map(order => order.id))
  const names = new Map<string, string>()
  if (!missing.size) return names

  const audits = await prisma.auditLog.findMany({
    where: { organizationId, action: "CLEAR_IMPORTED_ORDER_NOTES", entity: "POSOrder" },
    select: { before: true },
    orderBy: { createdAt: "desc" },
  })
  for (const { before } of audits) {
    if (!before || typeof before !== "object" || Array.isArray(before) || !Array.isArray(before.orders)) continue
    for (const entry of before.orders) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
      if (typeof entry.id !== "string" || !missing.has(entry.id) || typeof entry.notes !== "string") continue
      const name = sourceCashierName(entry.notes)
      if (name) {
        names.set(entry.id, name)
        missing.delete(entry.id)
      }
    }
    if (!missing.size) break
  }
  return names
}
