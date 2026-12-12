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
    days,
    startDate: new Date(todayStart - (days - 1) * DAY_MS),
    endDate: new Date(todayStart + DAY_MS),
  }
}
