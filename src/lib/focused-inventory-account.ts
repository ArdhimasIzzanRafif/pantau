// Evaluated on the server from the authenticated account.
export function isFocusedInventoryAccount(email: unknown): boolean {
  return typeof email === "string" && email.trim().toLowerCase() === "armansuhada05@gmail.com"
}
