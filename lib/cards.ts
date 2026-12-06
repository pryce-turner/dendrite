import { questionCardKey } from "./scheduler";
import type { CardEdit, ParsedNote, ReviewOrigin } from "./types";

/** One reviewable flash card, before the user's edits are applied. */
export interface ReviewItem {
  key: string;
  noteId: string;
  noteTitle: string;
  front: string;
  back: string;
  origin: ReviewOrigin;
}

export function flashCardKey(noteId: string, cardHash: string): string {
  return `${noteId}::card:${cardHash}`;
}

/**
 * A note's review deck. Vault `## Cards` win: once Hermes has written cards for
 * a note, its multiple-choice questions stop being reviewed. Until then each
 * question is shown as a card (front: the prompt, back: the correct answer and
 * explanation) under its original key, so existing review history carries over.
 */
export function reviewItemsForNote(note: ParsedNote): ReviewItem[] {
  if (note.cards.length > 0) {
    return note.cards.map((card) => ({
      key: flashCardKey(note.id, card.hash),
      noteId: note.id,
      noteTitle: note.title,
      front: card.concept,
      back: card.explanation,
      origin: card.highlightId ? "highlight" : "card",
    }));
  }
  return note.questions.map((question) => {
    const answer = question.options[question.correctIndex];
    return {
      key: questionCardKey(note.id, question.hash),
      noteId: note.id,
      noteTitle: note.title,
      front: question.prompt,
      back: question.explanation ? `${answer}\n\n${question.explanation}` : answer,
      origin: "quiz",
    };
  });
}

export function applyEdit<T extends { key: string; front: string; back: string }>(
  item: T,
  edits: Record<string, CardEdit>,
): T & { edited: boolean } {
  const edit = edits[item.key];
  if (!edit) return { ...item, edited: false };
  return { ...item, front: edit.front, back: edit.back, edited: true };
}
