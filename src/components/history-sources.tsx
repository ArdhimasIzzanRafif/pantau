"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import type { HistorySources, AlertSource, PurchaseSource } from "@/lib/history-sources"

const Sources = createContext<HistorySources | null>(null)

export function HistoryProvider({ children, userId, organizationId }: {
  children: ReactNode; userId: string; organizationId: string
}) {
  const [sources, setSources] = useState<HistorySources | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const ac = new AbortController()
    fetch("/api/history-sources", { cache: "no-store", signal: ac.signal })
      .then(async res => {
        if (!res.ok) throw new Error()
        const body = await res.json()
        if (!ac.signal.aborted && body.userId === userId && body.organizationId === organizationId) setSources(body.data)
      })
      .catch(() => { if (!ac.signal.aborted) setError(true) })
    return () => ac.abort()
  }, [userId, organizationId])
  return <Sources.Provider value={sources}>
    {error && <p role="status" className="mb-3 text-xs text-amber-800">Sumber riwayat belum dapat dimuat. Segarkan halaman untuk mencoba lagi.</p>}
    {children}
  </Sources.Provider>
}

const number = (value: number) => value.toLocaleString("id-ID", { maximumFractionDigits: 3 })
const date = (s: string) => new Intl.DateTimeFormat("id-ID", {day:"numeric", month:"short", year:"numeric", timeZone:"Asia/Jakarta"}).format(new Date(s+"T00:00:00+07:00"))
const time = (s: string) => date(s.slice(0,10)) + " " + s.slice(11)
const hint = "mt-1 block text-xs font-medium leading-5 text-blue-800"

export function ReceiptSource({ id }: { id: string }) {
  const s = useContext(Sources)?.sales[id]
  return s ? <span className={hint}>{s.cashier} (Excel) · {s.via}{s.estimated && " · HPP estimasi"}</span> : null
}

export function ShiftSource({ id }: { id: string }) {
  return useContext(Sources)?.shifts.includes(id) ? <span className={hint}>Shift rekonstruksi berdasarkan jam transaksi</span> : null
}

function Timeline({ p }: { p: PurchaseSource }) {
  return <details className="mt-2 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2 text-xs leading-5 text-slate-700">
    <summary className="cursor-pointer font-semibold text-blue-900">#{p.code} · {p.name} {number(p.qty)} {p.unit} · Balasan skenario {time(p.reply)} WIB</summary>
    <div className="mt-2 overflow-x-auto">
      <table className="w-full whitespace-nowrap text-left tabular-nums">
        <thead><tr><th className="pr-4">Tahap (WIB)</th><th className="pr-4">Skenario Pantau</th><th>Catatan asli dari cadangan</th></tr></thead>
        <tbody>{[
          ["Pesanan",p.ordered,null], ["WA dikirim",p.sent,p.actualSent],
          ["WA sampai",p.delivered,p.actualDelivered], ["Balasan masuk",p.reply,p.actualReply], ["Barang masuk",p.received,null],
        ].map(([label,scenario,actual]) => <tr key={label} className="border-t border-blue-100">
          <td className="pr-4 py-1">{label}</td><td className="pr-4">{time(scenario!)}</td><td>{actual ? time(actual) : "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="mt-2">Waktu aktual diambil dari catatan pesan sebelum penyesuaian. Tanda — berarti waktu tersebut tidak diperbandingkan.</p>
  </details>
}

export function PurchaseSourceInfo({ id }: { id: string }) {
  const p = useContext(Sources)?.purchases[id]
  return p ? <Timeline p={p} /> : null
}

export function ReceiptPhotoSource({ receivedAt, imageUrl }: { receivedAt: string; imageUrl: string | null }) {
  const sources = useContext(Sources)
  if (!sources || imageUrl) return null
  const day = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(receivedAt))
  if (day < sources.from || day > sources.to) return null
  return <span className="mt-2 block text-xs font-medium text-amber-800">Bukti foto penerimaan tidak tersedia pada catatan ini.</span>
}

function FeatureTimeline() {
  return <div className="space-y-2 text-xs leading-5">
    <p>Riwayat kode setelah periode ini tidak membuktikan fitur tersebut sudah berjalan saat transaksi 6–12 Desember diproses.</p>
    <div className="overflow-x-auto rounded-xl border border-blue-100 bg-white">
      <table className="w-full min-w-[540px] text-left">
        <thead className="bg-blue-50"><tr><th className="px-3 py-2">Tanggal perubahan kode</th><th className="px-3 py-2">Fitur</th><th className="px-3 py-2">Batas bukti periode</th></tr></thead>
        <tbody>
          <tr className="border-t border-blue-100"><td className="px-3 py-2">15 Des 2026</td><td className="px-3 py-2">Pemrosesan pembayaran dan pemotongan stok POS</td><td className="px-3 py-2">Hasil uji versi baru tidak membuktikan pemrosesan otomatis saat transaksi historis.</td></tr>
          <tr className="border-t border-blue-100"><td className="px-3 py-2">17 Des 2026</td><td className="px-3 py-2">Foto penerimaan pemasok menjadi opsional</td><td className="px-3 py-2">Penerimaan tanpa foto tetap ditampilkan tanpa bukti foto.</td></tr>
          <tr className="border-t border-blue-100"><td className="px-3 py-2">20 Des 2026</td><td className="px-3 py-2">Penyaringan pesan pemasok yang tidak terkait pesanan</td><td className="px-3 py-2">Balasan pada linimasa Pantau tetap dibedakan dari waktu pesan WhatsApp asli.</td></tr>
        </tbody>
      </table>
    </div>
    <p>Tanggal di atas berasal dari riwayat kode, bukan bukti waktu rilis di hosting.</p>
  </div>
}

function Match({ a }: { a: AlertSource }) {
  return <div className="mt-1 text-xs leading-5 text-slate-600">
    <strong className="font-semibold text-slate-800">{a.match}</strong>
    {a.before != null && a.after != null && <> · {number(a.before)} → {number(a.after)} {a.unit}</>}
    {a.limit != null && <> · Ambang {number(a.limit)} {a.unit}</>}
    {a.event && <p>Kandidat berdasarkan waktu · {a.source === "TRANSFER_OUT" ? "Transfer keluar" : a.source} · {time(a.event)} WIB</p>}
    <p>{a.recorded && <>Peringatan semula tercatat {time(a.recorded)} WIB. </>}{a.settingAt && <>Ambang dicatat {time(a.settingAt)} WIB.</>}</p>
  </div>
}

export function AlertSourceInfo({ id }: { id: string }) {
  const a = useContext(Sources)?.alerts[id]
  return a ? <Match a={a} /> : null
}

function Opening({ data }: { data: HistorySources }) {
  const [q, search] = useState("")
  const list = data.stock.filter(r => (r.name+" "+r.source).toLowerCase().includes(q.trim().toLowerCase()))
  return <div className="space-y-3">
    <p>Saldo awal mengikuti penutupan hari sebelumnya. Asal jumlah gudang ditampilkan per bahan. Belum ada bukti hitung fisik lengkap untuk awal periode ini.</p>
    <input aria-label="Cari bahan atau sumber" placeholder="Cari bahan atau sumber" value={q} onChange={e => search(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 sm:max-w-sm" />
    <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-left text-xs whitespace-nowrap tabular-nums">
        <thead className="sticky top-0 bg-slate-100"><tr>{["Bahan","Gudang awal","Gudang akhir","Outlet awal","Outlet akhir","Dasar stok awal gudang"].map(k => <th className="p-2.5" key={k}>{k}</th>)}</tr></thead>
        <tbody>{list.map(r => <tr key={r.name} className="border-t border-slate-100"><th className="p-2.5 font-medium">{r.name} ({r.unit})</th>
          {[r.gudang,r.gudangEnd,r.outlet,r.outletEnd].map((n,i) => <td className="p-2.5" key={i}>{number(n)}</td>)}
          <td className="p-2.5">{r.source}</td></tr>)}</tbody>
      </table>
      {!list.length && <p className="p-3">Bahan tidak ditemukan.</p>}
    </div>
  </div>
}

function Matches({ data }: { data: HistorySources }) {
  const alerts = Object.entries(data.alerts).sort(([,a],[,b]) => a.at.localeCompare(b.at))
  return <>
    <p>{alerts.filter(([,a])=>a.match==="Melewati ambang").length} peringatan saat melewati ambang dan {alerts.filter(([,a])=>a.match==="Sudah rendah").length} saat saldo sudah rendah. Pasangan memakai satu mutasi keluar dalam 60 detik sebelumnya untuk bahan dan lokasi yang sama. Tanpa referensi langsung, pemicu otomatis belum terbukti.</p>
    <div className="mt-3 max-h-80 divide-y divide-slate-200 overflow-auto rounded-xl border border-slate-200 bg-white">
      {alerts.map(([id,a]) => <div key={id} className="p-3"><strong>{a.name}</strong> · {a.location} · {time(a.at)} WIB<Match a={a} /></div>)}
    </div>
  </>
}

type Area = "stock" | "alerts" | "transfers" | "purchases"
export function PeriodSources({ section, onFilter }: { section?: Area; onFilter?: (from:string,to:string)=>void }) {
  const d = useContext(Sources)
  if (!d) return null
  const sales = Object.values(d.sales)
  const rejected = d.rejectedArchive
  const parts = {
    stock: [`Saldo awal dan akhir · ${d.stock.length} bahan`, <Opening key="stock" data={d} />],
    alerts: [`Pemeriksaan ${Object.keys(d.alerts).length} peringatan`, <Matches key="alerts" data={d} />],
    transfers: ["Riwayat transfer", <p key="tr">{d.transfers} transfer diterima. Audit lama mencatat {rejected.count} transfer ditolak yang dihapus dari salinan. {rejected.items} bahan dan {rejected.movements} mutasi keluar serta pengembalian bersaldo bersih nol. Transfer ini dikecualikan dari jumlah diterima.</p>],
    purchases: ["Waktu pesanan dan WhatsApp", <div key="po">{Object.values(d.purchases).sort((a,b)=>a.ordered.localeCompare(b.ordered)).map(p=><Timeline key={p.code} p={p}/>)}</div>],
  } as const
  return <section className="rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm leading-6 text-slate-700">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold text-blue-900">Rekonstruksi · {date(d.from)} – {date(d.to)} WIB</h2>
      {onFilter && <button type="button" onClick={()=>onFilter(d.from,d.to)} className="rounded-full bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700">Terapkan periode ke semua tab</button>}
    </div>
    {!section && <details className="mt-1">
      <summary className="cursor-pointer font-medium">{sales.length} struk · Rp{number(d.revenue)} · {d.shifts.length} shift · Lihat sumber</summary>
      <div className="mt-2 space-y-2">
        <p>{sales.filter(s=>s.via==="Impor langsung").length} struk diimpor langsung dan {sales.filter(s=>s.via==="API POS").length} melalui API POS. Jam penjualan mengikuti Excel. Akun Pantau dan shift ditautkan belakangan. Nama kasir sumber mengikuti setiap struk Excel.</p>
        <p>HPP Rp{number(d.cost)} termasuk {sales.filter(s=>s.estimated).length} struk dengan estimasi. Log teknis setelah 12 Desember pada akun salinan: {d.postPeriodLogs}.</p>
      </div>
    </details>}
    {(!section || section === "purchases") && <details className="mt-1">
      <summary className="cursor-pointer font-medium">Perubahan fitur setelah 12 Desember</summary>
      <div className="mt-2"><FeatureTimeline /></div>
    </details>}
    {(section ? [section] : Object.keys(parts) as Area[]).map(k => <details className="mt-1" key={k}>
      <summary className="cursor-pointer font-medium">{parts[k][0]}</summary><div className="mt-2">{parts[k][1]}</div>
    </details>)}
  </section>
}
