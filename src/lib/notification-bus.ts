import "server-only"
import { Client } from "pg"

type Subscriber = { change: () => void; disconnected: () => void }
type Bus = {
  client: Client | null
  connecting: Promise<void> | null
  subscribers: Map<string, Set<Subscriber>>
  idle: ReturnType<typeof setTimeout> | null
}
const shared = globalThis as typeof globalThis & { __pantauNotificationBus?: Bus }
const bus = shared.__pantauNotificationBus ??= {
  client: null, connecting: null, subscribers: new Map(), idle: null,
}

function connectionString() {
  const application = process.env.DATABASE_URL
  if (!application) throw new Error("Notification database not configured")
  const direct = process.env.DIRECT_URL || application
  const a = new URL(application), d = new URL(direct)
  // LISTEN requires a session connection, never the transaction-mode pooler.
  // Also prevent a local preview from accidentally listening to production.
  if (d.hostname.includes("-pooler.")
    || a.hostname.replace("-pooler.", ".") !== d.hostname
    || a.pathname !== d.pathname || a.port !== d.port || a.username !== d.username) {
    throw new Error("Notifications require a direct connection to the application database")
  }
  return direct
}

async function ensureConnected() {
  if (bus.connecting) return bus.connecting
  if (bus.client) return
  const client = new Client({ connectionString: connectionString(), connectionTimeoutMillis: 10_000, keepAlive: true })
  bus.client = client
  const disconnected = () => {
    if (bus.client !== client) return
    bus.client = null
    for (const listeners of bus.subscribers.values()) {
      for (const listener of [...listeners]) listener.disconnected()
    }
    void client.end().catch(() => {})
  }
  client.on("error", disconnected)
  client.on("end", disconnected)
  client.on("notification", ({ channel, payload }) => {
    if (channel !== "pantau_notification_changes" || !payload) return
    for (const subscriber of [...(bus.subscribers.get(payload) ?? [])]) subscriber.change()
  })
  bus.connecting = (async () => {
    try {
      await client.connect()
      await client.query("LISTEN pantau_notification_changes")
    } catch (error) {
      disconnected()
      throw error
    } finally { bus.connecting = null }
  })()
  return bus.connecting
}

/** One direct DB listener per server process, shared by all authenticated tabs. */
export async function subscribeNotifications(organizationId: string, subscriber: Subscriber) {
  if (bus.idle) { clearTimeout(bus.idle); bus.idle = null }
  const listeners = bus.subscribers.get(organizationId) ?? new Set<Subscriber>()
  listeners.add(subscriber)
  bus.subscribers.set(organizationId, listeners)
  let subscribed = true
  const unsubscribe = () => {
    if (!subscribed) return
    subscribed = false
    listeners.delete(subscriber)
    if (listeners.size === 0 && bus.subscribers.get(organizationId) === listeners) bus.subscribers.delete(organizationId)
    if (bus.subscribers.size === 0 && !bus.idle) {
      bus.idle = setTimeout(() => {
        bus.idle = null
        if (bus.subscribers.size) return
        const client = bus.client
        bus.client = null
        if (client) void client.end().catch(() => {})
      }, 30_000)
      bus.idle.unref?.()
    }
  }
  try { await ensureConnected() } catch (error) { unsubscribe(); throw error }
  return unsubscribe
}
