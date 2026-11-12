import { apiError, noStore } from "@/lib/api";
import { getNoteView } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return noStore(getNoteView(decodeURIComponent(id)));
  } catch (error) {
    return apiError(error);
  }
}
