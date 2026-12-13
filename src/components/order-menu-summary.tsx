"use client"

import { useId, useState } from "react"
import { ChevronDown } from "lucide-react"

export type OrderHistoryItem = {
  id: string
  name: string
  qty: number
  notes?: string | null
  modifiers?: Array<{ id: string; groupName: string; optionName: string; price: number | string }>
}

const PREVIEW_ITEM_COUNT = 2
const rupiah = (amount: number) => `Rp ${Math.round(amount).toLocaleString("id-ID")}`

export function OrderItemDescription({ item }: { item: OrderHistoryItem }) {
  return <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
    <p className="text-sm text-slate-700">{item.name} <span className="whitespace-nowrap text-slate-500">×{item.qty}</span></p>
    {(item.modifiers ?? []).map(modifier => <p key={modifier.id} className="text-xs leading-5 text-slate-500">
      {modifier.optionName}{Number(modifier.price) !== 0 && <span className="ml-1">({Number(modifier.price) > 0 ? "+" : "−"}{rupiah(Math.abs(Number(modifier.price)))})</span>}
    </p>)}
    {item.notes && <p className="whitespace-pre-wrap text-xs leading-5 text-slate-500">Catatan: {item.notes}</p>}
  </div>
}

export function OrderMenuSummary({ items, className = "mx-auto w-full max-w-xs text-left" }: { items: OrderHistoryItem[]; className?: string }) {
  const [expanded, setExpanded] = useState(false)
  const contentId = useId()
  const canExpand = items.length > PREVIEW_ITEM_COUNT
  const visibleItems = expanded ? items : items.slice(0, PREVIEW_ITEM_COUNT)

  return <div className={className}>
    <div id={contentId} className="space-y-3">
      {visibleItems.map(item => <OrderItemDescription key={item.id} item={item} />)}
    </div>
    {canExpand && <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(value => !value)}
      className="mt-2 inline-flex items-center gap-1 rounded py-1 text-xs font-semibold text-blue-600 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
      {expanded ? "Ringkas" : "Lihat semua"}<ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} />
    </button>}
  </div>
}
