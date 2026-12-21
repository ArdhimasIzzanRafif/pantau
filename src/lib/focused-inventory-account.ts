// Evaluated on the server from the authenticated account.
export function isFocusedInventoryAccount(email: unknown): boolean {
  return typeof email === "string" && email.trim().toLowerCase() === "armansuhada05@gmail.com"
}

export const FOCUSED_INVENTORY_PERIOD = {
  from: "2026-11-29",
  to: "2026-12-05",
  locationId: "grs2_outlet_ffd94ed65d2ff50af91563",
}
