import { isResponse, requireAuth } from "@/lib/api-helpers"
import { subscribeNotifications } from "@/lib/notification-bus"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const user = await requireAuth()
  if (isResponse(user)) return user
  if (!["OWNER", "SUPERVISOR", "ADMIN_GUDANG"].includes(user.role)) return new Response(null, { status: 403 })

  const encoder = new TextEncoder()
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null
  let closed = false
  let unavailable = false
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let lifetime: ReturnType<typeof setTimeout> | undefined
  let pending: ReturnType<typeof setTimeout> | undefined
  let unsubscribe = () => {}
  const close = () => {
    if (closed) return
    closed = true
    clearInterval(heartbeat); clearTimeout(lifetime); clearTimeout(pending)
    request.signal.removeEventListener("abort", close)
    unsubscribe()
    try { controller?.close() } catch { /* Browser already cancelled. */ }
  }
  const send = (message: string) => {
    if (closed || !controller) return
    try { controller.enqueue(encoder.encode(message)) } catch { close() }
  }
  try {
    unsubscribe = await subscribeNotifications(user.organizationId, {
      change: () => {
        if (closed || pending) return
        pending = setTimeout(() => { pending = undefined; send("event: change\ndata: {}\n\n") }, 150)
      },
      disconnected: () => { unavailable = true; close() },
    })
  } catch {
    return Response.json({ error: "Pembaruan langsung belum tersedia" }, { status: 503, headers: { "Cache-Control": "no-store" } })
  }
  if (unavailable || request.signal.aborted) { unsubscribe(); return new Response(null, { status: 503 }) }
  const stream = new ReadableStream<Uint8Array>({
    start(target) {
      controller = target
      // Reconcile once after subscribing, including after a dropped connection.
      send("retry: 3000\nevent: ready\ndata: {}\n\n")
      // These are connection keepalives only: no SQL queries or data refetch.
      heartbeat = setInterval(() => send(": keepalive\n\n"), 20_000)
      // Hostinger caps HTTP requests at 120s. Reconnect and reauthenticate first.
      lifetime = setTimeout(() => { send("event: reconnect\ndata: {}\n\n"); close() }, 85_000)
      request.signal.addEventListener("abort", close, { once: true })
      if (request.signal.aborted) close()
    },
    cancel() { close() },
  })
  return new Response(stream, { headers: {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-store, no-transform",
    "Content-Encoding": "identity",
    "X-Accel-Buffering": "no",
    "X-Content-Type-Options": "nosniff",
  } })
}
