import { describe, expect, it } from "vitest";
import { loadConfig } from "../lib/config";
import { gradeCard, previewIntervals, questionCardKey, RATINGS, retrievability } from "../lib/scheduler";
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

  it("previews the next interval for each rating, shortest for Forgot", () => {
    const fresh = previewIntervals(undefined, now);
    expect(fresh.again).toMatch(/^\d+m$/);
    const reviewed = gradeCard({ existing: undefined, noteId: "note", questionKey: "note::hash", rating: RATINGS.Good, now }).record;
    const later = new Date(Date.parse(reviewed.due));
    const intervals = previewIntervals(reviewed, later);
    const toMinutes = (label: string) => {
      const value = parseFloat(label);
      const unit = label.replace(/[\d.]/g, "");
      return value * ({ m: 1, h: 60, d: 1440, mo: 43_800, y: 525_600 }[unit] ?? NaN);
    };
    const ordered = [intervals.again, intervals.hard, intervals.good, intervals.easy].map(toMinutes);
    expect(ordered.every((value) => Number.isFinite(value))).toBe(true);
    expect([...ordered].sort((a, b) => a - b)).toEqual(ordered);
    expect(ordered[3]).toBeGreaterThan(ordered[0]);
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
