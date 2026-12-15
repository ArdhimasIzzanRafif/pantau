import assert from "node:assert/strict"
import test from "node:test"
import type { Prisma } from "@prisma/client"
import { paymentRequestIdentity, findPaymentRequestOrder, recordPaymentRequest, PaymentRequestConflict } from "../src/lib/pos-payment-request"

const user = { organizationId: "business", id: "cashier" }
const key = "46070dce-3a9d-454c-b682-646a11c2db1b"
test("a repeated payment returns its original paid order; another request can buy identical items", async () => {
  let marker: Record<string, unknown> | null = null
  const order = { id: "original", status: "PAID" }
  const tx = {
    auditLog: { findUnique: async () => marker, create: async ({ data }: { data: Record<string, unknown> }) => { marker = data } },
    pOSOrder: { findFirst: async () => order },
  } as unknown as Prisma.TransactionClient
  const request = paymentRequestIdentity(key, { items: [{ qty: 2 }], payment: "QRIS" }, user.organizationId)!
  assert.equal(await findPaymentRequestOrder(tx, request, user), null)
  await recordPaymentRequest(tx, request, user, order.id)
  assert.equal(await findPaymentRequestOrder(tx, request, user), order)
  assert.notEqual(paymentRequestIdentity(`${key}b`, { items: [{ qty: 2 }], payment: "QRIS" }, user.organizationId)!.auditId, request.auditId)
  await assert.rejects(findPaymentRequestOrder(tx, { ...request, hash: "different" }, user), PaymentRequestConflict)
  await assert.rejects(findPaymentRequestOrder(tx, request, { ...user, id: "other-cashier" }), PaymentRequestConflict)
  order.status = "VOID"
  await assert.rejects(findPaymentRequestOrder(tx, request, user), PaymentRequestConflict)
})

test("unkeyed legacy requests remain supported and malformed keys are rejected", () => {
  assert.equal(paymentRequestIdentity(null, {}, user.organizationId), null)
  assert.throws(() => paymentRequestIdentity("short", {}, user.organizationId), PaymentRequestConflict)
  assert.notEqual(paymentRequestIdentity(key, {}, "other-business")!.auditId, paymentRequestIdentity(key, {}, user.organizationId)!.auditId)
})
