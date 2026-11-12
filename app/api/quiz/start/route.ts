import { apiError, noStore } from "@/lib/api";
import { startQuiz } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  try {
    return noStore(await startQuiz());
  } catch (error) {
    return apiError(error);
  }
}
