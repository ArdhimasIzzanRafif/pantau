import { salesCashier, salesTransactionRows, type SalesHistoryOrder } from "./sales-history"

export const shiftTransactionHeaders = [
  "No. Struk", "Tanggal", "Jam", "Nama Outlet", "Nama Kasir",
  "Produk", "Catatan Tambahan", "Modifier", "Opsi Tambahan", "Jumlah Produk", "Jumlah Dibatalkan",
  "Harga Per Produk", "Harga Modifier per Produk", "Subtotal", "Tipe Harga", "Diskon Produk",
  "Tipe Diskon Produk", "Diskon Transaksi", "Tipe Diskon Transaksi", "Redeem Poin", "Pajak",
  "Total", "Status", "Kode Pembayaran", "Metode Pembayaran", "No. Referensi",
]

// Shift ownership identifies the person closing the recap. Each receipt keeps
// its own cashier, payment label, modifiers and original payment time in WIB.
export function shiftTransactionRows(orders: SalesHistoryOrder[], closingCashier: string, archivedCashiers?: ReadonlyMap<string, string>) {
  return orders.flatMap(order => salesTransactionRows([order], archivedCashiers).map(row => ({
    ...row,
    "Nama Kasir": salesCashier(order, archivedCashiers?.get(order.id)) === "—" ? closingCashier : salesCashier(order, archivedCashiers?.get(order.id)),
    "Jumlah Dibatalkan": 0,
    "Subtotal": row["Subtotal Produk"],
    "Tipe Harga": "Normal",
    "Tipe Diskon Produk": "",
    "Tipe Diskon Transaksi": order.discountType ?? "",
    "Redeem Poin": 0,
    "Pajak": row["Pajak Transaksi"],
    "Total": row["Total Transaksi"],
    "Status": ({ PAID: "Lunas", VOID: "Batal", OPEN: "Terbuka" } as Record<string, string>)[order.status] ?? order.status,
    "Kode Pembayaran": "",
  })))
}
