import type { Prisma } from "@prisma/client"

// Members see new/unfinished work and historical opnames explicitly assigned
// to them. Organization and outlet restrictions remain in the caller's query.
export function opnameMembershipScope(userId: string, joinedAt?: Date): Prisma.StockOpnameWhereInput {
  return joinedAt ? { OR: [
    { createdAt: { gte: joinedAt } },
    { status: { in: ["DRAFT", "SUBMITTED"] } },
    { createdById: userId },
    { reviewedById: userId },
  ] } : {}
}

type OpnameActors = { createdById: string | null; reviewedById: string | null }
type Member = { role: string; user: { id: string; name: string | null } }

export function opnameActorIds(opnames: OpnameActors[]) {
  return [...new Set(opnames.flatMap(o => [o.createdById, o.reviewedById]).filter((id): id is string => !!id))]
}

export function attachOpnameActors<T extends OpnameActors>(opnames: T[], members: Member[]) {
  const actors = new Map(members.map(m => [m.user.id, { ...m.user, role: m.role }]))
  return opnames.map(o => ({ ...o,
    createdBy: o.createdById ? actors.get(o.createdById) ?? null : null,
    reviewedBy: o.reviewedById ? actors.get(o.reviewedById) ?? null : null,
  }))
}
