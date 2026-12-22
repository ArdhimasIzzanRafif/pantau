import { prisma } from "@/lib/db"
import type { SessionUser } from "@/lib/api-helpers"

export type SaleSource = { number: string; cashier: string; via: string; estimated: boolean }
export type AlertSource = {
  name: string; unit: string; location: string; at: string; limit: number | null; match: string
  before?: number; after?: number; event?: string; source?: string
  recorded: string | null; settingAt: string | null
}
export type PurchaseSource = {
  code: string; name: string; unit: string; qty: number; ordered: string; received: string
  sent: string; delivered: string; reply: string; actualSent: string; actualDelivered: string; actualReply: string
}
export type HistorySources = {
  version: 1; from: string; to: string; revenue: number; cost: number
  sales: Record<string, SaleSource>; shifts: string[]
  stock: { name: string; unit: string; source: string; outlet: number; gudang: number; outletEnd: number; gudangEnd: number }[]
  alerts: Record<string, AlertSource>; purchases: Record<string, PurchaseSource>
  transfers: number; rejectedArchive: { count: number; items: number; movements: number }
  postPeriodLogs: number
}

export async function historySources(user: SessionUser) {
  if (user.role !== "OWNER") return null
  // Verify live membership as well as session scope. A replacement owner does not inherit the data.
  const [row] = await prisma.$queryRaw<{ payload: HistorySources }[]>`
    SELECT h.payload FROM "HistoryReconstruction" h
    INNER JOIN "OrganizationUser" m ON m.id = h."membershipId"
    WHERE m."organizationId" = ${user.organizationId}
      AND m."userId" = ${user.id} AND m.role = 'OWNER'
    LIMIT 1`
  return row?.payload.version === 1 ? row.payload : null
}

type Row = Record<string, string | number>

export async function attachReceiptSources(
  user: SessionUser, orders: {id: string; orderNumber: string}[], rows: Row[], headers: string[],
) {
  if (!orders.length) return
  const evidence = await historySources(user)
  if (!evidence) return
  const matches = new Map<string, SaleSource>()
  for (const order of orders) {
    const source = evidence.sales[order.id]
    if (source?.number === order.orderNumber) matches.set(order.orderNumber, source)
  }
  if (!matches.size) return
  headers.push("Kasir sumber (Excel)", "Jalur input", "Pengelompokan shift", "HPP estimasi")
  for (const row of rows) {
    const source = matches.get(String(row["No. Struk"]))
    if (!source) continue
    row["Kasir sumber (Excel)"] = source.cashier
    row["Jalur input"] = source.via
    row["Pengelompokan shift"] = "Rekonstruksi"
    row["HPP estimasi"] = source.estimated ? "Ya" : ""
  }
}
