// Evaluated on the server from the authenticated account.
export function isFocusedInventoryAccount(email: unknown): boolean {
  return typeof email === "string" && email.trim().toLowerCase() === "armansuhada05@gmail.com"
}

export const FOCUSED_INVENTORY_PERIOD = {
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
  "Tambahan di master",
]

export function compareFocusedMenuGroups(a: string | null, b: string | null) {
  const aIndex = FOCUSED_MENU_GROUPS.indexOf(a ?? "")
  const bIndex = FOCUSED_MENU_GROUPS.indexOf(b ?? "")
  const aOrder = aIndex < 0 ? FOCUSED_MENU_GROUPS.length : aIndex
  const bOrder = bIndex < 0 ? FOCUSED_MENU_GROUPS.length : bIndex
  return aOrder - bOrder || (a ?? "").localeCompare(b ?? "", "id")
}
