import { describe, expect, it } from "vitest";
import { filterFeedCandidates, mixCards, planFeedPage, rankFeedCandidates } from "../lib/feed";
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
      makeNote({ id: "hub", domain: "physics", hasCards: false }),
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

describe("card mixing", () => {
  const noteIdOf = (key: string) => key.split("::")[0];
  const cards = (noteId: string, count: number) => Array.from({ length: count }, (_, i) => `${noteId}::${i}`);

  it("never repeats a note back to back and keeps each note's card order", () => {
    const keys = Array.from({ length: 30 }, (_, i) => cards(`n${i}`, 3 + (i % 6))).flat();
    for (let seed = 0; seed < 50; seed++) {
      const mixed = mixCards({ keys, noteIdOf, prereqs: {}, rng: createRng(seed), previousNoteId: "n0" });
      expect([...mixed].sort()).toEqual([...keys].sort());
      const notes = ["n0", ...mixed.map(noteIdOf)];
      expect(notes.some((id, i) => i > 0 && id === notes[i - 1])).toBe(false);
      expect(mixed.filter((key) => noteIdOf(key) === "n5")).toEqual(cards("n5", 8));
    }
  });

  it("interleaves domains in proportion and never runs one past two cards while another waits", () => {
    const domainOf = (noteId: string) => (noteId.startsWith("a") ? "alpha" : "beta");
    // Ranked so every alpha note comes first, as a graph ranking would do.
    const keys = [
      ...Array.from({ length: 20 }, (_, i) => cards(`a${i}`, 6)).flat(),
      ...Array.from({ length: 15 }, (_, i) => cards(`b${i}`, 5)).flat(),
    ];
    for (let seed = 0; seed < 50; seed++) {
      const mixed = mixCards({ keys, noteIdOf, domainOf, prereqs: {}, rng: createRng(seed), previousNoteId: "a0" });
      expect([...mixed].sort()).toEqual([...keys].sort());
      const domains = ["alpha", ...mixed.map((key) => domainOf(noteIdOf(key)))];
      domains.forEach((domain, i) => {
        if (i < 3 || domain !== domains[i - 1] || domain !== domains[i - 2]) return;
        // A third in a row is only allowed once the other domain has run out.
        expect(domains.slice(i).includes(domain === "alpha" ? "beta" : "alpha")).toBe(false);
      });
      const notes = ["a0", ...mixed.map(noteIdOf)];
      expect(notes.some((id, i) => i > 0 && id === notes[i - 1])).toBe(false);
      // Both domains are well represented early, despite alpha ranking first.
      const firstFifty = mixed.slice(0, 50).filter((key) => key.startsWith("b")).length;
      expect(firstFifty).toBeGreaterThan(12);
    }
  });

  it("holds a note back until its prerequisite's cards are out", () => {
    const keys = ["a", "b", "c", "d"].flatMap((id) => cards(id, 2));
    const mixed = mixCards({ keys, noteIdOf, prereqs: { a: ["b"] }, rng: createRng(1) });
    expect(mixed.indexOf("a::0")).toBeGreaterThan(mixed.indexOf("b::0"));
  });

  it("still serves everything when only one note is left or prereqs form a cycle", () => {
    expect(mixCards({ keys: cards("a", 3), noteIdOf, prereqs: {}, rng: createRng(1) })).toEqual(cards("a", 3));
    expect(mixCards({ keys: [...cards("a", 2), ...cards("b", 2)], noteIdOf, prereqs: { a: ["b"], b: ["a"] }, rng: createRng(1) })).toHaveLength(4);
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

  it("draws never-reviewed cards at random instead of alphabetically", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const picks = new Set(Array.from({ length: 40 }, (_, seed) => selectQuizQuestions({
      candidates: ids.map((id) => candidate(id)),
      seen: Object.fromEntries(ids.map((id) => [id, makeSeen()])),
      cards: {},
      now,
      count: 1,
      rng: createRng(seed),
    })[0].noteId));
    expect(picks.size).toBeGreaterThan(3);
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
