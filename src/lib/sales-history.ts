import type { Prisma } from "@prisma/client"

export const salesHistoryInclude = {
  cashier: { select: { name: true, email: true } },
  location: { select: { id: true, name: true } },
  items: { include: { modifiers: true } },
  payments: true,
} satisfies Prisma.POSOrderInclude

export type SalesHistoryOrder = Prisma.POSOrderGetPayload<{ include: typeof salesHistoryInclude }>

function dayBoundary(value: string, end: boolean) {
  const date = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00.000"}+07:00`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) ||
      new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 10) !== value) {
    throw new Error("Tanggal tidak valid")
  }
  return date
}

export function historyDateRange(params: URLSearchParams) {
  const from = params.get("from") || ""
  const to = params.get("to") || ""
  const gte = from ? dayBoundary(from, false) : undefined
  const lte = to ? dayBoundary(to, true) : undefined
  if (gte && lte && gte > lte) throw new Error("Tanggal awal melebihi tanggal akhir")
  return gte || lte ? { ...(gte && { gte }), ...(lte && { lte }) } : undefined
}

// Sales belong to their payment date, regardless of whether a shift was imported.
export function salesHistoryWhere(organizationId: string, params: URLSearchParams): Prisma.POSOrderWhereInput {
  const range = historyDateRange(params)
  return {
    organizationId,
    status: "PAID",
    ...(params.get("locationId") ? { locationId: params.get("locationId")! } : {}),
    ...(range ? { paidAt: range } : {}),
  }
}

export function sourceCashierName(notes: string | null) {
  return notes?.match(/Kasir sumber:\s*([^\n]+?)\.(?:\s|$)/)?.[1]?.trim() || null
}

export function salesCashier(order: Pick<SalesHistoryOrder, "cashier" | "notes">, archivedCashier?: string) {
  return order.cashier?.name || order.cashier?.email || sourceCashierName(order.notes) || (archivedCashier ? "Kasir" : "—")
}

export function salesPaymentMethod(payment: Pick<SalesHistoryOrder["payments"][number], "method" | "note">) {
  const labels: Record<string, string> = { CASH: "TUNAI", CARD: "KARTU", OTHER: "LAINNYA" }
  return payment.note?.match(/^Metode sumber:\s*(.+)$/)?.[1]?.trim() || labels[payment.method] || payment.method
}

export function salesDateTime(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date)
  const get = (type: string) => parts.find(p => p.type === type)?.value
  return { date: `${get("day")}-${get("month")}-${get("year")}`, time: `${get("hour")}:${get("minute")}:${get("second")}` }
}

export function salesTransactionRows(orders: SalesHistoryOrder[], archivedCashiers?: ReadonlyMap<string, string>) {
  return orders.flatMap(order => {
    const { date, time } = salesDateTime(order.paidAt ?? order.createdAt)
    return order.items.map(item => ({
      "No. Struk": order.orderNumber,
      "Tanggal": date,
      "Jam": time,
      "Nama Outlet": order.location.name,
      "Nama Kasir": salesCashier(order, archivedCashiers?.get(order.id)),
      "Produk": item.name,
      "Catatan Tambahan": item.notes ?? "",
      "Modifier": item.modifiers.filter(m => Number(m.price) !== 0).map(m => m.optionName.match(/\(([A-Z0-9-]+)\)$/)?.[1] ?? m.optionName).join(", "),
      "Opsi Tambahan": item.modifiers.map(m => `${m.groupName}: ${m.optionName}`).join(", "),
      "Jumlah Produk": item.qty,
      "Harga Per Produk": Math.round((Number(item.price) - item.modifiers.reduce((sum,m) => sum + Number(m.price),0)) * 100) / 100,
      "Harga Modifier per Produk": Math.round(item.modifiers.reduce((sum,m) => sum + Number(m.price),0) * 100) / 100,
      "Diskon Produk": Number(item.discount),
      "Subtotal Produk": Number(item.subtotal),
      "Diskon Transaksi": Number(order.discountAmount),
      "Pajak Transaksi": Number(order.taxAmount),
      "Total Transaksi": Number(order.total),
      "Status": "Lunas",
      "Metode Pembayaran": order.payments.map(salesPaymentMethod).join(", "),
      "No. Referensi": order.payments.map(p => p.reference).filter(Boolean).join(", "),
    }))
  })
}

export function salesProductRows(orders: SalesHistoryOrder[]) {
  const products = new Map<string, { name: string; qty: number; subtotal: number }>()
  for (const order of orders) {
    for (const item of order.items) {
      const key = item.menuItemId ? `id:${item.menuItemId}` : `name:${item.name}`
      const row = products.get(key) ?? { name: item.name, qty: 0, subtotal: 0 }
      row.qty += item.qty
      row.subtotal += Number(item.subtotal)
      products.set(key, row)
    }
  }
  // Item subtotals already include item discounts; order discounts and tax stay
  // in the transaction export rather than inventing a per-product allocation.
  return [...products.values()].sort((a, b) => b.subtotal - a.subtotal).map(row => ({
    "Nama Produk": row.name,
    "Jumlah Terjual (Unit)": row.qty,
    "Subtotal Produk": Math.round(row.subtotal * 100) / 100,
  }))
}
