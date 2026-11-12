import { z } from "zod";
import { apiError, noStore, readJson } from "@/lib/api";
import { AppError, completeQuiz } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ quizId: z.string().min(1) });

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, "quizId is required");
    return noStore(await completeQuiz(parsed.data));
  } catch (error) {
    return apiError(error);
  }
}
