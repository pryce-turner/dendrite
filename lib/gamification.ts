import type { AppConfig, SeenRecord, StreakState } from "./types";
import { daysBetweenDayKeys, utcDayKey } from "./utils";

export interface LevelInfo {
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  levelStartXp: number;
}

export function levelForXp(xp: number, baseXp: number): LevelInfo {
  const base = Math.max(1, baseXp);
  const safeXp = Math.max(0, Math.floor(xp));
  const level = Math.floor(Math.sqrt(safeXp / base)) + 1;
  const levelStartXp = (level - 1) ** 2 * base;
  const nextLevelXp = level ** 2 * base;
  return {
    level,
    xpIntoLevel: safeXp - levelStartXp,
    xpForNextLevel: nextLevelXp - levelStartXp,
    levelStartXp,
  };
}

export function initialStreak(_config: AppConfig): StreakState {
  return { current: 0, longest: 0, lastActiveDay: null };
}

export function applyStreakActivity(current: StreakState, now: Date, _config: AppConfig): StreakState {
  const day = utcDayKey(now);
  const next: StreakState = { ...current };
  if (!next.lastActiveDay) {
    next.current = 1;
    next.lastActiveDay = day;
    next.longest = Math.max(next.longest, next.current);
    return next;
  }
  const gap = daysBetweenDayKeys(next.lastActiveDay, day);
  if (gap <= 0) return next;
  next.current = gap === 1 ? next.current + 1 : 1;
  next.lastActiveDay = day;
  next.longest = Math.max(next.longest, next.current);
  return next;
}

export function displayStreak(streak: StreakState, now: Date, _config: AppConfig): number {
  if (!streak.lastActiveDay) return 0;
  const gap = daysBetweenDayKeys(streak.lastActiveDay, utcDayKey(now));
  return gap <= 1 ? streak.current : 0;
}

/** A seen/review key is `<noteId>::...`; a bare note id is its own note. */
export function noteIdOfKey(key: string): string {
  const split = key.indexOf("::");
  return split === -1 ? key : key.slice(0, split);
}

export function weakestSeenNotes(input: {
  seen: Record<string, SeenRecord>;
  cards: Record<string, { noteId: string; stability: number; lapses: number; due: string }>;
  limit: number;
}): string[] {
  const stats = new Map<string, { stability: number; lapses: number; lastSeen: string }>();
  // Seen is keyed by card (`<noteId>::card:<hash>`); weakness is per note.
  for (const [key, seen] of Object.entries(input.seen)) {
    const noteId = noteIdOfKey(key);
    const entry = stats.get(noteId);
    if (!entry) stats.set(noteId, { stability: Number.POSITIVE_INFINITY, lapses: 0, lastSeen: seen.lastSeenAt });
    else if (seen.lastSeenAt > entry.lastSeen) entry.lastSeen = seen.lastSeenAt;
  }
  for (const card of Object.values(input.cards)) {
    const entry = stats.get(card.noteId);
    if (!entry) continue;
    entry.stability = Math.min(entry.stability, card.stability);
    entry.lapses += card.lapses;
  }
  return [...stats.entries()]
    .sort(([idA, a], [idB, b]) => {
      if (a.lapses !== b.lapses) return b.lapses - a.lapses;
      if (a.stability !== b.stability) return a.stability - b.stability;
      const last = a.lastSeen.localeCompare(b.lastSeen);
      return last !== 0 ? last : idA.localeCompare(idB);
    })
    .slice(0, Math.max(0, input.limit))
    .map(([id]) => id);
}
