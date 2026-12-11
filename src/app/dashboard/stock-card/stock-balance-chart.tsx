"use client"

import { useMemo } from "react"
import { Activity, PackageSearch } from "lucide-react"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"

type ChartMovement = {
  id: string
  effectiveAt: string
  runningBalance: number
  affectsBalance: boolean
  type: string
  location: { name: string }
}

type Props = {
  item: { name: string; unit: string } | null
  movements: readonly ChartMovement[]
  movementLabels: Record<string, string>
  page: number
  pages: number
  truncated: boolean
  loading: boolean
}

const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 })
const date = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" })
const calendarDay = new Intl.DateTimeFormat("id-ID", { year: "numeric", month: "numeric", day: "numeric", timeZone: "Asia/Jakarta" })
const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })
const fullDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" })

export function StockBalanceChart({ item, movements, movementLabels, page, pages, truncated, loading }: Props) {
  // The API returns newest first, including the authoritative balance after
  // each transaction. Reverse a copy for display; never recalculate balances
  // or substitute the period summary for the current page's endpoints.
  const points = useMemo(() => [...movements].reverse().map(movement => ({
    ...movement,
    timestamp: new Date(movement.effectiveAt).getTime(),
  })), [movements])
  const sameDay = points.length > 0 && calendarDay.format(points[0].timestamp) === calendarDay.format(points[points.length - 1].timestamp)

  return (
    <figure aria-labelledby="stock-balance-chart-title" aria-busy={loading}
      className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-100/60">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <h2 id="stock-balance-chart-title" className="flex items-center gap-2 font-semibold text-slate-900">
            <Activity aria-hidden="true" className="h-4 w-4 text-blue-600" />Perubahan saldo stok
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            {item ? `${item.name} · ${item.unit} · lokasi sesuai filter` : "Pilih satu item untuk melihat perubahan saldonya."}
          </p>
        </div>
        {item && points.length > 0 && <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-blue-600" />Saldo stok
        </span>}
      </div>

      {!item || points.length === 0 ? (
        <div className="flex min-h-52 flex-col items-center justify-center gap-2 px-5 py-10 text-center">
          <PackageSearch aria-hidden="true" className="h-8 w-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-600">{!item ? "Lihat tren stok per item" : "Belum ada transaksi untuk digambarkan"}</p>
          <p className="max-w-sm text-xs leading-5 text-slate-400">
            {!item ? "Gunakan filter Item di atas. Grafik akan mengikuti lokasi dan periode yang dipilih." : "Coba pilih periode lain. Ringkasan saldo dan rincian tetap tersedia di kartu stok."}
          </p>
        </div>
      ) : (
        <div className={`px-2 pb-2 pt-5 transition-opacity sm:px-4 ${loading ? "opacity-50" : ""}`}>
          <p className="mb-2 px-3 text-[11px] font-medium text-slate-400">Saldo ({item.unit})</p>
          <div className="h-64 min-w-0 sm:h-72">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart accessibilityLayer data={points} margin={{ top: 10, right: 20, bottom: 12, left: 2 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
                <XAxis dataKey="timestamp" type="number" domain={["dataMin", "dataMax"]}
                  tickFormatter={value => sameDay ? time.format(Number(value)) : date.format(Number(value))}
                  tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={40} tickMargin={10} axisLine={false} tickLine={false} />
                <YAxis domain={[(minimum: number) => Math.min(0, minimum), "auto"]}
                  tickFormatter={value => number.format(Number(value))} width={64}
                  tick={{ fontSize: 11, fill: "#94a3b8" }} tickMargin={8} axisLine={false} tickLine={false} />
                <Tooltip content={({ active, payload }) => {
                  const point = payload?.[0]?.payload as (typeof points)[number] | undefined
                  if (!active || !point) return null
                  return <div className="max-w-64 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs shadow-lg">
                    <p className="text-slate-400">{fullDate.format(point.timestamp)} WIB</p>
                    <p className="mt-1.5 font-semibold text-slate-800">{movementLabels[point.type] ?? point.type}</p>
                    <p className="mt-0.5 text-slate-500">{point.location.name}{!point.affectsBalance ? " · memo, saldo tetap" : ""}</p>
                    <p className="mt-2 font-bold tabular-nums text-blue-600">Saldo: {number.format(point.runningBalance)} {item.unit}</p>
                  </div>
                }} />
                <Line dataKey="runningBalance" name="Saldo stok" type="stepAfter" stroke="#2563eb" strokeWidth={2.5}
                  dot={points.length <= 12 ? { r: 3, fill: "#fff", strokeWidth: 2 } : false}
                  activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="pb-1 text-center text-[11px] text-slate-400">Waktu transaksi (WIB) · terlama ke terbaru</p>
        </div>
      )}

      {item && points.length > 0 && <figcaption className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-xs leading-5 text-slate-500 sm:px-5">
        {pages > 1 || truncated
          ? `Menampilkan ${points.length} transaksi pada halaman ${page} dari ${pages}. Grafik mengikuti halaman riwayat yang sedang dibuka, bukan seluruh periode.`
          : `Menampilkan ${points.length} transaksi sesuai filter. Arahkan ke titik grafik untuk melihat saldo setelah transaksi.`}
      </figcaption>}
    </figure>
  )
}
