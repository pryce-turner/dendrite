import { apiError, noStore } from "@/lib/api";
import { refreshVault } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  try {
    return noStore(refreshVault());
  } catch (error) {
    return apiError(error);
  }
}
