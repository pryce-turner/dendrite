import { apiError, noStore } from "@/lib/api";
import { getGraphView } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    return noStore(getGraphView());
  } catch (error) {
    return apiError(error);
  }
}
