import { prisma } from "@/lib/db"
import { sourceCashierName } from "@/lib/sales-history"
import { archivedSaleCashiers } from "@/lib/archived-sale-cashiers"

/**
 * Melekatkan pelaku pada baris riwayat. StockMovement dan StockAdjustment
 * hanya menyimpan createdById tanpa relasi ke User, jadi pelakunya dicari
 * sekali untuk seluruh halaman — beserta perannya di organisasi ini.
 */
export async function attachActors<T extends { createdById: string | null }>(
  organizationId: string,
  rows: T[],
) {
  const actorIds = [...new Set(rows.map((row) => row.createdById).filter((id): id is string => !!id))]
  const actors = actorIds.length > 0
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: {
          id: true,
          name: true,
          email: true,
          organizations: { where: { organizationId }, select: { role: true } },
        },
      })
    : []
  const actorById = new Map(actors.map((actor) => [actor.id, {
    name: actor.name,
    email: actor.email,
    role: actor.organizations[0]?.role ?? null,
  }]))
  return rows.map((row) => ({
    ...row,
    createdBy: row.createdById ? actorById.get(row.createdById) ?? null : null,
  }))
}

export async function attachStockMovementActors<T extends {
  type: string
  locationId: string
  referenceId: string | null
  createdById: string | null
}>(organizationId: string, rows: T[]) {
  const opnameIds = new Set<string>()
  const orderIds = new Set<string>()
  for (const row of rows) {
    if (row.createdById || !row.referenceId) continue
    if (row.type === "OPNAME_CORRECTION") opnameIds.add(row.referenceId)
    if (row.type === "POS_SALE") orderIds.add(row.referenceId)
  }

  const [opnames, orders] = await Promise.all([
    opnameIds.size ? prisma.stockOpname.findMany({
      where: { organizationId, id: { in: [...opnameIds] } },
      select: { id: true, locationId: true, reviewedById: true, createdById: true },
    }) : [],
    orderIds.size ? prisma.pOSOrder.findMany({
      where: { organizationId, id: { in: [...orderIds] } },
      select: { id: true, locationId: true, cashierId: true, notes: true },
    }) : [],
  ])
  const archivedCashiers = await archivedSaleCashiers(organizationId, orders)
  const opnameById = new Map(opnames.map(opname => [opname.id, opname]))
  const orderById = new Map(orders.map(order => [order.id, order]))
  const resolvedRows = rows.map(row => {
    let actorId = row.createdById
    let importedCashier: string | null = null
    if (!actorId && row.referenceId) {
      if (row.type === "OPNAME_CORRECTION") {
        const opname = opnameById.get(row.referenceId)
        if (opname?.locationId === row.locationId) actorId = opname.reviewedById ?? opname.createdById
      } else if (row.type === "POS_SALE") {
        const order = orderById.get(row.referenceId)
        if (order?.locationId === row.locationId) {
          actorId = order.cashierId
          importedCashier = sourceCashierName(order.notes) ?? archivedCashiers.get(order.id) ?? null
        }
      }
    }
    return { createdById: actorId, importedCashier }
  })
  const resolvedActors = await attachActors(organizationId, resolvedRows)
  return rows.map((row, index) => {
    const { createdBy, importedCashier } = resolvedActors[index]
    return {
      ...row,
      createdBy: createdBy ?? (importedCashier ? { name: "Kasir", email: "", role: "KASIR" } : null),
    }
  })
}
