import assert from "node:assert/strict"
import test from "node:test"
import { Prisma } from "@prisma/client"
import { salesHistoryWhere, salesDateTime, salesCashier, salesPaymentMethod, salesTransactionRows, salesProductRows, type SalesHistoryOrder } from "../src/lib/sales-history"

function order(overrides: Partial<SalesHistoryOrder> = {}): SalesHistoryOrder {
  return {
    id: "imported", organizationId: "business-a", orderNumber: "EXCEL-1", shiftId: null, cashier: null,
    notes: "Kasir sumber: Kasir 4. Metode pembayaran sumber: EDC. Impor transaksi historis; tipe pesanan dan shift tidak tersedia pada sumber.",
    paidAt: new Date("2026-11-28T17:00:00Z"), createdAt: new Date("2026-11-28T17:00:00Z"),
    location: { id: "gresik", name: "Gresik" }, customerName: null,
    total: 60000, discountAmount: 0, taxAmount: 0,
    items: [{ id: "line1", menuItemId: "burger", name: "Burger", qty: 2, price: 30000, subtotal: 60000, discount: 0, modifiers: [] }],
    payments: [{ method: "CARD", note: "Metode sumber: EDC", reference: "ref-1" }],
    ...overrides,
  } as SalesHistoryOrder
}

test("date filter covers whole WIB days and always scopes paid sales to organization", () => {
  const where = salesHistoryWhere("business-a", new URLSearchParams({ from: "2026-11-29", to: "2026-12-05", locationId: "gresik" }))
  assert.deepEqual(where, {
    organizationId: "business-a", status: "PAID", locationId: "gresik",
    paidAt: { gte: new Date("2026-11-28T17:00:00.000Z"), lte: new Date("2026-12-05T16:59:59.999Z") },
  })
  assert.equal("shiftId" in where, false)
  assert.deepEqual(salesHistoryWhere("business-b", new URLSearchParams()), { organizationId: "business-b", status: "PAID" })
})

test("invalid calendar dates and inverted ranges are rejected", () => {
  for (const from of ["2026-02-30", "2026-13-01", "2026-2-03", "x"]) {
    assert.throws(() => salesHistoryWhere("a", new URLSearchParams({ from })), /Tanggal tidak valid/)
  }
  assert.throws(() => salesHistoryWhere("a", new URLSearchParams({ from: "2026-12-06", to: "2026-12-05" })), /Tanggal awal/)
  assert.doesNotThrow(() => salesHistoryWhere("a", new URLSearchParams({ from: "2028-02-29" })))
})

test("transaction export includes both imported sales without shifts and normal shift sales", () => {
  const imported = order()
  const normal = order({ id: "normal", shiftId: "shift-1", orderNumber: "POS-2", cashier: { name: "Kasir outlet", email: "cashier@example.test" }, notes: null })
  const rows = salesTransactionRows([imported, normal])
  assert.equal(rows.length, 2)
  assert.equal(rows[0]["Nama Kasir"], "Kasir 4")
  assert.equal(rows[0]["Metode Pembayaran"], "EDC")
  assert.equal(rows[0]["Tanggal"], "29-11-2026")
  assert.equal(rows[0]["Jam"], "00:00:00")
  assert.equal(rows[0]["Jumlah Produk"], 2)
  assert.equal(rows[0]["Total Transaksi"], 60000)
  assert.equal(rows[1]["Nama Kasir"], "Kasir outlet")
  assert.equal(rows[1]["No. Struk"], "POS-2")
  assert.equal(imported.shiftId, null)
})

test("date display stays WIB across UTC day boundaries and source labels have safe fallbacks", () => {
  assert.deepEqual(salesDateTime(new Date("2026-12-05T16:59:59Z")), { date: "05-12-2026", time: "23:59:59" })
  assert.deepEqual(salesDateTime(new Date("2026-12-05T17:00:00Z")), { date: "06-12-2026", time: "00:00:00" })
  assert.equal(salesCashier({ cashier: null, notes: null }), "—")
  assert.equal(salesCashier({ cashier: null, notes: null }, "Kasir 3"), "Kasir")
  assert.equal(salesCashier({ cashier: { name: "Kasir outlet", email: "cashier@example.test" }, notes: null }, "Kasir 3"), "Kasir outlet")
  assert.equal(salesPaymentMethod({ method: "CASH", note: null }), "TUNAI")
})

test("product export counts all quantities and keeps distinct menu IDs separate", () => {
  const first = order()
  const second = order({ items: [
    { ...first.items[0], id: "line2", qty: 1, subtotal: new Prisma.Decimal(30000) },
    { ...first.items[0], id: "line3", menuItemId: "burger-other", qty: 4, subtotal: new Prisma.Decimal(120000) },
  ] })
  const rows = salesProductRows([first, second])
  assert.equal(rows.length, 2)
  assert.equal(rows.reduce((sum, row) => sum + row["Jumlah Terjual (Unit)"], 0), 7)
  assert.equal(rows.reduce((sum, row) => sum + row["Subtotal Produk"], 0), 210000)
  assert.deepEqual(salesTransactionRows([]), [])
  assert.deepEqual(salesProductRows([]), [])
})

test("export preserves notes and separates menu and modifier unit prices", () => {
  const sale = order()
  sale.items[0].notes = "Tanpa semua sayur"
  sale.items[0].price = new Prisma.Decimal(51000)
  sale.items[0].qty = 1
  sale.items[0].subtotal = new Prisma.Decimal(51000)
  sale.items[0].modifiers = [
    { id: "extra", orderItemId: "line1", optionId: "cheese", groupName: "Keju", optionName: "Extra Cheese (KEJU)", price: new Prisma.Decimal(6000) },
    { id: "no-veg", orderItemId: "line1", optionId: "no-veg", groupName: "Sayuran", optionName: "Tanpa semua sayur", price: new Prisma.Decimal(0) },
  ]
  const row = salesTransactionRows([sale])[0]
  assert.equal(row["Catatan Tambahan"], "Tanpa semua sayur")
  assert.equal(row["Modifier"], "KEJU")
  assert.equal(row["Harga Per Produk"], 45000)
  assert.equal(row["Harga Modifier per Produk"], 6000)
  assert.equal(row["Subtotal Produk"], 51000)
})
