import { describe, expect, it } from "vitest";
import { loadConfig } from "../lib/config";
import { gradeCard, questionCardKey, ratingForAnswer, RATINGS, retrievability } from "../lib/scheduler";
import { applyStreakActivity, displayStreak, initialStreak, levelForXp, weakestSeenNotes } from "../lib/gamification";
import { makeCard, makeSeen } from "./helpers";

const now = new Date("2026-11-11T12:00:00.000Z");
const config = loadConfig();
const day = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

describe("FSRS wrapper", () => {
  it("creates and updates card records", () => {
    const first = gradeCard({ existing: undefined, noteId: "note", questionKey: "note::hash", rating: RATINGS.Good, now }).record;
    expect(first.reps).toBe(1);
    expect(Date.parse(first.due)).toBeGreaterThan(now.getTime());
    const second = gradeCard({ existing: first, noteId: "note", questionKey: "note::hash", rating: RATINGS.Again, now: new Date(now.getTime() + 86_400_000) }).record;
    expect(second.reps).toBe(2);
    expect(questionCardKey("note", "abc")).toBe("note::abc");
    expect(retrievability(first, now)).toBeCloseTo(1, 3);
  });

  it("maps answers to ratings with optional fast Easy", () => {
    expect(ratingForAnswer({ correct: false, elapsedMs: 100, fastCorrectEasy: true, fastAnswerMs: 8000 })).toBe(RATINGS.Again);
    expect(ratingForAnswer({ correct: true, elapsedMs: 2000, fastCorrectEasy: false, fastAnswerMs: 8000 })).toBe(RATINGS.Good);
    expect(ratingForAnswer({ correct: true, elapsedMs: 2000, fastCorrectEasy: true, fastAnswerMs: 8000 })).toBe(RATINGS.Easy);
  });
});

describe("gamification", () => {
  it("levels with a square-root curve", () => {
    expect(levelForXp(0, 100).level).toBe(1);
    expect(levelForXp(100, 100).level).toBe(2);
    expect(levelForXp(400, 100).level).toBe(3);
  });

  it("increments on consecutive days and resets after a miss", () => {
    let streak = initialStreak(config);
    streak = applyStreakActivity(streak, day("2026-11-10"), config);
    streak = applyStreakActivity(streak, day("2026-11-11"), config);
    expect(streak.current).toBe(2);
    streak = applyStreakActivity(streak, day("2026-11-13"), config);
    expect(streak.current).toBe(1);
    expect(displayStreak(streak, day("2026-11-14"), config)).toBe(1);
    expect(displayStreak(streak, day("2026-11-16"), config)).toBe(0);
  });

  it("prioritises weak items", () => {
    const ids = weakestSeenNotes({
      seen: { a: makeSeen(), b: makeSeen(), c: makeSeen() },
      cards: {
        a: makeCard({ noteId: "a", stability: 5, lapses: 2 }),
        b: makeCard({ noteId: "b", stability: 2, lapses: 0 }),
        c: makeCard({ noteId: "c", stability: 1, lapses: 0 }),
      },
      limit: 3,
    });
    expect(ids).toEqual(["a", "c", "b"]);
  });
});
