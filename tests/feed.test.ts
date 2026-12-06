import { describe, expect, it } from "vitest";
import { filterFeedCandidates, planFeedPage, rankFeedCandidates } from "../lib/feed";
import { selectQuizQuestions } from "../lib/quiz";
import { questionCardKey } from "../lib/scheduler";
import { createRng } from "../lib/utils";
import { makeCard, makeGraph, makeNote, makeQuestion, makeSeen } from "./helpers";

const now = new Date("2026-11-11T12:00:00.000Z");

describe("feed planning", () => {
  it("inserts a gate after quizEvery ideas and persists it", () => {
    const plan = planFeedPage({ order: ["a", "b", "c", "d", "e", "f"], cursor: 0, resurface: [], seen: {}, limit: 8, quizEvery: 5, servedSinceQuiz: 0, pendingQuiz: false });
    expect(plan.ideaIds).toEqual(["a", "b", "c", "d", "e"]);
    expect(plan.gate).toBe(true);
    expect(plan.cursor).toBe(5);

    const pending = planFeedPage({ order: ["a", "b", "c", "d", "e", "f"], cursor: 5, resurface: [], seen: {}, limit: 8, quizEvery: 5, servedSinceQuiz: 5, pendingQuiz: true });
    expect(pending.ideaIds).toEqual([]);
    expect(pending.locked).toBe(true);
    expect(pending.cursor).toBe(5);
  });

  it("skips seen notes, serves resurfaced notes, and resumes after gate", () => {
    const plan = planFeedPage({ order: ["a", "b", "c"], cursor: 0, resurface: [], seen: { a: makeSeen() }, limit: 5, quizEvery: 5, servedSinceQuiz: 0, pendingQuiz: false });
    expect(plan.ideaIds).toEqual(["b", "c"]);
    expect(plan.exhausted).toBe(true);

    const resurface = planFeedPage({ order: [], cursor: 0, resurface: ["weak"], seen: { weak: makeSeen() }, limit: 1, quizEvery: 5, servedSinceQuiz: 0, pendingQuiz: false });
    expect(resurface.ideaIds).toEqual(["weak"]);

    const resumed = planFeedPage({ order: ["a", "b", "c", "d", "e", "f"], cursor: 5, resurface: [], seen: {}, limit: 8, quizEvery: 5, servedSinceQuiz: 0, pendingQuiz: false });
    expect(resumed.ideaIds).toEqual(["f"]);
  });
});

describe("domain filtering and ordering", () => {
  it("keeps only active, feed-ready domains", () => {
    const filtered = filterFeedCandidates([
      makeNote({ id: "p", domain: "physics" }),
      makeNote({ id: "e", domain: "economics" }),
      makeNote({ id: "hub", domain: "physics", hasKeyPoints: false }),
    ], ["physics", "economics"]);
    expect(filtered.map((note) => note.id)).toEqual(["p", "e"]);
  });

  it("prefers adjacency and puts prerequisites first", () => {
    const candidates = [makeNote({ id: "dependent" }), makeNote({ id: "prereq" }), makeNote({ id: "neighbour" })];
    const graph = makeGraph({
      ids: ["seen", "dependent", "prereq", "neighbour"],
      edges: [
        { from: "seen", to: "dependent", weight: 3, kinds: ["related"] },
        { from: "seen", to: "neighbour", weight: 3, kinds: ["related"] },
      ],
      prereqs: { dependent: ["prereq"] },
    });
    const ids = rankFeedCandidates({ candidates, seen: { seen: makeSeen() }, graph, randomness: 0, rng: createRng("seed") });
    expect(ids.indexOf("prereq")).toBeLessThan(ids.indexOf("dependent"));
    expect(ids.indexOf("neighbour")).toBeLessThan(ids.indexOf("dependent"));
  });
});

describe("quiz selection", () => {
  const candidate = (noteId: string, question = makeQuestion({ prompt: noteId, hash: noteId })) => ({
    key: questionCardKey(noteId, question.hash),
    noteId,
    noteTitle: noteId,
    front: question.prompt,
    back: question.options[question.correctIndex],
    origin: "quiz" as const,
  });

  it("never quizzes unseen notes", () => {
    const result = selectQuizQuestions({ candidates: [candidate("unseen")], seen: {}, cards: {}, now, count: 3 });
    expect(result).toHaveLength(0);
  });

  it("orders due cards by most overdue and fills with recently seen", () => {
    const a = makeQuestion({ prompt: "a", hash: "a" });
    const b = makeQuestion({ prompt: "b", hash: "b" });
    const c = makeQuestion({ prompt: "c", hash: "c" });
    const result = selectQuizQuestions({
      candidates: [candidate("a", a), candidate("b", b), candidate("c", c)],
      seen: { a: makeSeen("2026-11-01T00:00:00.000Z"), b: makeSeen("2026-11-01T00:00:00.000Z"), c: makeSeen("2026-11-10T00:00:00.000Z") },
      cards: {
        [questionCardKey("a", "a")]: makeCard({ noteId: "a", due: "2026-11-09T00:00:00.000Z" }),
        [questionCardKey("b", "b")]: makeCard({ noteId: "b", due: "2026-11-05T00:00:00.000Z" }),
        [questionCardKey("c", "c")]: makeCard({ noteId: "c", due: "2026-12-01T00:00:00.000Z" }),
      },
      now,
      count: 3,
    });
    expect(result.map((item) => item.noteId)).toEqual(["b", "a", "c"]);
  });

  it("returns fewer than requested when fewer are eligible", () => {
    const result = selectQuizQuestions({
      candidates: [candidate("a"), candidate("b"), candidate("unseen")],
      seen: { a: makeSeen(), b: makeSeen() },
      cards: {},
      now,
      count: 3,
    });
    expect(result).toHaveLength(2);
  });
});
