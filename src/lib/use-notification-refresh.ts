"use client"

import { useEffect, useRef } from "react"
import { useSession } from "next-auth/react"
import { subscribeNotificationEvents } from "@/lib/notification-events-client"

/** Refresh existing APIs after a committed change; keep their access rules. */
export function useNotificationRefresh(refresh: () => void) {
  const { data: session } = useSession()
  const organizationId = (session?.user as { organizationId?: string } | undefined)?.organizationId
  const latest = useRef(refresh)
  useEffect(() => { latest.current = refresh }, [refresh])
  useEffect(() => {
    if (!organizationId) return
    return subscribeNotificationEvents(organizationId, () => latest.current())
  }, [organizationId])
}
