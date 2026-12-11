import { z } from "zod";
import { apiError, noStore, readJson } from "@/lib/api";
import { AppError, markSeen } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// `noteId` is a card key (`<noteId>::card:<hash>`) or a bare note id, which
// marks every card of that note.
const bodySchema = z.object({ noteId: z.string().min(1) });

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, "noteId is required");
    return noStore(await markSeen(parsed.data.noteId));
  } catch (error) {
    return apiError(error);
  }
}
