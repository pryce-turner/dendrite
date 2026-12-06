import { z } from "zod";
import { apiError, noStore, readJson } from "@/lib/api";
import { answerQuiz, AppError } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  quizId: z.string().min(1),
  questionIndex: z.number().int().min(0),
  // 1 Forgot, 2 Hard, 3 Medium, 4 Easy (FSRS Again/Hard/Good/Easy).
  rating: z.number().int().min(1).max(4),
  elapsedMs: z.number().min(0).optional(),
});

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? "invalid answer");
    return noStore(
      await answerQuiz({
        quizId: parsed.data.quizId,
        questionIndex: parsed.data.questionIndex,
        rating: parsed.data.rating,
        elapsedMs: parsed.data.elapsedMs ?? 0,
      }),
    );
  } catch (error) {
    return apiError(error);
  }
}
