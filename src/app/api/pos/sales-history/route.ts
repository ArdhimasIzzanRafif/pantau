import { archivedSaleCashiers } from "@/lib/archived-sale-cashiers"
import { attachReceiptSources } from "@/lib/history-sources"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requireAuth, isResponse, ok, err } from "@/lib/api-helpers"
import { getHistoryScope } from "@/lib/history-scope"
import { createStyledExcelReport } from "@/lib/excel-report"
import { salesHistoryWhere, salesHistoryInclude, salesCashier, salesPaymentMethod, salesTransactionRows, salesProductRows } from "@/lib/sales-history"

export async function GET(req: NextRequest) {
  const user = await requireAuth()
  if (isResponse(user)) return user
  if (user.role !== "OWNER") return err("Riwayat penjualan hanya dapat dilihat Owner", 403)
  if (!(await getHistoryScope(user, true)).allowed) return err("Tidak memiliki akses ke Riwayat", 403)

  const params = req.nextUrl.searchParams
  let where
  try {
    where = salesHistoryWhere(user.organizationId, params)
  } catch (error) {
    return err(error instanceof Error ? error.message : "Filter tidak valid")
  }
  const locationId = params.get("locationId")
  if (locationId && !await prisma.location.findFirst({ where: { id: locationId, organizationId: user.organizationId }, select: { id: true } })) {
    return err("Outlet tidak ditemukan", 404)
  }

  const orderBy = [{ paidAt: "desc" as const }, { id: "desc" as const }]
  if (params.get("format") === "xlsx") {
    const type = params.get("type") ?? "transaction"
    if (type !== "transaction" && type !== "product") return err("Jenis ekspor tidak valid")
    const orders = await prisma.pOSOrder.findMany({ where, include: salesHistoryInclude, orderBy })
    const transaction = type === "transaction"
    const rows = transaction ? salesTransactionRows(orders, await archivedSaleCashiers(user.organizationId, orders)) : salesProductRows(orders)
    const headers = transaction ? [
      "No. Struk", "Tanggal", "Jam", "Nama Outlet", "Nama Kasir", "Produk", "Catatan Tambahan", "Modifier", "Opsi Tambahan",
      "Jumlah Produk", "Harga Per Produk", "Harga Modifier per Produk", "Diskon Produk", "Subtotal Produk", "Diskon Transaksi", "Pajak Transaksi",
      "Total Transaksi", "Status", "Metode Pembayaran", "No. Referensi",
    ] : ["Nama Produk", "Jumlah Terjual (Unit)", "Subtotal Produk"]
    if (transaction) await attachReceiptSources(user, orders, rows, headers)
    const buffer = await createStyledExcelReport({
      title: transaction ? "Riwayat Penjualan (total transaksi diulang pada setiap produk)" : "Penjualan per Produk (sebelum diskon transaksi dan pajak)",
      sheetName: transaction ? "Riwayat Penjualan" : "Penjualan per Produk",
      rows, headers, widths: headers.map(() => 20),
      currencyHeaders: ["Harga Per Produk", "Harga Modifier per Produk", "Diskon Produk", "Subtotal Produk", "Diskon Transaksi", "Pajak Transaksi", "Total Transaksi"],
      integerHeaders: ["Jumlah Produk", "Jumlah Terjual (Unit)"],
      reportLayout: true, freezeColumns: 1,
    })
    const range = `${params.get("from") || "awal"}_sd_${params.get("to") || "akhir"}`
    return new NextResponse(buffer, { headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="riwayat_penjualan_${type}_${range}.xlsx"`,
      "Cache-Control": "private, no-store",
    } })
  }

  const requestedPage = Number(params.get("page") ?? 1)
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) return err("Halaman tidak valid")
  const take = 30
  const aggregate = await prisma.pOSOrder.aggregate({ where, _count: true, _sum: { total: true } })
  const total = aggregate._count
  const pages = Math.max(1, Math.ceil(total / take))
  const page = Math.min(requestedPage, pages)
  const orders = await prisma.pOSOrder.findMany({ where, include: salesHistoryInclude, orderBy, skip: (page - 1) * take, take })
  const archivedCashiers = await archivedSaleCashiers(user.organizationId, orders)
  return ok({
    items: orders.map(order => ({
      id: order.id, orderNumber: order.orderNumber, platformOrderNumber: order.platformOrderNumber,
      paidAt: order.paidAt, createdAt: order.createdAt,
      location: order.location, cashierName: salesCashier(order, archivedCashiers.get(order.id)), shiftId: order.shiftId,
      subtotal: order.subtotal, discountAmount: order.discountAmount, taxAmount: order.taxAmount, total: order.total,
      items: order.items.map(item => ({ id: item.id, name: item.name, qty: item.qty, price: item.price, subtotal: item.subtotal, notes: item.notes,
        modifiers: item.modifiers.map(m => `${m.groupName}: ${m.optionName}`) })),
      paymentMethods: order.payments.map(salesPaymentMethod),
    })),
    total, totalSales: aggregate._sum.total ?? 0, page, pages,
  })
}
