import { parseInventoryDecimal, parseInventoryQuantity, QuantityInputError } from "@/lib/inventory-quantity"

// A modifier changes the base recipe: +180 ml Oat Milk and -180 ml Fresh Milk
// is a substitution. The final recipe must still have no negative quantities.
export function parseModifierQuantity(value: unknown, label = "Jumlah bahan modifier") {
  const parsed = parseInventoryDecimal(value)
  if (parsed == null || parsed === 0) throw new QuantityInputError(`${label} harus berupa angka selain 0, maksimal 3 angka desimal.`)
  parseInventoryQuantity(Math.abs(parsed), label)
  return parsed
}
