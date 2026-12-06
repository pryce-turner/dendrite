import { z } from "zod";
import { apiError, noStore, readJson } from "@/lib/api";
import { AppError, editCard, resetCardEdit } from "@/lib/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const editSchema = z.object({
  key: z.string().min(1),
  front: z.string(),
  back: z.string(),
});

const resetSchema = z.object({ key: z.string().min(1) });

/** Save your own wording for a card (kept in app state, never in the vault). */
export async function PUT(request: Request) {
  try {
    const parsed = editSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? "invalid card edit");
    return noStore(await editCard(parsed.data));
  } catch (error) {
    return apiError(error);
  }
}

/** Drop your edit and go back to the vault wording. */
export async function DELETE(request: Request) {
  try {
    const parsed = resetSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, parsed.error.issues[0]?.message ?? "invalid card");
    return noStore(await resetCardEdit(parsed.data.key));
  } catch (error) {
    return apiError(error);
  }
}
