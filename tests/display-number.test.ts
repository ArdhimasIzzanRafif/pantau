import assert from "node:assert/strict"
import test from "node:test"
import ExcelJS from "exceljs"
import { formatNumber, formatRupiah } from "../src/lib/utils"
import { createStyledExcelReport } from "../src/lib/excel-report"
import { costPerBaseUnit, formatInventoryQuantity, parseInventoryQuantity } from "../src/lib/inventory-quantity"

test("angka tampilan maksimal dua desimal tanpa nol tambahan", () => {
  for (const [value, expected] of [
    [1234.56789, "1.234,57"], [100, "100"], [100.1, "100,1"],
    [0.117, "0,12"], [999.995, "1.000"], [-12.345, "-12,35"],
    [-0.0001, "0"], ["1234.56789", "1.234,57"],
  ] as const) assert.equal(formatNumber(value), expected)
})

test("formatting tidak mengubah angka untuk resep dan HPP", () => {
  const data = { quantity: 0.117, cost: costPerBaseUnit(22100, 1200) }
  const original = { ...data }
  assert.equal(formatNumber(data.quantity), "0,12")
  assert.equal(formatNumber(data.cost), "18,42")
  assert.deepEqual(data, original)
  assert.equal(data.cost, 18.416667)
  assert.equal(formatInventoryQuantity(data.quantity), "0,117")
  assert.equal(parseInventoryQuantity("0,117", "Jumlah"), 0.117)
})

test("rupiah tetap dibulatkan hanya pada tampilan", () => {
  assert.equal(formatRupiah(1234.56789).replace(/\s/g, " "), "Rp 1.235")
  assert.equal(formatNumber(null), "0")
  assert.equal(formatNumber(undefined), "0")
  assert.equal(formatNumber(Number.NaN), "0")
})

test("ekspor menyimpan angka presisi penuh dengan format tampilan dua desimal", async () => {
  const buffer = await createStyledExcelReport({
    title: "Stok", sheetName: "Stok", headers: ["Jumlah", "Bulat", "Harga"], widths: [15, 15, 15],
    rows: [{ Jumlah: 1234.56789, Bulat: 100, Harga: 18.416667 }], currencyHeaders: ["Harga"],
  })
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0])
  const sheet = workbook.getWorksheet("Stok")!
  assert.equal(sheet.getCell("A2").value, 1234.56789)
  assert.equal(sheet.getCell("A2").numFmt, "#,##0.00")
  assert.equal(sheet.getCell("B2").value, 100)
  assert.equal(sheet.getCell("B2").numFmt, "#,##0")
  assert.equal(sheet.getCell("C2").value, 18.416667)
  assert.equal(sheet.getCell("C2").numFmt, '"Rp" #,##0')
})
