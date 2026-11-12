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

export function ratingForAnswer(input: {
  correct: boolean;
  elapsedMs: number;
  fastCorrectEasy: boolean;
  fastAnswerMs: number;
}): Grade {
  if (!input.correct) return Rating.Again;
  if (input.fastCorrectEasy && input.elapsedMs <= input.fastAnswerMs) return Rating.Easy;
  return Rating.Good;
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
