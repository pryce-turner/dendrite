import type { ReviewItem } from "./cards";
import type { CardRecord, SeenRecord } from "./types";
import { retrievability } from "./scheduler";

export type QuizCandidate = ReviewItem;

export interface QuizSelectionInput {
  candidates: QuizCandidate[];
  seen: Record<string, SeenRecord>;
  cards: Record<string, CardRecord>;
  now: Date;
  count: number;
  /** Breaks ties, e.g. between cards that were never reviewed. */
  rng?: () => number;
}

interface Decorated {
  candidate: QuizCandidate;
  key: string;
  card: CardRecord | undefined;
  dueMs: number;
  due: boolean;
  stability: number;
  retrievability: number;
  lastSeenMs: number;
  tie: number;
}

function decorate(input: QuizSelectionInput): Decorated[] {
  const nowMs = input.now.getTime();
  const rng = input.rng ?? Math.random;
  return input.candidates
    .filter((candidate) => Boolean(input.seen[candidate.key] ?? input.seen[candidate.noteId]))
    .map((candidate) => {
      const key = candidate.key;
      const card = input.cards[key];
      const dueMs = card ? Date.parse(card.due) : 0;
      return {
        candidate,
        key,
        card,
        dueMs,
        due: !card || dueMs <= nowMs,
        stability: card?.stability ?? 0,
        retrievability: retrievability(card, input.now),
        lastSeenMs: Date.parse((input.seen[candidate.key] ?? input.seen[candidate.noteId])?.lastSeenAt ?? "1970-01-01"),
        tie: rng(),
      };
    });
}

function compareDue(a: Decorated, b: Decorated): number {
  if (a.dueMs !== b.dueMs) return a.dueMs - b.dueMs;
  if (a.stability !== b.stability) return a.stability - b.stability;
  if (a.retrievability !== b.retrievability) return a.retrievability - b.retrievability;
  return a.tie - b.tie || a.key.localeCompare(b.key);
}

function compareFill(a: Decorated, b: Decorated): number {
  if (a.lastSeenMs !== b.lastSeenMs) return b.lastSeenMs - a.lastSeenMs;
  if (a.stability !== b.stability) return a.stability - b.stability;
  if (a.dueMs !== b.dueMs) return a.dueMs - b.dueMs;
  return a.tie - b.tie || a.key.localeCompare(b.key);
}

export function selectQuizQuestions(input: QuizSelectionInput): QuizCandidate[] {
  const count = Math.max(0, Math.floor(input.count));
  if (count === 0) return [];
  const decorated = decorate(input).sort(compareDue);
  const duePool = decorated.filter((item) => item.due);
  const fillPool = decorated.filter((item) => !item.due).sort(compareFill);
  const merged = [...duePool, ...fillPool];
  const chosen: Decorated[] = [];
  const chosenKeys = new Set<string>();
  const usedNotes = new Set<string>();
  for (const item of merged) {
    if (chosen.length >= count) break;
    if (usedNotes.has(item.candidate.noteId)) continue;
    usedNotes.add(item.candidate.noteId);
    chosenKeys.add(item.key);
    chosen.push(item);
  }
  for (const item of merged) {
    if (chosen.length >= count) break;
    if (chosenKeys.has(item.key)) continue;
    chosenKeys.add(item.key);
    chosen.push(item);
  }
  return chosen.map((item) => item.candidate);
}
