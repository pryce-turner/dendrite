import { createEmptyCard, fsrs, Rating, State, type Card, type Grade, type RecordLogItem } from "ts-fsrs";
import type { CardRecord } from "./types";

const scheduler = fsrs({ enable_fuzz: false });

export function cardRecordToCard(record: CardRecord): Card {
  return {
    due: new Date(record.due),
    stability: record.stability,
    difficulty: record.difficulty,
    elapsed_days: record.elapsedDays,
    scheduled_days: record.scheduledDays,
    learning_steps: record.learningSteps,
    reps: record.reps,
    lapses: record.lapses,
    state: record.state as State,
    last_review: record.lastReview ? new Date(record.lastReview) : undefined,
  };
}

export function cardToRecord(card: Card, noteId: string, questionKey: string): CardRecord {
  return {
    noteId,
    questionKey,
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReview: card.last_review ? card.last_review.toISOString() : null,
  };
}

export function questionCardKey(noteId: string, questionHash: string): string {
  return `${noteId}::${questionHash}`;
}

export function gradeCard(input: {
  existing: CardRecord | undefined;
  noteId: string;
  questionKey: string;
  rating: Grade;
  now: Date;
}): { record: CardRecord; log: RecordLogItem["log"] } {
  const card = input.existing ? cardRecordToCard(input.existing) : createEmptyCard(input.now);
  const result = scheduler.next(card, input.now, input.rating);
  return { record: cardToRecord(result.card, input.noteId, input.questionKey), log: result.log };
}

function formatInterval(from: Date, due: Date): string {
  const minutes = Math.max(1, Math.round((due.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 31) return `${days}d`;
  const months = days / 30.4;
  if (months < 12) return `${Number(months.toFixed(months < 10 ? 1 : 0))}mo`;
  return `${Number((days / 365).toFixed(1))}y`;
}

/** What each rating would schedule next, for the Anki-style button labels. */
export function previewIntervals(existing: CardRecord | undefined, now: Date): { again: string; hard: string; good: string; easy: string } {
  const card = existing ? cardRecordToCard(existing) : createEmptyCard(now);
  const preview = scheduler.repeat(card, now);
  return {
    again: formatInterval(now, preview[Rating.Again].card.due),
    hard: formatInterval(now, preview[Rating.Hard].card.due),
    good: formatInterval(now, preview[Rating.Good].card.due),
    easy: formatInterval(now, preview[Rating.Easy].card.due),
  };
}

export function retrievability(record: CardRecord | undefined, now: Date): number {
  if (!record) return 0;
  const last = record.lastReview ? Date.parse(record.lastReview) : Date.parse(record.due);
  const elapsedDays = Math.max(0, (now.getTime() - last) / 86_400_000);
  if (record.stability <= 0) return 0;
  return Math.exp(-elapsedDays / record.stability);
}

export function isDue(record: CardRecord | undefined, now: Date): boolean {
  if (!record) return true;
  return Date.parse(record.due) <= now.getTime();
}

export const RATINGS = { Again: Rating.Again, Hard: Rating.Hard, Good: Rating.Good, Easy: Rating.Easy } as const;
export type { Grade };
