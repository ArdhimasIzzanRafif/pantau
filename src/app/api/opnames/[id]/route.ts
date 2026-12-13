import { NextRequest } from "next/server"
import { prisma } from "@/lib/db"
import { requireAuth, isResponse, ok, err } from "@/lib/api-helpers"
import { canAccessLocation } from "@/lib/location-access"
import { getOpnameAccess } from "@/lib/opname-access"
import { getHistoryScope } from "@/lib/history-scope"
import { memberJoinedAt } from "@/lib/membership"
import { attachOpnameActors, opnameActorIds, opnameMembershipScope } from "@/lib/opname-history"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireAuth()
  if (isResponse(user)) return user

  const opnameAccess = await getOpnameAccess(user)
  if (!opnameAccess) return err("Tidak memiliki izin melihat opname", 403)

  const { id } = await params
  const historyScope = await getHistoryScope(user, req.nextUrl.searchParams.get("history") === "1", "LOCATION")
  if (!historyScope.allowed) return err("Tidak memiliki akses ke Riwayat", 403)
  const joinedAt = await memberJoinedAt(user)

  const opname = await prisma.stockOpname.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      ...(historyScope.actorId && { createdById: historyScope.actorId }),
      ...opnameMembershipScope(user.id, joinedAt),
    },
    include: {
      location: true,
      items: { include: { item: true } },
    },
  })
  if (!opname) return err("Opname tidak ditemukan", 404)
  if (!(await canAccessLocation(user, opname.locationId))) return err("Tidak ada akses ke lokasi ini", 403)
  const actors = await prisma.organizationUser.findMany({
    where: { organizationId: user.organizationId, userId: { in: opnameActorIds([opname]) } },
    select: { role: true, user: { select: { id: true, name: true } } },
  })
  return ok(attachOpnameActors([opname], actors)[0])
}
