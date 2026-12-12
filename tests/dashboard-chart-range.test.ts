import assert from "node:assert/strict"
import test from "node:test"
import { getDashboardChartRange, getCustomDashboardChartRange } from "../src/lib/dashboard-chart-range"

const now = new Date("2026-12-11T18:30:00.000Z") // 12 Desember, 01.30 WIB

test("grafik maksimal tujuh hari termasuk hari ini meski meminta 14 atau 30", () => {
  for (const value of [null, "7", "14", "30", "90", "999999999"]) {
    const range = getDashboardChartRange(value, now)
    assert.equal(range.days, 7)
    assert.equal(range.startDate.toISOString(), "2026-12-05T17:00:00.000Z")
    assert.equal(range.endDate.toISOString(), "2026-12-12T17:00:00.000Z")
  }
})

test("durasi satu sampai tujuh hari tetap didukung dan dimulai tengah malam WIB", () => {
  for (let days = 1; days <= 7; days++) {
    const range = getDashboardChartRange(String(days), now)
    assert.equal(range.days, days)
    assert.equal(range.endDate.getTime() - range.startDate.getTime(), days * 86400000)
    assert.equal(range.startDate.getUTCHours(), 17)
  }
  assert.equal(getDashboardChartRange("1", now).startDate.toISOString(), "2026-12-11T17:00:00.000Z")
})

test("input tidak valid tidak menghasilkan tanggal rusak atau rentang di atas tujuh hari", () => {
  for (const value of ["", " ", "abc", "NaN", "Infinity", "-Infinity"]) {
    assert.equal(getDashboardChartRange(value, now).days, 7)
  }
  for (const value of ["0", "-1", "0.5"]) {
    assert.equal(getDashboardChartRange(value, now).days, 1)
  }
  assert.equal(getDashboardChartRange("3.9", now).days, 3)
})

test("pergantian hari dan tahun mengikuti WIB", () => {
  const before = getDashboardChartRange("1", new Date("2026-12-31T16:59:59.999Z"))
  const after = getDashboardChartRange("1", new Date("2026-12-31T17:00:00.000Z"))
  assert.equal(before.startDate.toISOString(), "2026-12-30T17:00:00.000Z")
  assert.equal(before.endDate.toISOString(), "2026-12-31T17:00:00.000Z")
  assert.equal(after.startDate.toISOString(), "2026-12-31T17:00:00.000Z")
  assert.equal(after.endDate.toISOString(), "2027-01-01T17:00:00.000Z")
})

test("bebas memilih minggu lampau, termasuk kedua tanggal dan batas tengah malam WIB", () => {
  const range = getCustomDashboardChartRange("2026-11-29", "2026-12-05")
  assert.equal(range.days, 7)
  assert.equal(range.startDate.toISOString(), "2026-11-28T17:00:00.000Z")
  assert.equal(range.endDate.toISOString(), "2026-12-05T17:00:00.000Z")
  assert.equal(range.from, "2026-11-29")
  assert.equal(range.to, "2026-12-05")
})

test("tanggal pilihan mendukung satu sampai tujuh hari di bulan dan tahun lain", () => {
  for (let day = 1; day <= 7; day++) {
    assert.equal(getCustomDashboardChartRange("2024-02-22", `2024-02-${21 + day}`).days, day)
  }
  assert.equal(getCustomDashboardChartRange("2024-02-27", "2024-03-04").days, 7)
  assert.equal(getCustomDashboardChartRange("2026-11-29", "2026-11-29").days, 1)
  assert.equal(getCustomDashboardChartRange("2026-12-30", "2027-01-02").days, 4)
})

test("tanggal tidak lengkap, rusak, terbalik atau melebihi tujuh hari ditolak", () => {
  for (const [from, to] of [
    [null, "2026-12-05"], ["2026-11-29", null], ["", ""],
    ["2026-02-30", "2026-03-01"], ["2026-2-01", "2026-02-02"],
    ["2026-12-05", "2026-11-29"], ["2026-11-29", "2026-12-06"],
  ]) assert.throws(() => getCustomDashboardChartRange(from, to), RangeError)
})
