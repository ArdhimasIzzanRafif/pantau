import assert from "node:assert/strict"
import test from "node:test"
import { Prisma } from "@prisma/client"
import { historyDateRange, type SalesHistoryOrder } from "../src/lib/sales-history"
import { shiftTransactionRows } from "../src/lib/shift-history"

function receipt(overrides: Partial<SalesHistoryOrder> = {}): SalesHistoryOrder {
  return {
    id: "receipt-1", organizationId: "org", shiftId: "daily-shift", cashier: null,
    orderNumber: "SRC-1", status: "PAID", discountType: null, customerName: null,
    notes: "Kasir sumber: Kasir 3. Metode pembayaran sumber: EDC.",
    createdAt: new Date("2026-11-28T16:59:00Z"), paidAt: new Date("2026-11-28T17:01:00Z"),
    location: { id: "gresik", name: "Gresik" }, total: 41000, discountAmount: 0, taxAmount: 0,
    items: [{ id: "item", orderId: "receipt-1", menuItemId: "menu", name: "Burger", qty: 1,
      price: new Prisma.Decimal(41000), subtotal: new Prisma.Decimal(41000), discount: new Prisma.Decimal(0), notes: "Tanpa tomat",
      modifiers: [{ id: "extra", orderItemId: "item", optionId: "cheese", groupName: "Keju", optionName: "Extra Cheese (KEJU)", price: new Prisma.Decimal(6000) }] }],
    payments: [{ method: "CARD", note: "Metode sumber: EDC", reference: "ref" }],
    ...overrides,
  } as SalesHistoryOrder
}

test("daily shift export keeps receipt cashier, source prices, modifiers and payment time in WIB", () => {
  const row = shiftTransactionRows([receipt()], "Arman Suhada")[0]
  assert.equal(row["Nama Kasir"], "Kasir 3")
  assert.equal(row["Tanggal"], "29-11-2026")
  assert.equal(row["Jam"], "00:01:00")
  assert.equal(row["Catatan Tambahan"], "Tanpa tomat")
  assert.equal(row["Modifier"], "KEJU")
  assert.equal(row["Harga Per Produk"], 35000)
  assert.equal(row["Harga Modifier per Produk"], 6000)
  assert.equal(row["Subtotal"], 41000)
  assert.equal(row["Total"], 41000)
  assert.equal(row["Metode Pembayaran"], "EDC")
  assert.equal(row["No. Referensi"], "ref")
})

test("closing cashier is only a fallback and void receipts stay marked Batal", () => {
  const known = receipt({ cashier: { name: "Kasir asli", email: "cashier@example.test" } })
  const missing = receipt({ notes: null, status: "VOID" })
  const rows = shiftTransactionRows([known, missing], "Penutup shift")
  assert.equal(rows[0]["Nama Kasir"], "Kasir asli")
  assert.equal(rows[1]["Nama Kasir"], "Penutup shift")
  assert.equal(rows[1]["Status"], "Batal")
})

test("daily closing filters use the entire WIB day even when the server runs in UTC", () => {
  const range = historyDateRange(new URLSearchParams({ from: "2026-12-05", to: "2026-12-05" }))!
  assert.equal(range.gte!.toISOString(), "2026-12-04T17:00:00.000Z")
  assert.equal(range.lte!.toISOString(), "2026-12-05T16:59:59.999Z")
  const close = new Date("2026-12-05T23:59:00+07:00")
  assert(close >= range.gte! && close <= range.lte!)
  assert(new Date("2026-12-06T00:00:00+07:00") > range.lte!)
  assert.equal(historyDateRange(new URLSearchParams()), undefined)
  assert.throws(() => historyDateRange(new URLSearchParams({ from: "2026-02-30" })))
})
