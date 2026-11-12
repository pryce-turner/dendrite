import { z } from "zod";
import { apiError, noStore, readJson } from "@/lib/api";
import { resurfaceWeakest } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ limit: z.number().int().min(1).max(20).optional() });

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request).catch(() => ({})));
    return noStore(await resurfaceWeakest(parsed.success ? parsed.data.limit : 5));
  } catch (error) {
    return apiError(error);
  }
}
