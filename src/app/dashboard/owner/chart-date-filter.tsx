"use client"

import { useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react"
import { getDashboardChartRange, getCustomDashboardChartRange, type ChartDateRange } from "@/lib/dashboard-chart-range"

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]

function dateLabel(value: string, full = false) {
  if (!value) return "Pilih tanggal"
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("id-ID", {
    timeZone: "UTC", day: "numeric", month: full ? "long" : "short", ...(full ? { year: "numeric" } : {}),
  })
}

function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function ChartDateFilter({ label, value, onApply }: {
  label: string
  value: ChartDateRange
  onApply: (range: ChartDateRange) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [selectingEnd, setSelectingEnd] = useState(false)
  const [month, setMonth] = useState(value.from.slice(0, 7))
  const [hoveredDay, setHoveredDay] = useState("")
  const selectedDays = getCustomDashboardChartRange(value.from, value.to).days
  let days = 0
  try {
    days = getCustomDashboardChartRange(draft.from, draft.to).days
  } catch {
    // A start date alone is an unfinished selection; keep Apply disabled.
  }
  const firstDay = new Date(`${month}-01T12:00:00Z`)
  const calendarStart = shiftDate(`${month}-01`, -((firstDay.getUTCDay() + 6) % 7))
  const calendarDays = Array.from({ length: 42 }, (_, index) => shiftDate(calendarStart, index))
  const previewEnd = selectingEnd && hoveredDay ? hoveredDay : draft.to

  function moveMonth(amount: number) {
    const date = new Date(`${month}-01T12:00:00Z`)
    date.setUTCMonth(date.getUTCMonth() + amount)
    if (date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999) setMonth(date.toISOString().slice(0, 7))
  }

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => {
      if (nextOpen) {
        setDraft(value)
        setMonth(value.from.slice(0, 7))
        setSelectingEnd(false)
        setHoveredDay("")
      }
      setOpen(nextOpen)
    }}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label={`Filter tanggal ${label}: ${dateLabel(value.from, true)} sampai ${dateLabel(value.to, true)}`}
          className="group inline-flex max-w-full items-center gap-2 rounded-xl border border-slate-200/80 bg-white py-2 pl-3 pr-2 text-xs font-medium text-slate-600 shadow-xs transition hover:border-blue-200 hover:bg-blue-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 data-[state=open]:border-blue-200 data-[state=open]:bg-blue-50/50"
        >
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:text-blue-600" />
          <span className="truncate">{dateLabel(value.from)} <span className="mx-0.5 text-slate-300">–</span> {dateLabel(value.to)}</span>
          <span className="rounded-md bg-slate-100 px-1.5 py-1 text-[10px] font-semibold leading-none text-slate-500">{selectedDays} hari</span>
          <ChevronDown className="h-3 w-3 shrink-0 text-slate-400 transition group-data-[state=open]:rotate-180" />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/25 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-label={`Pilih periode ${label}`}
          style={{ maxHeight: "calc(100dvh - 2rem)" }}
          className="fixed left-1/2 top-1/2 z-50 flex -translate-x-1/2 -translate-y-1/2 w-[min(344px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_60px_-12px_rgba(15,23,42,0.24)] outline-none"
        >
          <div className="min-h-0 overflow-y-auto px-4 pt-4">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <Dialog.Title className="text-sm font-semibold text-slate-900">Pilih periode</Dialog.Title>
                <Dialog.Description className="mt-1 text-[11px] text-slate-400">Pilih tanggal mulai dan akhir, maksimal 7 hari.</Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button type="button" aria-label="Tutup kalender" className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button>
              </Dialog.Close>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-slate-50 p-1">
              <button type="button" aria-label="Pilih tanggal mulai" onClick={() => { setSelectingEnd(false); setHoveredDay("") }}
                className={`rounded-lg px-3 py-2 text-left transition ${!selectingEnd ? "bg-white shadow-sm ring-1 ring-slate-200/70" : "hover:bg-white/60"}`}>
                <span className="block text-[10px] font-medium text-slate-400">Mulai</span>
                <span className={`mt-0.5 block text-xs font-semibold ${!selectingEnd ? "text-blue-600" : "text-slate-700"}`}>{dateLabel(draft.from)}</span>
              </button>
              <ArrowRight className="h-3.5 w-3.5 text-slate-300" />
              <button type="button" aria-label="Pilih tanggal akhir" onClick={() => { setSelectingEnd(true); setHoveredDay("") }}
                className={`rounded-lg px-3 py-2 text-left transition ${selectingEnd ? "bg-white shadow-sm ring-1 ring-blue-200/70" : "hover:bg-white/60"}`}>
                <span className="block text-[10px] font-medium text-slate-400">Selesai</span>
                <span className={`mt-0.5 block text-xs font-semibold ${selectingEnd ? "text-blue-600" : "text-slate-700"}`}>{dateLabel(draft.to)}</span>
              </button>
            </div>
            <div className="mb-2 mt-4 flex items-center justify-between">
              <button type="button" aria-label="Bulan sebelumnya" onClick={() => moveMonth(-1)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-1 text-xs font-semibold text-slate-800">
                <select aria-label="Bulan kalender" value={Number(month.slice(5, 7)) - 1}
                  onChange={(event) => setMonth(`${month.slice(0, 4)}-${String(Number(event.target.value) + 1).padStart(2, "0")}`)}
                  className="cursor-pointer rounded-md bg-transparent py-1 pl-1 pr-0 outline-none focus-visible:ring-2 focus-visible:ring-blue-200">
                  {MONTHS.map((name, index) => <option key={name} value={index}>{name}</option>)}
                </select>
                <input type="number" aria-label="Tahun kalender" min={1} max={9999} value={Number(month.slice(0, 4))}
                  onChange={(event) => {
                    const year = Number(event.target.value)
                    if (Number.isInteger(year) && year >= 1 && year <= 9999) setMonth(`${String(year).padStart(4, "0")}-${month.slice(5, 7)}`)
                  }} className="w-14 rounded-md bg-transparent py-1 text-center outline-none focus-visible:ring-2 focus-visible:ring-blue-200" />
              </div>
              <button type="button" aria-label="Bulan berikutnya" onClick={() => moveMonth(1)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-7" onMouseLeave={() => setHoveredDay("")}>
              {WEEKDAYS.map((day, index) => <span key={index} className="pb-2 text-center text-[10px] font-medium text-slate-400">{day}</span>)}
              {calendarDays.map((day) => {
                const unavailable = selectingEnd && (day < draft.from || day > shiftDate(draft.from, 6))
                const endpoint = day === draft.from || day === draft.to
                const inRange = day > draft.from && !!previewEnd && day < previewEnd
                const outsideMonth = !day.startsWith(month)
                return (
                  <div key={day} className={`my-0.5 ${inRange ? "bg-blue-50" : ""}`}>
                    <button type="button" disabled={unavailable} aria-label={dateLabel(day, true)} aria-pressed={endpoint}
                      onMouseEnter={() => { if (!unavailable) setHoveredDay(day) }}
                      onFocus={() => { if (!unavailable) setHoveredDay(day) }}
                      onClick={() => {
                        setHoveredDay("")
                        if (selectingEnd) {
                          setDraft({ ...draft, to: day })
                          setSelectingEnd(false)
                        } else {
                          setDraft({ from: day, to: "" })
                          setSelectingEnd(true)
                        }
                      }}
                      className={`flex h-9 w-full items-center justify-center rounded-lg text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                        unavailable ? "cursor-not-allowed text-slate-200" : endpoint ? "bg-blue-600 font-semibold text-white shadow-sm" : inRange ? "text-blue-600 hover:bg-blue-100" : outsideMonth ? "text-slate-300 hover:bg-slate-50" : "text-slate-600 hover:bg-blue-50 hover:text-blue-600"
                      }`}>
                      {Number(day.slice(8, 10))}
                    </button>
                  </div>
                )
              })}
            </div>
            <p aria-live="polite" className="mb-3 mt-3 text-center text-[11px] text-slate-400">
              {selectingEnd ? "Pilih tanggal akhir dalam 7 hari dari tanggal mulai." : days ? `${days} hari dipilih · termasuk tanggal mulai dan akhir` : "Pilih tanggal mulai, lalu tanggal akhir."}
            </p>
          </div>
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-3">
            <button type="button" onClick={() => {
              const { from, to } = getDashboardChartRange(null)
              setDraft({ from, to }); setMonth(from.slice(0, 7)); setSelectingEnd(false); setHoveredDay("")
            }} className="text-[11px] font-medium text-slate-500 transition hover:text-blue-600">7 hari terakhir</button>
            <button type="button" disabled={!days} onClick={() => { if (days) { onApply({ ...draft }); setOpen(false) } }}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
              <Check className="h-3.5 w-3.5" /> Terapkan
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
