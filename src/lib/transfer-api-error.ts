import { err } from "@/lib/api-helpers"
import { isStockTransactionTimeout } from "@/lib/stock-transaction"

export function transferApiError(error: unknown) {
  console.error("Transfer operation failed:", error)
  if (isStockTransactionTimeout(error)) return err("Proses transfer terlalu lama dan dibatalkan. Silakan coba lagi.", 503)
  return err("Transfer belum dapat diproses. Muat ulang daftar sebelum mencoba lagi.", 500)
}
