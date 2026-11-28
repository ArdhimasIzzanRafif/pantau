"use client"

type Connection = { callbacks: Set<() => void>; stop: () => void }
const connections = new Map<string, Connection>()

/** Share one SSE stream between the sidebar and the open notification list. */
export function subscribeNotificationEvents(organizationId: string, callback: () => void) {
  let connection = connections.get(organizationId)
  if (!connection) {
    const callbacks = new Set<() => void>()
    let source: EventSource | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let fallback: ReturnType<typeof setInterval> | undefined
    let pending: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let failures = 0
    const refresh = () => {
      if (stopped || document.visibilityState !== "visible" || pending) return
      pending = setTimeout(() => {
        pending = undefined
        for (const listener of [...callbacks]) listener()
      }, 150)
    }
    const disconnect = () => {
      source?.close(); source = null
      clearTimeout(retry); retry = undefined
      clearInterval(fallback); fallback = undefined
      clearTimeout(pending); pending = undefined
    }
    const connect = () => {
      if (stopped || source || document.visibilityState !== "visible") return
      const current = new EventSource("/api/notifications/events")
      source = current
      current.addEventListener("ready", () => {
        if (source !== current) return
        failures = 0
        clearInterval(fallback); fallback = undefined
        refresh()
      })
      current.addEventListener("change", refresh)
      current.addEventListener("reconnect", () => {
        if (source !== current) return
        current.close(); source = null
        retry = setTimeout(() => { retry = undefined; connect() }, 250)
      })
      current.onerror = () => {
        if (source !== current) return
        current.close(); source = null
        retry = setTimeout(() => { retry = undefined; connect() }, Math.min(30_000, 2000 * 2 ** Math.min(failures++, 4)))
        // Temporary network/proxy failure: don't silently lose notifications.
        // Normal operation has no polling; this slow fallback stops on ready.
        fallback ??= setInterval(refresh, 60_000)
      }
    }
    const visible = () => {
      if (document.visibilityState !== "visible") disconnect()
      else { refresh(); connect() }
    }
    const focus = () => { refresh(); connect() }
    document.addEventListener("visibilitychange", visible)
    window.addEventListener("focus", focus)
    connection = { callbacks, stop: () => {
      stopped = true; disconnect()
      document.removeEventListener("visibilitychange", visible)
      window.removeEventListener("focus", focus)
    } }
    connections.set(organizationId, connection)
    connect()
  }
  connection.callbacks.add(callback)
  const current = connection
  return () => {
    current.callbacks.delete(callback)
    if (!current.callbacks.size) {
      current.stop()
      if (connections.get(organizationId) === current) connections.delete(organizationId)
    }
  }
}
