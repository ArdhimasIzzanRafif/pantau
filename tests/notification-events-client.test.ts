import assert from "node:assert/strict"
import test from "node:test"
import { subscribeNotificationEvents } from "../src/lib/notification-events-client"

test("satu koneksi dibagi, diam tanpa polling, perubahan digabung, dan tab tersembunyi ditutup", context => {
  context.mock.timers.enable({ apis: ["setTimeout", "setInterval"] })
  const windowMock = new EventTarget()
  const documentMock = Object.assign(new EventTarget(), { visibilityState: "visible" })
  const sources: FakeSource[] = []
  class FakeSource extends EventTarget {
    closed = false
    onerror: (() => void) | null = null
    constructor(public url: string) { super(); sources.push(this) }
    close() { this.closed = true }
    send(name: string) { this.dispatchEvent(new Event(name)) }
  }
  const originals = new Map<string, PropertyDescriptor | undefined>()
  for (const [key, value] of Object.entries({ window: windowMock, document: documentMock, EventSource: FakeSource })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value, configurable: true })
  }
  let a = 0, b = 0
  const stopA = subscribeNotificationEvents("organization-a", () => a++)
  const stopB = subscribeNotificationEvents("organization-a", () => b++)
  try {
    assert.equal(sources.length, 1)
    assert.equal(sources[0].url, "/api/notifications/events")
    sources[0].send("ready")
    context.mock.timers.tick(200)
    assert.deepEqual([a, b], [1, 1])
    context.mock.timers.tick(20_000)
    assert.deepEqual([a, b], [1, 1], "idle connection never polls data every 3–5 seconds")
    sources[0].send("change"); sources[0].send("change")
    context.mock.timers.tick(200)
    assert.deepEqual([a, b], [2, 2])
    documentMock.visibilityState = "hidden"
    documentMock.dispatchEvent(new Event("visibilitychange"))
    assert.equal(sources[0].closed, true)
    context.mock.timers.tick(60_000)
    assert.deepEqual([a, b], [2, 2])
    documentMock.visibilityState = "visible"
    documentMock.dispatchEvent(new Event("visibilitychange"))
    assert.equal(sources.length, 2)
    sources[1].send("ready")
    context.mock.timers.tick(200)
    assert.deepEqual([a, b], [3, 3])
    sources[1].send("reconnect")
    context.mock.timers.tick(250)
    assert.equal(sources.length, 3)
    sources[2].send("ready")
    context.mock.timers.tick(200)
    assert.deepEqual([a, b], [4, 4])
    sources[2].onerror?.()
    context.mock.timers.tick(2000)
    assert.equal(sources.length, 4)
    context.mock.timers.tick(5000)
    assert.deepEqual([a, b], [4, 4], "network errors do not restore 3–5 second data polling")
    context.mock.timers.tick(53_000)
    context.mock.timers.tick(200)
    assert.deepEqual([a, b], [5, 5], "slow fallback covers a temporarily broken stream")
    sources[3].send("ready")
    context.mock.timers.tick(200)
    assert.deepEqual([a, b], [6, 6])
    context.mock.timers.tick(65_000)
    assert.deepEqual([a, b], [6, 6], "fallback stops after streaming recovers")
    stopA()
    sources[3].send("change")
    context.mock.timers.tick(200)
    assert.deepEqual([a, b], [6, 7])
    stopB()
    assert.equal(sources[3].closed, true)
    context.mock.timers.tick(120_000)
    assert.equal(sources.length, 4)
  } finally {
    stopA(); stopB()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
    context.mock.timers.reset()
  }
})
