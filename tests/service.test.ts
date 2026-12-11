import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { answerQuiz, completeQuiz, createInterest, deleteInterest, editCard, getFeedPage, listInterests, markSeen, resetCardEdit, sendInterests, startQuiz } from "../lib/service";
import { resetStoreForTests } from "../lib/store";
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
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, rating: 3, elapsedMs: 1200 });
    }
    await completeQuiz({ quizId: started.quiz.id });
    // The next round serves fresh cards before its own gate.
    const resumed = await getFeedPage(8);
    expect(resumed.items.filter((item) => item.type === "idea")).toHaveLength(5);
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
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, rating: 3, elapsedMs: 1200 });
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
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, rating: 1, elapsedMs: 1200 });
    }
    const summary = await completeQuiz({ quizId: started.quiz.id });
    expect(summary.score).toBe(0);
    const resumed = await getFeedPage(8);
    expect(resumed.items.some((item) => item.type === "idea")).toBe(true);
    const state = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8")) as { cards: Record<string, unknown>; reviews: unknown[] };
    expect(Object.keys(state.cards).length).toBeGreaterThanOrEqual(3);
    expect(state.reviews.length).toBeGreaterThanOrEqual(3);
  });
});

function cardsNoteMarkdown(highlightId: string): string {
  return `---
domain: physics
id: note-0
---

# Test note 0

## Quiz
### Q: Which option is correct for note 0 Q1?
- [x] Alpha 0
- [ ] Beta 0
Explanation: Alpha is right.

## Cards
### Entropy
How many microstates are consistent with a macrostate.

### Free energy
The energy available to do work at constant temperature.
Highlight: ${highlightId}

## Related
- [[Test note 0]]
`;
}

describe("cards in the feed", () => {
  it("serves one card per post, marks cards seen one at a time, and reviews only seen cards", async () => {
    const root = setupVault(1);
    fs.writeFileSync(path.join(root, "ideas", "physics", "note-0.md"), cardsNoteMarkdown("none"), "utf8");
    invalidateVaultCache();
    const page = await getFeedPage(8);
    const ideas = page.items.flatMap((item) => (item.type === "idea" ? [item.idea] : []));
    expect(ideas.map((idea) => idea.title)).toEqual(["Entropy", "Free energy"]);
    expect(ideas[0]).toMatchObject({ noteId: "note-0", noteTitle: "Test note 0", body: "How many microstates are consistent with a macrostate.", seen: false });
    expect(ideas[0].id).toMatch(/^note-0::card:[0-9a-f]{16}$/);

    const first = await markSeen(ideas[0].id);
    expect(first.firstTime).toBe(true);
    expect(first.stats.seenCount).toBe(1);
    const again = await markSeen(ideas[0].id);
    expect(again.firstTime).toBe(false);

    const state = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8")) as { seen: Record<string, unknown> };
    expect(Object.keys(state.seen)).toEqual([ideas[0].id]);
  });

  it("migrates note-level seen state to the note's cards", async () => {
    const root = setupVault(1);
    fs.writeFileSync(path.join(root, "ideas", "physics", "note-0.md"), cardsNoteMarkdown("none"), "utf8");
    invalidateVaultCache();
    fs.mkdirSync(path.join(root, "data"), { recursive: true });
    const seen = { firstSeenAt: "2026-11-10T12:00:00.000Z", lastSeenAt: "2026-11-10T12:00:00.000Z", seenCount: 1 };
    fs.writeFileSync(path.join(root, "data", "state.json"), JSON.stringify({ version: 1, seen: { "note-0": seen }, feed: { order: ["note-0"], cursor: 1, servedSinceQuiz: 0, batch: ["note-0"], resurface: [], domainsSignature: "physics", vaultSignature: "old", lastServedAt: null } }));
    resetStoreForTests();
    const page = await getFeedPage(8);
    expect(page.items.filter((item) => item.type === "idea")).toHaveLength(0);
    expect(page.stats.seenCount).toBe(2);
    const state = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8")) as { seen: Record<string, unknown>; feed: { order: string[]; batch: string[] } };
    expect(Object.keys(state.seen).every((key) => key.startsWith("note-0::card:"))).toBe(true);
    expect(state.feed.order.every((key) => key.startsWith("note-0::card:"))).toBe(true);
    expect(state.feed.batch).toEqual([]);
  });
});

describe("flash cards", () => {
  it("shows legacy questions as cards under their original FSRS key", async () => {
    setupVault();
    await markSeen("note-0");
    await getFeedPage(8);
    const started = await startQuiz();
    const card = started.quiz.questions[0];
    expect(card.origin).toBe("quiz");
    expect(card.key).toMatch(/^note-0::[0-9a-f]{16}$/);
    expect(card.front).toMatch(/^Which option is correct for note 0 Q\d\?$/);
    expect(card.back).toMatch(/^(Alpha|Delta|Eta) 0\n\n\w+ is right\.$/);
    expect(card.intervals).toMatchObject({ again: expect.any(String), easy: expect.any(String) });
  });

  it("prefers vault cards, rates them by recall, and ties highlight cards back to the inbox", async () => {
    const root = setupVault();
    const highlight = await createInterest({ kind: "highlight", noteId: "note-0", text: "free energy" });
    fs.writeFileSync(path.join(root, "ideas", "physics", "note-0.md"), cardsNoteMarkdown(highlight.item.id), "utf8");
    invalidateVaultCache();

    expect(listInterests().items[0].cardConcept).toBe("Free energy");

    await markSeen("note-0");
    await getFeedPage(8);
    const started = await startQuiz();
    // Only note-0 is seen and its two vault cards replace its question.
    expect(started.quiz.questions.map((question) => question.front).sort()).toEqual(["Entropy", "Free energy"]);
    expect(started.quiz.questions.find((question) => question.front === "Free energy")?.origin).toBe("highlight");
    expect(started.quiz.questions.every((question) => question.key.startsWith("note-0::card:"))).toBe(true);

    await expect(answerQuiz({ quizId: started.quiz.id, questionIndex: 0, rating: 5, elapsedMs: 0 })).rejects.toMatchObject({ status: 400 });
    const forgot = await answerQuiz({ quizId: started.quiz.id, questionIndex: 0, rating: 1, elapsedMs: 900 });
    expect(forgot).toMatchObject({ recalled: false, xpGained: 0 });
    const easy = await answerQuiz({ quizId: started.quiz.id, questionIndex: 1, rating: 4, elapsedMs: 900 });
    expect(easy.recalled).toBe(true);
    expect(easy.xpGained).toBeGreaterThan(0);
    const summary = await completeQuiz({ quizId: started.quiz.id });
    expect(summary).toMatchObject({ score: 1, total: 2 });

    const state = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8")) as {
      reviews: { rating: number }[];
      cards: Record<string, { lapses: number; reps: number }>;
    };
    expect(state.reviews.map((review) => review.rating)).toEqual([1, 4]);
    expect(Object.keys(state.cards)).toHaveLength(2);
  });

  it("layers edits over the vault text without touching the vault, and can restore", async () => {
    const root = setupVault();
    const notePath = path.join(root, "ideas", "physics", "note-0.md");
    fs.writeFileSync(notePath, cardsNoteMarkdown("none"), "utf8");
    invalidateVaultCache();
    const before = fs.readFileSync(notePath, "utf8");

    await markSeen("note-0");
    await getFeedPage(8);
    const started = await startQuiz();
    const target = started.quiz.questions[0];
    await expect(editCard({ key: target.key, front: " ", back: "x" })).rejects.toMatchObject({ status: 400 });
    const edited = await editCard({ key: target.key, front: "My concept", back: "My explanation" });
    expect(edited.quiz?.questions[0]).toMatchObject({ front: "My concept", back: "My explanation", edited: true });
    expect(fs.readFileSync(notePath, "utf8")).toBe(before);

    // The edit sticks to the card in later action potentials too.
    for (let index = 0; index < started.quiz.total; index++) {
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, rating: 3, elapsedMs: 500 });
    }
    await completeQuiz({ quizId: started.quiz.id });
    resetStoreForTests();
    const state = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8")) as { cardEdits: Record<string, { front: string }> };
    expect(state.cardEdits[target.key].front).toBe("My concept");

    const restoredState = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8"));
    restoredState.feed.servedSinceQuiz = 99;
    fs.writeFileSync(path.join(root, "data", "state.json"), JSON.stringify(restoredState));
    resetStoreForTests();
    const again = await startQuiz();
    const same = again.quiz.questions.find((question) => question.key === target.key);
    expect(same).toMatchObject({ front: "My concept", edited: true });
    const restored = await resetCardEdit(target.key);
    expect(restored.quiz?.questions.find((question) => question.key === target.key)).toMatchObject({ front: target.front, edited: false });
  });

  it("migrates a multiple-choice gate left pending in old state", async () => {
    const root = setupVault();
    await markSeen("note-0");
    await getFeedPage(8);
    const statePath = path.join(root, "data", "state.json");
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    state.quiz.pending = {
      id: "legacy",
      createdAt: "2026-12-01T00:00:00.000Z",
      questions: [
        { key: "note-0::abc", noteId: "note-0", noteTitle: "Test note 0", prompt: "Old prompt?", options: ["Wrong", "Right"], correctIndex: 1, explanation: "Because.", optionOrder: [1, 0] },
        { key: "note-0::def", noteId: "note-0", noteTitle: "Test note 0", prompt: "Second?", options: ["A", "B"], correctIndex: 0, explanation: null, optionOrder: [0, 1] },
      ],
      answers: [{ key: "note-0::abc", selectedIndex: 0, correct: true, rating: 3, answeredAt: "2026-12-01T00:00:01.000Z", elapsedMs: 100 }],
      xpGained: 10,
      completedAt: null,
    };
    fs.writeFileSync(statePath, JSON.stringify(state));
    delete state.cardEdits;
    resetStoreForTests();

    const resumed = await startQuiz();
    expect(resumed.quiz.id).toBe("legacy");
    expect(resumed.quiz.answeredCount).toBe(1);
    expect(resumed.quiz.questions[0]).toMatchObject({ front: "Old prompt?", back: "Right\n\nBecause.", origin: "quiz" });
    expect(resumed.quiz.questions[1]).toMatchObject({ front: "Second?", back: "A" });
    await answerQuiz({ quizId: "legacy", questionIndex: 1, rating: 2, elapsedMs: 100 });
    const summary = await completeQuiz({ quizId: "legacy" });
    expect(summary.score).toBe(2);
  });
});
