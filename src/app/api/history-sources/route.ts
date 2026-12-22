import { requireAuth, isResponse, err } from "@/lib/api-helpers"
import { getHistoryScope } from "@/lib/history-scope"
import { historySources } from "@/lib/history-sources"

export async function GET() {
  const user = await requireAuth()
  if (isResponse(user)) return user
  if (user.role !== "OWNER" || !(await getHistoryScope(user, true)).allowed) {
    return err("Akses riwayat pemilik diperlukan", 403)
  }
  return Response.json({ organizationId: user.organizationId, userId: user.id, data: await historySources(user) },
    { headers: { "Cache-Control": "private, no-store" } })
}
