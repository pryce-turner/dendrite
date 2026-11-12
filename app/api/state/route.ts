import { loadConfig } from "@/lib/config";
import { apiError, noStore } from "@/lib/api";
import { computeStats, getSnapshot } from "@/lib/service";
import { readState } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const config = loadConfig();
    const state = readState(config);
    const { vault } = getSnapshot();
    return noStore({
      stats: computeStats(state, config),
      settings: state.settings,
      domains: vault.domains,
      pendingQuiz: state.quiz.pending
        ? { quizId: state.quiz.pending.id, total: state.quiz.pending.questions.length, answered: state.quiz.pending.answers.length }
        : null,
      vault: { notes: vault.notes.length, feedReady: vault.feedNotes.length, warnings: vault.warnings.length },
    });
  } catch (error) {
    return apiError(error);
  }
}
