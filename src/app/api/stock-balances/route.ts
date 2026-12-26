import { NextRequest } from "next/server"
import { prisma } from "@/lib/db"
import { requireAuth, isResponse, ok, err } from "@/lib/api-helpers"
import { canAccessLocation, getAccessibleLocationIds } from "@/lib/location-access"

export async function GET(req: NextRequest) {
  const user = await requireAuth()
  if (isResponse(user)) return user

  const { searchParams } = new URL(req.url)
  const locationId = searchParams.get("locationId")
  const asOf = searchParams.get("asOf")
  const closingDate = searchParams.get("closingDate")
  const accessibleLocationIds = await getAccessibleLocationIds(user)
  if (locationId && !(await canAccessLocation(user, locationId))) return err("Tidak ada akses ke lokasi ini", 403)

  if (closingDate !== null) {
    const cutoff = new Date(`${closingDate}T23:59:59.999+07:00`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(closingDate) || !Number.isFinite(cutoff.getTime())
      || new Date(cutoff.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10) !== closingDate) {
      return err("Tanggal stok tidak valid", 400)
    }

    const locationScope = locationId ?? (accessibleLocationIds ? { in: accessibleLocationIds } : undefined)
    const movements = await prisma.stockMovement.groupBy({
      by: ["itemId", "locationId"],
      where: {
        organizationId: user.organizationId,
        locationId: locationScope,
        affectsBalance: true,
        effectiveAt: { lte: cutoff },
      },
      _sum: { quantity: true },
    })

    const [items, locations] = await Promise.all([
      prisma.inventoryItem.findMany({
        where: { organizationId: user.organizationId, id: { in: [...new Set(movements.map((m) => m.itemId))] } },
        select: { id: true, name: true, sku: true, unit: true, category: true, minStock: true },
      }),
      prisma.location.findMany({
        where: { organizationId: user.organizationId, id: { in: [...new Set(movements.map((m) => m.locationId))] } },
        select: { id: true, type: true, name: true },
      }),
    ])
    const itemsById = new Map(items.map((item) => [item.id, item]))
    const locationsById = new Map(locations.map((location) => [location.id, location]))

    const balances = movements.flatMap((movement) => {
      const item = itemsById.get(movement.itemId)
      const location = locationsById.get(movement.locationId)
      if (!item || !location) return []
      return [{
        id: `${item.id}:${location.id}`,
        item: { ...item, locationSettings: [] },
        location,
        quantity: Number(movement._sum.quantity ?? 0),
      }]
    })
    return ok(balances.sort((a, b) => a.item.name.localeCompare(b.item.name, "id")))
  }

  // Point-in-time: sum all movements up to asOf
  if (asOf && locationId) {
    const movements = await prisma.stockMovement.groupBy({
      by: ["itemId"],
      where: {
        organizationId: user.organizationId,
        locationId,
        affectsBalance: true,
        effectiveAt: { lte: new Date(asOf) },
      },
      _sum: { quantity: true },
    })
    return ok(
      movements.map((m) => ({
        itemId: m.itemId,
        quantity: Number(m._sum.quantity ?? 0),
      }))
    )
  }

  const balances = await prisma.stockBalance.findMany({
    where: {
      organizationId: user.organizationId,
      ...(accessibleLocationIds && { locationId: { in: accessibleLocationIds } }),
      ...(locationId && { locationId }),
    },
    include: {
      item: { include: { locationSettings: { select: { locationId: true, minStock: true } } } },
      location: true,
    },
    orderBy: { item: { name: "asc" } },
  })
  // Stok yang sudah dikunci (direservasi) untuk transfer yang disetujui tetapi
  // belum dikirim. Hanya informasi tampilan: angka fisik tidak berubah.
  const reservasi = await prisma.stockReservation.findMany({
    where: {
      organizationId: user.organizationId, status: "ACTIVE",
      ...(accessibleLocationIds && { locationId: { in: accessibleLocationIds } }),
      ...(locationId && { locationId }),
    },
    select: { itemId: true, locationId: true, quantity: true, transfer: { select: { toLocation: { select: { name: true } } } } },
  })
  const dikunci = new Map<string, { jumlah: number; tujuan: Set<string> }>()
  for (const r of reservasi) {
    const kunci = `${r.itemId}:${r.locationId}`
    const baris = dikunci.get(kunci) ?? { jumlah: 0, tujuan: new Set<string>() }
    baris.jumlah += Number(r.quantity)
    baris.tujuan.add(r.transfer.toLocation.name)
    dikunci.set(kunci, baris)
  }
  return ok(balances.map((balance) => {
    const baris = dikunci.get(`${balance.itemId}:${balance.locationId}`)
    return { ...balance, reservedQuantity: baris?.jumlah ?? 0, reservedFor: baris ? [...baris.tujuan] : [] }
  }))
}
