"use client"

import { useState } from "react"
import { getCustomDashboardChartRange, type ChartDateRange } from "@/lib/dashboard-chart-range"

export function ChartDateFilter({ label, value, onApply }: {
  label: string
  value: ChartDateRange
  onApply: (range: ChartDateRange) => void
}) {
  const [draft, setDraft] = useState(value)
  let error = ""
  try {
    getCustomDashboardChartRange(draft.from, draft.to)
  } catch (cause) {
    error = cause instanceof Error ? cause.message : "Pilih rentang tanggal yang valid."
  }

  return (
    <form
      aria-label={`Filter tanggal ${label}`}
      className="w-full text-xs"
      onSubmit={(event) => {
        event.preventDefault()
        if (!error) onApply({ ...draft })
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 space-y-1 text-slate-500">
          <span>Tanggal mulai</span>
          <input
            type="date" required aria-label={`Tanggal mulai ${label}`}
            value={draft.from}
            onChange={(event) => setDraft({ ...draft, from: event.target.value })}
            className="block w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-slate-800 focus:border-blue-500 focus:outline-none"
          />
        </label>
        <label className="min-w-0 flex-1 space-y-1 text-slate-500">
          <span>Tanggal akhir</span>
          <input
            type="date" required aria-label={`Tanggal akhir ${label}`}
            value={draft.to}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
            className="block w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-2 text-slate-800 focus:border-blue-500 focus:outline-none"
          />
        </label>
        <button type="submit" disabled={!!error} className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
          Terapkan
        </button>
      </div>
      <p aria-live="polite" className={`mt-2 ${error ? "text-red-600" : "text-slate-400"}`}>
        {error || "Bebas pilih tanggal, maksimal 7 hari termasuk tanggal mulai dan akhir."}
      </p>
    </form>
  )
}
