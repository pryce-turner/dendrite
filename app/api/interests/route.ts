import { z } from "zod";
import { apiError, noStore, readJson } from "@/lib/api";
import { AppError, createInterest, listInterests } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({
  kind: z.enum(["highlight", "card", "shallower"]),
  noteId: z.string().min(1),
  text: z.string().optional(),
  title: z.string().optional(),
});

export async function GET() {
  try {
    return noStore(listInterests());
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? "invalid interest");
    return noStore(await createInterest(parsed.data));
  } catch (error) {
    return apiError(error);
  }
}
