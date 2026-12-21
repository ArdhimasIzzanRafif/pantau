"use client"

import { useSession } from "next-auth/react"

export function useFocusedInventoryDisplay() {
  const { data: session } = useSession()
  return (session?.user as { focusedInventoryDisplay?: boolean } | undefined)?.focusedInventoryDisplay === true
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
