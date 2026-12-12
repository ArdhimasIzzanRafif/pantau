export const MAX_CHART_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

export function getDashboardChartRange(rawDays: string | null, now = new Date()) {
  const requestedDays = Number(rawDays)
  const days = rawDays?.trim() && Number.isFinite(requestedDays)
    ? Math.max(1, Math.min(Math.trunc(requestedDays), MAX_CHART_DAYS))
    : MAX_CHART_DAYS
  const todayWib = new Date(now.getTime() + WIB_OFFSET_MS)
  const todayStart = Date.UTC(
    todayWib.getUTCFullYear(), todayWib.getUTCMonth(), todayWib.getUTCDate(),
  ) - WIB_OFFSET_MS

  return {
    from: new Date(todayStart - (days - 1) * DAY_MS + WIB_OFFSET_MS).toISOString().slice(0, 10),
    to: todayWib.toISOString().slice(0, 10),
    days,
    startDate: new Date(todayStart - (days - 1) * DAY_MS),
    endDate: new Date(todayStart + DAY_MS),
  }
}

export type ChartDateRange = { from: string; to: string }

/** Both selected calendar dates are included. Database bounds use midnight WIB. */
export function getCustomDashboardChartRange(from: string | null, to: string | null) {
  function parseDay(value: string | null) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new RangeError("Pilih tanggal mulai dan tanggal akhir yang valid.")
    }
    const date = new Date(`${value}T00:00:00.000Z`)
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw new RangeError("Pilih tanggal mulai dan tanggal akhir yang valid.")
    }
    return date.getTime()
  }
  const first = parseDay(from)
  const last = parseDay(to)
  const days = (last - first) / DAY_MS + 1
  if (days < 1) throw new RangeError("Tanggal akhir harus sama atau setelah tanggal mulai.")
  if (days > MAX_CHART_DAYS) throw new RangeError("Rentang tanggal maksimal 7 hari, termasuk tanggal mulai dan akhir.")
  return {
    from: from!, to: to!, days,
    startDate: new Date(first - WIB_OFFSET_MS),
    endDate: new Date(last + DAY_MS - WIB_OFFSET_MS),
  }
}
