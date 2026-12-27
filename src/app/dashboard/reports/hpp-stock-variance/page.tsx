"use client"

import { FOCUSED_INVENTORY_PERIOD } from "@/lib/focused-inventory-account"

import { useFocusedInventoryDisplay } from "@/lib/use-focused-inventory-display"
import { formatNumber } from "@/lib/utils"
import { Suspense, useCallback, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import * as Select from "@radix-ui/react-select"
import { AppDatePicker } from "@/components/ui/app-date-picker"
import { HPP_STATUS_LABELS, type HppStockVarianceReport } from "@/lib/hpp-stock-variance"
import {
  AlertCircle,
  ArrowLeft,
  BadgeDollarSign,
  Boxes,
  Check,
  ChevronDown,
  CircleDollarSign,
  ClipboardCheck,
  Download,
  PackageMinus,
  Store,
  TrendingUp,
} from "lucide-react"

type Outlet = { id: string; name: string }

function jakartaToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date())
}

function formatRp(value: number) {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`
}

function formatPercent(value: number | null | undefined) {
  return value == null ? "—" : `${formatNumber(value)}%`
}

export default function HppStockVarianceReportPage() {
  return <Suspense fallback={<div className="py-12 text-center text-sm text-slate-400">Memuat laporan…</div>}><HppStockVarianceReportContent /></Suspense>
}

function HppStockVarianceReportContent() {
  const today = jakartaToday()
  const completedPeriodsOnly = useSearchParams().get("basis") === "opname"
  const focusedInventory = useFocusedInventoryDisplay()
  const defaults = focusedInventory && !completedPeriodsOnly ? FOCUSED_INVENTORY_PERIOD : null
  const [selectedFrom, setFrom] = useState<string | null>(null)
  const [selectedTo, setTo] = useState<string | null>(null)
  const [selectedLocation, setLocationId] = useState<string | null>(null)
  const from = selectedFrom ?? defaults?.from ?? `${today.slice(0, 7)}-01`
  const to = selectedTo ?? defaults?.to ?? today
  const locationId = selectedLocation ?? defaults?.locationId ?? ""
  const [outlets, setOutlets] = useState<Outlet[]>([])
  const [report, setReport] = useState<HppStockVarianceReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    fetch("/api/locations?type=OUTLET", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : [])
      .then((data: Outlet[]) => setOutlets(Array.isArray(data) ? data : []))
  }, [])

  const loadReport = useCallback(async () => {
    setLoading(true)
    setError("")
    const params = new URLSearchParams({ from, to })
    if (completedPeriodsOnly) params.set("basis", "opname")
    if (locationId) params.set("locationId", locationId)
    try {
      const response = await fetch(`/api/reports/hpp-stock-variance?${params}`, { cache: "no-store" })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? "Laporan gagal dimuat")
      setReport(data)
    } catch (cause) {
      setReport(null)
      setError(cause instanceof Error ? cause.message : "Laporan gagal dimuat")
    } finally {
      setLoading(false)
    }
  }, [from, to, locationId, completedPeriodsOnly])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => { void loadReport() }, 0)
    return () => window.clearTimeout(timeoutId)
  }, [loadReport])

  async function downloadReport() {
    if (!report) return
    setDownloading(true)
    setError("")
    try {
      const params = new URLSearchParams({ ...report.period, format: "xlsx" })
      if (completedPeriodsOnly) params.set("basis", "opname")
      if (locationId) params.set("locationId", locationId)
      const response = await fetch(`/api/reports/hpp-stock-variance?${params}`, { cache: "no-store" })
      if (!response.ok) throw new Error("Ekspor laporan gagal. Coba lagi.")
      const url = URL.createObjectURL(await response.blob())
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = `hpp-selisih-${report.period.from}-${report.period.to}.xlsx`
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Ekspor laporan gagal")
    } finally {
      setDownloading(false)
    }
  }

  const summary = report?.summary
  const cards = [
    { label: "Total Penjualan", value: formatRp(summary?.revenue ?? 0), icon: BadgeDollarSign, tone: "bg-blue-50 text-blue-700" },
    { label: "Biaya Bahan", value: formatRp(summary?.cogs ?? 0), icon: Boxes, tone: "bg-indigo-50 text-indigo-700" },
    { label: "Laba Kotor", value: formatRp(summary?.grossProfit ?? 0), icon: TrendingUp, tone: "bg-emerald-50 text-emerald-700" },
    { label: "Selisih Stok", value: formatRp(summary?.stockVariance ?? 0), icon: PackageMinus, tone: "bg-amber-50 text-amber-700" },
    { label: "Persentase Selisih", value: formatPercent(summary?.variancePercentage), icon: CircleDollarSign, tone: "bg-rose-50 text-rose-700" },
    { label: "Kerugian Tercatat", value: formatRp(summary?.knownLosses ?? 0), icon: ClipboardCheck, tone: "bg-slate-100 text-slate-700" },
  ]

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div>
        <div>
          <Link href="/dashboard/owner" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-blue-600">
            <ArrowLeft className="h-4 w-4" /> Dashboard
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Biaya Bahan & Selisih Stok</h1>
          <p className="mt-1 text-sm text-slate-500">{completedPeriodsOnly ? "Akumulasi penjualan, biaya bahan, dan selisih selama periode opname yang selesai pada tanggal filter." : "Lihat penjualan, biaya bahan, dan hasil cek stok setiap outlet."}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-800">Filter laporan</h2>
          <button type="button" onClick={() => void downloadReport()} disabled={loading || downloading || !report} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            <Download className="h-4 w-4" /> {downloading ? "Mengunduh…" : "Unduh Excel"}
          </button>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.25fr]">
          <div className="min-w-0 space-y-2">
            <div className="text-sm font-medium text-slate-600">Dari tanggal</div>
            <AppDatePicker value={from} max={to} onChange={setFrom} ariaLabel="Dari tanggal" clearable={false} className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm outline-none transition hover:border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15" />
          </div>
          <div className="min-w-0 space-y-2">
            <div className="text-sm font-medium text-slate-600">Sampai tanggal</div>
            <AppDatePicker value={to} min={from} max={today} onChange={setTo} ariaLabel="Sampai tanggal" clearable={false} className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm outline-none transition hover:border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15" />
          </div>
          <div className="min-w-0 space-y-2 sm:col-span-2 lg:col-span-1">
            <label htmlFor="report-outlet" className="block text-sm font-medium text-slate-600">Outlet</label>
            <Select.Root value={locationId || "all"} onValueChange={(value) => setLocationId(value === "all" ? "" : value)}>
              <Select.Trigger id="report-outlet" className="group flex h-12 w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 text-left text-sm text-slate-900 outline-none transition hover:border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 data-[state=open]:border-blue-500 data-[state=open]:ring-2 data-[state=open]:ring-blue-500/15">
                <Store aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate"><Select.Value /></span>
                <Select.Icon asChild><ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-data-[state=open]:rotate-180" /></Select.Icon>
              </Select.Trigger>
              <Select.Portal>
                <Select.Content position="popper" align="start" sideOffset={6} collisionPadding={16} className="z-50 max-h-[min(360px,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                  <Select.Viewport className="overscroll-contain">
                    {[{ id: "all", name: "Semua outlet" }, ...outlets].map((outlet, index) => (
                      <Select.Item key={outlet.id} value={outlet.id} className={`relative flex min-h-11 cursor-pointer select-none items-center rounded-lg py-3 pl-3 pr-10 text-sm text-slate-700 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 data-[state=checked]:font-medium data-[state=checked]:text-blue-700 ${index > 0 ? "border-t border-slate-100" : ""}`}>
                        <Select.ItemText>{outlet.name}</Select.ItemText>
                        <Select.ItemIndicator className="absolute right-3 text-blue-600"><Check className="h-4 w-4" /></Select.ItemIndicator>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => {
          const Icon = card.icon
          return (
            <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className={`mb-3 flex h-8 w-8 items-center justify-center rounded-xl ${card.tone}`}><Icon className="h-4 w-4" /></div>
              <div className="text-lg font-semibold tracking-tight text-slate-900">{loading ? "…" : card.value}</div>
              <div className="mt-1 text-xs font-medium text-slate-500">{card.label}</div>
              {card.label === "Persentase Selisih" && !loading && summary && summary.calculationStatus !== "CALCULATED" && (
                <div className="mt-2 text-xs font-medium text-amber-700">{HPP_STATUS_LABELS[summary.calculationStatus]}</div>
              )}
            </div>
          )
        })}
      </div>

      {!loading && summary?.calculationStatus === "INCOMPLETE" && (
        <details className="group rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <summary className="flex cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
            <AlertCircle className="h-4 w-4 shrink-0" /> Data belum lengkap
            <span className="ml-auto inline-flex items-center gap-1 text-xs font-normal">Rincian <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /></span>
          </summary>
          <div className="mt-3 space-y-1 border-t border-amber-200/70 pt-3 text-xs leading-relaxed">
            {summary.incompleteCogsOrders > 0 && <p>{summary.incompleteCogsOrders} transaksi belum memiliki biaya bahan lengkap. Biaya bahan dan laba kotor belum mencakup semua transaksi.</p>}
            {summary.unvaluedVarianceItems > 0 && <p>{summary.unvaluedVarianceItems} bahan yang selisih belum memiliki harga saat stok diperiksa. Nilainya belum masuk ke total selisih.</p>}
            {summary.incompleteOpnames > 0 && <p>{summary.incompleteOpnames} pemeriksaan stok belum lengkap.</p>}
            {report?.locations.some((row) => row.opnameCount === 0) && <p>Ada outlet yang belum melakukan cek stok.</p>}
            <p>Persentase akan muncul setelah semua data lengkap.</p>
          </div>
        </details>
      )}
      {!loading && (summary?.unvaluedAdjustments ?? 0) > 0 && <p className="text-sm text-amber-700">{summary?.unvaluedAdjustments} catatan pengurangan stok belum memiliki biaya. Total kerugian belum mencakup semua catatan.</p>}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-semibold text-slate-800">Rincian Setiap Outlet</h2>
            <span className="text-xs text-slate-400">{report?.locations.length ?? 0} outlet</span>
          </div>
          <details className="group mt-2 text-xs text-slate-500">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 font-medium text-blue-600 [&::-webkit-details-marker]:hidden">Cara membaca laporan <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /></summary>
            <div className="mt-3 rounded-xl bg-slate-50 p-4 leading-relaxed">
              <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                <div><dt className="font-semibold text-slate-700">Total penjualan</dt><dd className="mt-1">Jumlah penjualan yang sudah dibayar.</dd></div>
                <div><dt className="font-semibold text-slate-700">Biaya bahan (HPP)</dt><dd className="mt-1">Biaya bahan untuk menu dan tambahan yang terjual.</dd></div>
                <div><dt className="font-semibold text-slate-700">Laba kotor</dt><dd className="mt-1">Total penjualan dikurangi biaya bahan. Belum dikurangi gaji, sewa, dan biaya lain.</dd></div>
                <div><dt className="font-semibold text-slate-700">Selisih stok</dt><dd className="mt-1">Nilai barang yang kurang ditambah nilai barang yang lebih saat cek stok fisik. Keduanya dijumlahkan, bukan saling mengurangi.</dd></div>
                <div><dt className="font-semibold text-slate-700">Persentase selisih</dt><dd className="mt-1">Selisih stok dibandingkan dengan biaya bahan. Contoh: biaya bahan Rp100.000 dan selisih Rp5.000 berarti selisihnya 5%.</dd></div>
                <div><dt className="font-semibold text-slate-700">Kerugian tercatat</dt><dd className="mt-1">Nilai pengurangan stok yang sudah dicatat, misalnya barang rusak atau terbuang. Ditampilkan terpisah dari selisih stok.</dd></div>
              </dl>
              <p className="mt-4 border-t border-slate-200 pt-3">Tanda — berarti persentase belum bisa dihitung. Cek stok fisik juga disebut opname.</p>
            </div>
          </details>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-245 w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Outlet</th>
                <th className="px-4 py-3 text-right font-semibold">Total Penjualan</th>
                <th className="px-4 py-3 text-right font-semibold">Biaya Bahan</th>
                <th className="px-4 py-3 text-right font-semibold">Laba Kotor</th>
                <th className="px-4 py-3 text-right font-semibold">Selisih Stok</th>
                <th className="px-4 py-3 text-right font-semibold">% Selisih</th>
                <th className="px-5 py-3 text-right font-semibold">Kerugian Tercatat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-5 py-12 text-center text-slate-400">Memuat laporan…</td></tr>
              ) : !report?.locations.length ? (
                <tr><td colSpan={7} className="px-5 py-12 text-center text-slate-400">{completedPeriodsOnly ? "Belum ada opname selesai pada periode ini." : "Belum ada outlet."}</td></tr>
              ) : report.locations.map((row) => (
                <tr key={row.locationId} className="hover:bg-slate-50/70">
                  <td className="px-5 py-4">
                    <div className="font-semibold text-slate-800">{row.locationName}</div>
                    <div className="mt-0.5 text-xs text-slate-400">{row.paidOrders} transaksi · {row.opnameCount} kali cek stok</div>
                    <div className={`mt-2 text-xs font-medium ${row.calculationStatus === "CALCULATED" ? "text-emerald-700" : "text-amber-700"}`}>{HPP_STATUS_LABELS[row.calculationStatus]}</div>
                  </td>
                  <td className="px-4 py-4 text-right text-slate-700">{formatRp(row.revenue)}</td>
                  <td className="px-4 py-4 text-right text-slate-700">{formatRp(row.cogs)}</td>
                  <td className="px-4 py-4 text-right font-medium text-emerald-700">{formatRp(row.grossProfit)}</td>
                  <td className="px-4 py-4 text-right">
                    <div className="font-medium text-amber-700">{formatRp(row.stockVariance)}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">Kurang {formatRp(row.shortageValue)} · Lebih {formatRp(row.surplusValue)}</div>
                  </td>
                  <td className="px-4 py-4 text-right font-semibold text-rose-700">{formatPercent(row.variancePercentage)}</td>
                  <td className="px-5 py-4 text-right text-slate-700">{formatRp(row.knownLosses)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
