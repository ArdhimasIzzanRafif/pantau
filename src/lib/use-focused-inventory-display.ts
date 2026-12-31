"use client"

import { useSession } from "next-auth/react"
import { FOCUSED_INVENTORY_PERIOD } from "@/lib/focused-inventory-account"

export function useFocusedInventoryDisplay() {
  const { data: session } = useSession()
  return (session?.user as { focusedInventoryDisplay?: boolean } | undefined)?.focusedInventoryDisplay === true
}

// The demo uses the same display, but the research period belongs to Three Patties.
export function useFocusedInventoryPeriod({ includeGresikSupervisor = false } = {}) {
  const { data: session } = useSession()
  const user = session?.user as {
    focusedInventoryDisplay?: boolean
    organizationId?: string
    role?: string
    locationIds?: string[]
  } | undefined
  if (user?.organizationId !== FOCUSED_INVENTORY_PERIOD.organizationId) return null
  if (user.focusedInventoryDisplay) return FOCUSED_INVENTORY_PERIOD

  const assignedToGresik = user.locationIds?.length === 1
    && user.locationIds[0] === FOCUSED_INVENTORY_PERIOD.locationId
  return includeGresikSupervisor && user.role === "SUPERVISOR" && assignedToGresik
    ? FOCUSED_INVENTORY_PERIOD : null
}

const hiddenPaths = [
  "/dashboard/suppliers",
  "/dashboard/transfer",
  "/dashboard/alerts",
  "/dashboard/audit/transfer",
  "/dashboard/audit/purchase",
]

export function isHiddenInventoryPage(path: string) {
  return hiddenPaths.some((hidden) => path === hidden || path.startsWith(hidden + "/"))
}
