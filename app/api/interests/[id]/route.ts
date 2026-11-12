import { apiError, noStore } from "@/lib/api";
import { deleteInterest } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return noStore(await deleteInterest(decodeURIComponent(id)));
  } catch (error) {
    return apiError(error);
  }
}
