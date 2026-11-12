import { z } from "zod";
import { apiError, noStore, readJson } from "@/lib/api";
import { AppError, getSettingsView, updateSettings } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  activeDomains: z.array(z.string()).optional(),
  quizEvery: z.number().int().min(1).max(50).optional(),
  questionsPerQuiz: z.number().int().min(1).max(10).optional(),
  randomness: z.number().min(0).max(1).optional(),
});

export async function GET() {
  try {
    return noStore(await getSettingsView());
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? "invalid settings");
    return noStore(await updateSettings(parsed.data));
  } catch (error) {
    return apiError(error);
  }
}
