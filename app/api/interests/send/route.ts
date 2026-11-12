import { apiError, noStore } from "@/lib/api";
import { sendInterests } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  try {
    return noStore(await sendInterests());
  } catch (error) {
    return apiError(error);
  }
}
