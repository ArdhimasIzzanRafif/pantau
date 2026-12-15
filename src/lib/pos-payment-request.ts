import { createHash } from "node:crypto"
import type { Prisma } from "@prisma/client"

type Scope = { organizationId: string; id: string }
type RequestIdentity = { auditId: string; hash: string }

export class PaymentRequestConflict extends Error {}

export function paymentRequestIdentity(key: string | null, body: unknown, organizationId: string): RequestIdentity | null {
  if (!key) return null
  if (!/^[a-zA-Z0-9-]{16,100}$/.test(key)) throw new PaymentRequestConflict("Kunci pembayaran tidak valid")
  return {
    auditId: `pos-request:${createHash("sha256").update(`${organizationId}:${key}`).digest("hex")}`,
    hash: createHash("sha256").update(JSON.stringify(body)).digest("hex"),
  }
}

// Called under the outlet stock-flow lock. The request marker is committed in
// the same transaction as the payment, stock ledger and shift totals.
export async function findPaymentRequestOrder(tx: Prisma.TransactionClient, request: RequestIdentity | null, user: Scope) {
  if (!request) return null
  const marker = await tx.auditLog.findUnique({ where: { id: request.auditId } })
  if (!marker) return null
  const data = marker.after as { requestHash?: string } | null
  if (marker.organizationId !== user.organizationId || marker.userId !== user.id || data?.requestHash !== request.hash || !marker.entityId) {
    throw new PaymentRequestConflict("Permintaan pembayaran sudah digunakan untuk pesanan berbeda. Periksa riwayat pesanan.")
  }
  const order = await tx.pOSOrder.findFirst({
    where: { id: marker.entityId, organizationId: user.organizationId, cashierId: user.id },
    include: {
      items: { include: { modifiers: true } }, payments: true,
      cashier: { select: { id: true, name: true } },
      location: { select: { id: true, name: true, address: true } },
      shift: { select: { id: true, shiftNumber: true } },
    },
  })
  if (!order || order.status !== "PAID") throw new PaymentRequestConflict("Pesanan sebelumnya sudah berubah. Periksa riwayat pesanan.")
  return order
}

export async function recordPaymentRequest(tx: Prisma.TransactionClient, request: RequestIdentity | null, user: Scope, orderId: string) {
  if (!request) return
  await tx.auditLog.create({ data: {
    id: request.auditId, organizationId: user.organizationId, userId: user.id,
    action: "POS_PAYMENT_REQUEST", entity: "POSOrder", entityId: orderId,
    after: { requestHash: request.hash },
  } })
}
