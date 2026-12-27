const focusedInventoryEmails = new Set([
  "armansuhada05@gmail.com",
  "owner.demo.fokus@pantau.example",
])

export function isFocusedInventoryAccount(email: unknown): boolean {
  return typeof email === "string" && focusedInventoryEmails.has(email.trim().toLowerCase())
}

export const FOCUSED_INVENTORY_PERIOD = {
  organizationId: "cmww7qxkm0001id3y48rsrijk",
  from: "2026-11-29",
  to: "2026-12-05",
  locationId: "grs2_outlet_ffd94ed65d2ff50af91563",
}

// Urutan kelompok pada sheet Menu dari paket master Three Patties.
export const FOCUSED_MENU_GROUPS: readonly string[] = [
  "Burger",
  "Pendamping",
  "Paket burger",
  "Es krim",
  "Sundaes",
  "Milkshake",
  "Kopi panas",
  "Kopi dingin",
  "Minuman",
  "Tambahan",
]

export function compareFocusedMenuGroups(a: string | null, b: string | null) {
  const aIndex = FOCUSED_MENU_GROUPS.indexOf(a ?? "")
  const bIndex = FOCUSED_MENU_GROUPS.indexOf(b ?? "")
  const aOrder = aIndex < 0 ? FOCUSED_MENU_GROUPS.length : aIndex
  const bOrder = bIndex < 0 ? FOCUSED_MENU_GROUPS.length : bIndex
  return aOrder - bOrder || (a ?? "").localeCompare(b ?? "", "id")
}
