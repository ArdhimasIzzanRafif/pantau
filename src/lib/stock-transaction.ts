import { Prisma } from "@prisma/client"

// Penerimaan dan perubahan stok dicatat secara atomik.
export const STOCK_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 }

// Pembayaran beberapa menu mencatat seluruh komponen resep dalam satu
// transaksi. Beri waktu tambahan untuk latensi database hosting pada POS.
export const POS_TRANSACTION_OPTIONS = { ...STOCK_TRANSACTION_OPTIONS, timeout: 120_000 }

// Opname can post a correction for every counted material and stock batch.
export const OPNAME_TRANSACTION_OPTIONS = { ...STOCK_TRANSACTION_OPTIONS, timeout: 120_000 }

export function isStockTransactionTimeout(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2028"
}
