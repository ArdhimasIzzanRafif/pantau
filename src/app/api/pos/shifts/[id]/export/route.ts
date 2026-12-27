import { archivedSaleCashiers } from "@/lib/archived-sale-cashiers"
import { attachReceiptSources } from "@/lib/history-sources"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requireAuth, isResponse, err } from "@/lib/api-helpers"
import { createStyledExcelReport } from "@/lib/excel-report"
import { getHistoryScope } from "@/lib/history-scope"
import { canReviewShiftCash } from "@/lib/shift-cash-visibility"
import { salesHistoryInclude } from "@/lib/sales-history"
import { shiftTransactionHeaders, shiftTransactionRows } from "@/lib/shift-history"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireAuth()
  if (isResponse(user)) return user

  const { id } = await params
  const historyScope = await getHistoryScope(user, req.nextUrl.searchParams.get("history") === "1")
  if (!historyScope.allowed) return err("Tidak memiliki akses ke Riwayat", 403)
  if (req.nextUrl.searchParams.get("history") === "1" && user.role !== "OWNER") {
    return err("Riwayat shift hanya dapat dilihat Owner", 403)
  }

  const shift = await prisma.pOSShift.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      ...(historyScope.actorId && { cashierId: historyScope.actorId }),
    },
    include: {
      cashier:  { select: { name: true, email: true } },
      location: { select: { name: true } },
      orders: {
        include: salesHistoryInclude,
        orderBy: { createdAt: "asc" },
      },
    },
  })
  if (!shift) return err("Shift tidak ditemukan", 404)

  const archivedCashiers = await archivedSaleCashiers(user.organizationId, shift.orders)
  const rows = shiftTransactionRows(shift.orders, shift.cashier.name ?? shift.cashier.email, archivedCashiers)
  const headers = [...shiftTransactionHeaders]
  await attachReceiptSources(user, shift.orders, rows, headers)
  const buf = await createStyledExcelReport({
    title: `Riwayat Penjualan ${shift.shiftNumber}`,
    sheetName: "Riwayat Penjualan",
    rows,
    headers,
    widths: headers.map(() => 20),
    currencyHeaders: ["Harga Per Produk", "Harga Modifier per Produk", "Subtotal", "Diskon Produk", "Diskon Transaksi", "Redeem Poin", "Pajak", "Total"],
    integerHeaders: ["Jumlah Produk", "Jumlah Dibatalkan"],
    ...(shift.status === "CLOSED" && canReviewShiftCash(user.role) && {
      cashSummary: {
        opening: Number(shift.openingBalance),
        expected: shift.expectedCash == null ? null : Number(shift.expectedCash),
        counted: shift.closingBalance == null ? null : Number(shift.closingBalance),
      },
    }),
  })
  const filename = `riwayat_penjualan_${shift.shiftNumber.replace(/[^a-zA-Z0-9-]/g, "_")}.xlsx`

  return new NextResponse(buf, {
    headers: {
      "Content-Type":        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  })
}
