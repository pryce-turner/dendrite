import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { answerQuiz, completeQuiz, createInterest, deleteInterest, getFeedPage, listInterests, markSeen, sendInterests, startQuiz } from "../lib/service";
import { resetStoreForTests } from "../lib/store";
import type { PublicQuizQuestion } from "../lib/types";
import { invalidateVaultCache, loadVault } from "../lib/vault";

const tempDirs: string[] = [];
const originalVault = process.env.KNOWLEDGE_VAULT_PATH;
const originalData = process.env.DATA_DIR;

function noteMarkdown(index: number, count: number): string {
  return `---
domain: physics
id: note-${index}
tags: [test]
---

# Test note ${index}

> Hook: A compact hook for note ${index}.

## Key points
- First point for note ${index}.
- Second point for note ${index}.
- Third point for note ${index}.

## Quiz
### Q: Which option is correct for note ${index} Q1?
- [x] Alpha ${index}
- [ ] Beta ${index}
- [ ] Gamma ${index}
Explanation: Alpha is right.

### Q: Which option is correct for note ${index} Q2?
- [x] Delta ${index}
- [ ] Epsilon ${index}
- [ ] Zeta ${index}
Explanation: Delta is right.

### Q: Which option is correct for note ${index} Q3?
- [x] Eta ${index}
- [ ] Theta ${index}
- [ ] Iota ${index}
Explanation: Eta is right.

## Related
- [[Test note ${(index + 1) % count}]]
`;
}

// The fixture's correct option is always Alpha/Delta/Eta for Q1/Q2/Q3, so a
// deliberately wrong answer is any displayed option that isn't that text.
// (Displayed order is shuffled per attempt — picking a fixed index is flaky.)
function wrongOptionIndex(question: PublicQuizQuestion): number {
  const match = /note (\d+) Q(\d)/.exec(question.prompt);
  if (!match) throw new Error(`unexpected fixture prompt: ${question.prompt}`);
  const stem = ["Alpha", "Delta", "Eta"][Number(match[2]) - 1];
  const correct = `${stem} ${match[1]}`;
  return question.options.findIndex((option) => option !== correct);
}

function setupVault(count = 9): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kf-service-"));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, "ideas", "physics"), { recursive: true });
  for (let index = 0; index < count; index++) {
    fs.writeFileSync(path.join(root, "ideas", "physics", `note-${index}.md`), noteMarkdown(index, count), "utf8");
  }
  process.env.KNOWLEDGE_VAULT_PATH = root;
  process.env.DATA_DIR = path.join(root, "data");
  resetStoreForTests();
  invalidateVaultCache();
  return root;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (originalVault === undefined) delete process.env.KNOWLEDGE_VAULT_PATH;
  else process.env.KNOWLEDGE_VAULT_PATH = originalVault;
  if (originalData === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalData;
  resetStoreForTests();
  invalidateVaultCache();
});


describe("interests handoff", () => {
  it("saves highlights and cards, then writes a handoff digest", async () => {
    const root = setupVault(1);
    const created = await createInterest({ kind: "highlight", noteId: "note-0", text: "Entropy is spread, not disorder." });
    expect(created.stats.unsentInterests).toBe(1);
    expect(created.item.noteTitle).toBe("Test note 0");

    await createInterest({ kind: "card", noteId: "note-0", title: "Entropy and markets", text: "Explore the analogy more carefully." });
    expect(listInterests().items).toHaveLength(2);

    const sent = await sendInterests();
    expect(sent.count).toBe(2);
    expect(sent.stats.unsentInterests).toBe(0);
    const file = path.join(root, "data", sent.file);
    expect(fs.existsSync(file)).toBe(true);
    const digest = fs.readFileSync(file, "utf8");
    expect(digest).toContain("Entropy is spread, not disorder.");
    expect(digest).toContain("Entropy and markets");
    expect(digest).toContain("note-0");

    expect(listInterests().unsent).toBe(0);
    const removed = await deleteInterest(created.item.id);
    expect(removed.stats.unsentInterests).toBe(0);
    expect(listInterests().items).toHaveLength(1);
  });

  it("saves go-shallower signals with a default text and hands them off", async () => {
    const root = setupVault(1);
    const created = await createInterest({ kind: "shallower", noteId: "note-0" });
    expect(created.item.kind).toBe("shallower");
    expect(created.item.text).toContain("broader, higher-level");
    expect(created.stats.unsentInterests).toBe(1);

    const sent = await sendInterests();
    expect(sent.count).toBe(1);
    const digest = fs.readFileSync(path.join(root, "data", sent.file), "utf8");
    expect(digest).toContain("## Go shallower");
    expect(digest).toContain("note-0");
    expect(digest).toContain("broader, higher-level");
  });

  it("rejects empty highlights and cards", async () => {
    setupVault(1);
    await expect(createInterest({ kind: "highlight", noteId: "note-0", text: "  " })).rejects.toThrow("nothing to save");
    await expect(createInterest({ kind: "card", noteId: "note-0", title: "Empty" })).rejects.toThrow("nothing to save");
  });
});

describe("vault reloading", () => {
  it("picks up new notes without a restart", () => {
    const root = setupVault(1);
    expect(loadVault().feedNotes).toHaveLength(1);
    fs.writeFileSync(path.join(root, "ideas", "physics", "note-new.md"), noteMarkdown(99, 2).replace("id: note-99", "id: note-new"), "utf8");
    expect(loadVault().feedNotes).toHaveLength(2);
  });
});

describe("feed service", () => {
  it("blocks new posts when no idea has been opened for a checkpoint", async () => {
    setupVault();
    const first = await getFeedPage(8);
    expect(first.locked).toBe(true);
    expect(first.items.filter((item) => item.type === "idea")).toHaveLength(5);
    const gate = first.items.find((item) => item.type === "quiz");
    if (!gate || gate.type !== "quiz") throw new Error("expected a gate");
    expect(gate.quiz).toBeNull();
    expect(gate.questionCount).toBe(0);

    resetStoreForTests();
    const refreshed = await getFeedPage(8);
    expect(refreshed.locked).toBe(true);
    expect(refreshed.items.map((item) => item.type)).toEqual(["quiz"]);

    await expect(startQuiz()).rejects.toMatchObject({ status: 409 });

    await markSeen("note-0");
    const started = await startQuiz();
    expect(started.quiz.total).toBe(3);

    for (let index = 0; index < started.quiz.total; index++) {
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, selectedIndex: 0, elapsedMs: 1200 });
    }
    await completeQuiz({ quizId: started.quiz.id });
    const resumed = await getFeedPage(8);
    expect(resumed.locked).toBe(false);
  });

  it("a fresh session re-serves this round's ideas above the gate", async () => {
    setupVault();
    await markSeen("note-0");
    const first = await getFeedPage(8);
    const firstIdeas = first.items.flatMap((item) => (item.type === "idea" ? [item.idea.id] : []));
    expect(firstIdeas).toHaveLength(5);

    resetStoreForTests();
    const reopened = await getFeedPage(8, { resume: true });
    expect(reopened.locked).toBe(true);
    expect(reopened.items.flatMap((item) => (item.type === "idea" ? [item.idea.id] : []))).toEqual(firstIdeas);
    expect(reopened.items.at(-1)?.type).toBe("quiz");

    // The questions are picked when the action potential starts, so ideas read
    // after the gate was served can be asked about.
    for (const id of firstIdeas) await markSeen(id);
    const started = await startQuiz();
    expect(started.quiz.id).toBe(reopened.items.at(-1)?.type === "quiz" ? (reopened.items.at(-1) as { quizId: string }).quizId : "");
    for (let index = 0; index < started.quiz.total; index++) {
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, selectedIndex: 0, elapsedMs: 1200 });
    }
    await completeQuiz({ quizId: started.quiz.id });

    // Completing clears the round: reopening doesn't bring back its ideas.
    resetStoreForTests();
    const after = await getFeedPage(8, { resume: true });
    const afterIdeas = after.items.flatMap((item) => (item.type === "idea" ? [item.idea.id] : []));
    expect(afterIdeas.some((id) => firstIdeas.includes(id))).toBe(false);
  });

  it("recovers when the cursor is at the end but unseen ideas remain", async () => {
    const root = setupVault(9);
    await markSeen("note-0");
    await getFeedPage(8);
    const statePath = path.join(root, "data", "state.json");
    const state = JSON.parse(fs.readFileSync(statePath, "utf8")) as {
      feed: { cursor: number; order: string[]; servedSinceQuiz: number };
      quiz: { pending: unknown };
    };
    state.feed.cursor = state.feed.order.length;
    state.feed.servedSinceQuiz = 0;
    state.quiz.pending = null;
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
    resetStoreForTests();

    const recovered = await getFeedPage(8);
    expect(recovered.items.filter((item) => item.type === "idea").length).toBeGreaterThan(0);
  });

  it("gates, persists across refresh, and resumes after completion", async () => {
    const root = setupVault();
    await markSeen("note-0");
    const first = await getFeedPage(8);
    expect(first.locked).toBe(true);
    expect(first.items.filter((item) => item.type === "idea")).toHaveLength(5);
    const gate = first.items.find((item) => item.type === "quiz");
    expect(gate && gate.type === "quiz" ? gate.questionCount : 0).toBe(3);

    resetStoreForTests();
    const refreshed = await getFeedPage(8);
    expect(refreshed.locked).toBe(true);
    expect(refreshed.items).toHaveLength(1);
    expect(refreshed.items[0].type).toBe("quiz");

    const started = await startQuiz();
    expect(started.quiz.total).toBe(3);
    for (let index = 0; index < started.quiz.total; index++) {
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, selectedIndex: wrongOptionIndex(started.quiz.questions[index]), elapsedMs: 1200 });
    }
    const summary = await completeQuiz({ quizId: started.quiz.id });
    expect(summary.score).toBe(0);
    const resumed = await getFeedPage(8);
    expect(resumed.locked).toBe(false);
    expect(resumed.items.some((item) => item.type === "idea")).toBe(true);
    const state = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8")) as { cards: Record<string, unknown>; reviews: unknown[] };
    expect(Object.keys(state.cards).length).toBeGreaterThanOrEqual(3);
    expect(state.reviews.length).toBeGreaterThanOrEqual(3);
  });
});
