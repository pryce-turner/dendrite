import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir, loadConfig } from "./config";
import { filterFeedCandidates, mixCards, planFeedPage, rankFeedCandidates } from "./feed";
import { applyStreakActivity, displayStreak, levelForXp, noteIdOfKey, weakestSeenNotes } from "./gamification";
import { applyEdit, reviewItemsForNote, type ReviewItem } from "./cards";
import { selectQuizQuestions } from "./quiz";
import { gradeCard, previewIntervals, RATINGS, type Grade } from "./scheduler";
import type {
  AppConfig,
  AppState,
  FeedIdea,
  FeedItem,
  FeedRelatedIdea,
  FeedResponse,
  NoteView,
  ParsedNote,
  InterestKind,
  InterestRecord,
  PublicQuizAttempt,
  QuizAttempt,
  QuizQuestionSnapshot,
  Stats,
  VaultIndex,
} from "./types";
import { createRng, utcDayKey } from "./utils";
import { readState, updateState } from "./store";
import { loadVault } from "./vault";

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Snapshot {
  config: AppConfig;
  vault: VaultIndex;
}

export function getSnapshot(): Snapshot {
  return { config: loadConfig(), vault: loadVault() };
}

function activeFeedCandidates(state: AppState, vault: VaultIndex): ParsedNote[] {
  return filterFeedCandidates(vault.feedNotes, state.settings.activeDomains);
}

/** Notes seen in full or in part, keyed by note id, for note-level ranking. */
function seenNotes(state: AppState): AppState["seen"] {
  const result: AppState["seen"] = {};
  for (const [key, record] of Object.entries(state.seen)) result[noteIdOfKey(key)] = record;
  return result;
}

export function noteSeen(state: AppState, noteId: string): boolean {
  if (state.seen[noteId]) return true;
  const prefix = `${noteId}::`;
  return Object.keys(state.seen).some((key) => key.startsWith(prefix));
}

/** Bump to re-mix the unserved part of every stored order on next load. */
const ORDER_VERSION = "mix2";

function orderSignature(vault: VaultIndex): string {
  return `${ORDER_VERSION}:${vault.signature}`;
}

/** Already seen cards first (the planner skips them), then the rest mixed. */
function mixUnseen(keys: string[], state: AppState, vault: VaultIndex, seed: string, previousKey?: string): string[] {
  const mixed = mixCards({
    keys: keys.filter((key) => !state.seen[key]),
    noteIdOf: noteIdOfKey,
    domainOf: (noteId) => vault.byId[noteId]?.domain ?? "",
    prereqs: vault.graph.prereqs,
    rng: createRng(`${seed}:mix`),
    previousNoteId: previousKey ? noteIdOfKey(previousKey) : undefined,
  });
  return [...keys.filter((key) => state.seen[key]), ...mixed];
}

/** Card keys by note rank (prereqs, graph neighbours), each note's in vault
 *  order. Pass through `mixUnseen` before serving. */
function rankIds(candidates: ParsedNote[], state: AppState, vault: VaultIndex, seed: string): string[] {
  const noteIds = rankFeedCandidates({
    candidates,
    seen: seenNotes(state),
    graph: vault.graph,
    randomness: state.settings.randomness,
    rng: createRng(seed),
  });
  return noteIds.flatMap((id) => (vault.byId[id] ? reviewItemsForNote(vault.byId[id]).map((item) => item.key) : []));
}

/** Review item for a feed key, or null when the card no longer exists. */
function itemForKey(vault: VaultIndex, key: string): ReviewItem | null {
  const note = vault.byId[noteIdOfKey(key)];
  if (!note) return null;
  return reviewItemsForNote(note).find((item) => item.key === key) ?? null;
}

/**
 * State from when the feed served whole notes: `seen`, the order, the batch
 * and reuptake held note ids. A seen note's cards were all on screen (as its
 * key points), so each becomes a seen card. Idempotent.
 */
export function migrateNoteLevelState(state: AppState, vault: VaultIndex): boolean {
  let changed = false;
  for (const [key, record] of Object.entries(state.seen)) {
    if (key.includes("::")) continue;
    const note = vault.byId[key];
    if (note) {
      for (const item of reviewItemsForNote(note)) if (!state.seen[item.key]) state.seen[item.key] = { ...record };
    }
    delete state.seen[key];
    changed = true;
  }
  const feed = state.feed;
  if (feed.order.some((id) => !id.includes("::"))) {
    feed.order = [];
    feed.cursor = 0;
    feed.domainsSignature = "";
    changed = true;
  }
  if (feed.batch.some((id) => !id.includes("::"))) {
    feed.batch = feed.batch.filter((id) => id.includes("::"));
    changed = true;
  }
  if (feed.resurface.some((id) => !id.includes("::"))) {
    feed.resurface = feed.resurface.flatMap((id) =>
      id.includes("::") ? [id] : vault.byId[id] ? reviewItemsForNote(vault.byId[id]).map((item) => item.key) : [],
    );
    changed = true;
  }
  return changed;
}

function ensureSettings(state: AppState, config: AppConfig, vault: VaultIndex): boolean {
  let changed = false;
  const available = new Set(vault.domains);
  let active = state.settings.activeDomains.filter((domain) => available.has(domain));
  if (active.length === 0) {
    const configured = config.feed.activeDomains.filter((domain) => available.has(domain));
    active = configured.length > 0 ? configured : [...available];
  }
  if ([...state.settings.activeDomains].sort().join("|") !== [...active].sort().join("|")) {
    state.settings.activeDomains = active;
    changed = true;
  }
  return changed;
}

function ensureFeedOrder(state: AppState, vault: VaultIndex): boolean {
  const activeKey = [...state.settings.activeDomains].sort().join(",");
  const feed = state.feed;
  const candidates = activeFeedCandidates(state, vault);

  if (feed.domainsSignature !== activeKey) {
    const seed = `${state.createdAt}:${activeKey}:${vault.signature}`;
    feed.order = mixUnseen(rankIds(candidates, state, vault, seed), state, vault, seed);
    feed.cursor = 0;
    feed.resurface = [];
    if (!state.quiz.pending) {
      feed.servedSinceQuiz = 0;
      feed.batch = [];
    }
    feed.domainsSignature = activeKey;
    feed.vaultSignature = orderSignature(vault);
    return true;
  }

  if (feed.vaultSignature !== orderSignature(vault)) {
    const validIds = new Set(candidates.flatMap((note) => reviewItemsForNote(note).map((item) => item.key)));
    const filtered: string[] = [];
    let removedBeforeCursor = 0;
    feed.order.forEach((id, index) => {
      if (validIds.has(id)) filtered.push(id);
      else if (index < feed.cursor) removedBeforeCursor += 1;
    });
    feed.cursor = Math.max(0, Math.min(feed.cursor - removedBeforeCursor, filtered.length));
    const inOrder = new Set(filtered);
    const isNew = (key: string) => !inOrder.has(key) && !state.seen[key];
    const additions = candidates.filter((note) => reviewItemsForNote(note).some((item) => isNew(item.key)));
    const seed = `${state.createdAt}:${activeKey}:${vault.signature}:${filtered.length}`;
    const ranked = rankIds(additions, state, vault, seed).filter(isNew);
    // Re-mix everything not served yet, so a new note doesn't land as a block.
    const served = filtered.slice(0, feed.cursor);
    const upcoming = [...filtered.slice(feed.cursor), ...ranked];
    feed.order = [...served, ...mixUnseen(upcoming, state, vault, seed, served.at(-1))];
    feed.vaultSignature = orderSignature(vault);
    return true;
  }

  if (feed.cursor > feed.order.length) {
    feed.cursor = feed.order.length;
    return true;
  }

  // A cursor can reach the end while some served ideas were never expanded.
  // Recycle the order instead of declaring the vault exhausted; the planner
  // skips notes that are actually seen.
  if (
    feed.cursor >= feed.order.length &&
    feed.resurface.length === 0 &&
    !state.quiz.pending &&
    feed.order.some((id) => !state.seen[id])
  ) {
    feed.order = mixUnseen(feed.order, state, vault, `${state.createdAt}:${Object.keys(state.seen).length}`, feed.order.at(-1));
    feed.cursor = 0;
    return true;
  }
  return false;
}

function noteToRelated(note: ParsedNote): FeedRelatedIdea {
  return { id: note.id, title: note.title, label: note.title, domain: note.domain };
}

function buildRelated(note: ParsedNote, vault: VaultIndex): FeedRelatedIdea[] {
  const nodes = new Map(vault.graph.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const result: FeedRelatedIdea[] = [];
  for (const edge of vault.graph.adjacency[note.id] ?? []) {
    if (!edge.kinds.some((kind) => kind === "related" || kind === "body")) continue;
    const otherId = edge.from === note.id ? edge.to : edge.from;
    if (seen.has(otherId)) continue;
    const node = nodes.get(otherId);
    if (!node) continue;
    seen.add(otherId);
    result.push({ id: node.id, title: node.title, label: node.title, domain: node.domain });
    if (result.length >= 6) break;
  }
  return result;
}

function buildPrerequisites(note: ParsedNote, vault: VaultIndex): FeedRelatedIdea[] {
  const nodes = new Map(vault.graph.nodes.map((node) => [node.id, node]));
  return (vault.graph.prereqs[note.id] ?? [])
    .map((id) => nodes.get(id))
    .filter((node): node is NonNullable<typeof node> => Boolean(node))
    .map((node) => ({ id: node.id, title: node.title, label: node.title, domain: node.domain }));
}

export function toFeedIdea(item: ReviewItem, note: ParsedNote, state: AppState, vault: VaultIndex): FeedIdea {
  const card = applyEdit(item, state.cardEdits);
  return {
    id: item.key,
    noteId: note.id,
    noteTitle: note.title,
    domain: note.domain,
    tags: note.tags,
    title: card.front,
    body: card.back,
    origin: item.origin,
    edited: card.edited,
    deepDive: note.deepDive,
    sources: note.sources,
    related: buildRelated(note, vault),
    prerequisites: buildPrerequisites(note, vault),
    seen: Boolean(state.seen[item.key]),
  };
}

export function toNoteView(note: ParsedNote, state: AppState, vault: VaultIndex): NoteView {
  return {
    id: note.id,
    title: note.title,
    domain: note.domain,
    tags: note.tags,
    hook: note.hook,
    isConcept: note.isConcept,
    cards: reviewItemsForNote(note).map((item) => {
      const card = applyEdit(item, state.cardEdits);
      return { key: item.key, front: card.front, back: card.back, edited: card.edited, seen: Boolean(state.seen[item.key]) };
    }),
    deepDive: note.deepDive,
    sources: note.sources,
    related: buildRelated(note, vault),
    prerequisites: buildPrerequisites(note, vault),
    seen: noteSeen(state, note.id),
  };
}

function weakestIdeas(state: AppState, vault: VaultIndex, limit = 5): FeedRelatedIdea[] {
  return weakestSeenNotes({ seen: state.seen, cards: state.cards, limit })
    .map((id) => vault.byId[id])
    .filter((note): note is ParsedNote => Boolean(note))
    .map(noteToRelated);
}

export function computeStats(state: AppState, config: AppConfig, now = new Date()): Stats {
  const level = levelForXp(state.xp, config.gamification.levelBaseXp);
  const nowMs = now.getTime();
  const cards = Object.values(state.cards);
  const masteredNotes = new Set<string>();
  for (const card of cards) if (card.reps >= 3 && card.lapses <= 1) masteredNotes.add(card.noteId);
  // seenCount counts cards: the feed's unit.
  return {
    xp: state.xp,
    level: level.level,
    xpIntoLevel: level.xpIntoLevel,
    xpForNextLevel: level.xpForNextLevel,
    streak: displayStreak(state.streak, now, config),
    longestStreak: state.streak.longest,
    seenCount: Object.keys(state.seen).length,
    masteredCount: masteredNotes.size,
    cardsDue: cards.filter((card) => Date.parse(card.due) <= nowMs).length,
    pendingQuiz: Boolean(state.quiz.pending),
    unsentInterests: state.interests.filter((item) => !item.sentAt).length,
  };
}

function publicQuiz(attempt: QuizAttempt, state: AppState, now: Date): PublicQuizAttempt {
  return {
    id: attempt.id,
    createdAt: attempt.createdAt,
    answeredCount: attempt.answers.length,
    total: attempt.questions.length,
    questions: attempt.questions.map((question, index) => ({
      key: question.key,
      noteId: question.noteId,
      noteTitle: question.noteTitle,
      front: question.front,
      back: question.back,
      origin: question.origin,
      edited: question.edited,
      // Only the card still to be rated needs button labels.
      intervals: index >= attempt.answers.length ? previewIntervals(state.cards[question.key], now) : null,
    })),
  };
}

function buildQuizAttempt(input: {
  state: AppState;
  vault: VaultIndex;
  config: AppConfig;
  now: Date;
}): QuizAttempt | null {
  const candidates: ReviewItem[] = [];
  const activeDomains = new Set(input.state.settings.activeDomains);
  for (const note of input.vault.notes) {
    if (!activeDomains.has(note.domain)) continue;
    candidates.push(...reviewItemsForNote(note).filter((item) => input.state.seen[item.key]));
  }
  const selected = selectQuizQuestions({
    candidates,
    seen: input.state.seen,
    cards: input.state.cards,
    now: input.now,
    count: input.state.settings.questionsPerQuiz,
  });
  if (selected.length === 0) return null;

  const quizId = randomUUID();
  const questions: QuizQuestionSnapshot[] = selected.map((candidate) => applyEdit(candidate, input.state.cardEdits));

  return {
    id: quizId,
    createdAt: input.now.toISOString(),
    questions,
    answers: [],
    xpGained: 0,
    completedAt: null,
  };
}

/**
 * Serve the next page. `resume` is a fresh session (page load, restart): it
 * first re-serves the ideas handed out since the last completed action
 * potential, so a reopened app shows them again above the gate instead of a
 * bare gate — those ideas already count toward it and were likely never read.
 */
export async function getFeedPage(limit: number, options: { resume?: boolean } = {}): Promise<FeedResponse> {
  const { config, vault } = getSnapshot();
  const now = new Date();
  const safeLimit = Math.max(1, Math.min(30, Math.floor(limit || 8)));

  const { result } = await updateState(config, (draft) => {
    ensureSettings(draft, config, vault);
    migrateNoteLevelState(draft, vault);
    ensureFeedOrder(draft, vault);
    const plan = planFeedPage({
      order: draft.feed.order,
      cursor: draft.feed.cursor,
      resurface: draft.feed.resurface,
      seen: draft.seen,
      limit: safeLimit,
      quizEvery: draft.settings.quizEvery,
      servedSinceQuiz: draft.feed.servedSinceQuiz,
      pendingQuiz: Boolean(draft.quiz.pending),
    });

    draft.feed.cursor = plan.cursor;
    draft.feed.resurface = plan.resurface;
    draft.feed.servedSinceQuiz = plan.servedSinceQuiz;

    const items: FeedItem[] = [];
    let locked = false;
    const active = new Set(draft.settings.activeDomains);
    const served = new Set<string>();
    const replay = options.resume ? draft.feed.batch.filter((id) => !plan.ideaIds.includes(id)) : [];
    for (const id of [...replay, ...plan.ideaIds]) {
      const note = vault.byId[noteIdOfKey(id)];
      const item = itemForKey(vault, id);
      if (!note || !item || served.has(id) || !active.has(note.domain)) continue;
      served.add(id);
      items.push({ type: "idea", idea: toFeedIdea(item, note, draft, vault) });
    }
    draft.feed.batch.push(...plan.ideaIds.filter((id) => !draft.feed.batch.includes(id)));
    if (plan.ideaIds.length > 0) draft.feed.lastServedAt = now.toISOString();

    if (plan.gate) {
      locked = true;
      if (!draft.quiz.pending) {
        const attempt = buildQuizAttempt({ state: draft, vault, config, now });
        if (attempt) draft.quiz.pending = attempt;
      }
      if (draft.quiz.pending) {
        items.push({
          type: "quiz",
          locked: true,
          quizId: draft.quiz.pending.id,
          questionCount: draft.quiz.pending.questions.length,
          quiz: publicQuiz(draft.quiz.pending, draft, now),
        });
      } else {
        items.push({
          type: "quiz",
          locked: true,
          quizId: "needs-seen",
          questionCount: 0,
          quiz: null,
          needsQuestions: true,
        });
      }
    }

    if (!locked) {
      const exhaustedAfter = planFeedPage({
        order: draft.feed.order,
        cursor: draft.feed.cursor,
        resurface: draft.feed.resurface,
        seen: draft.seen,
        limit: 1,
        quizEvery: draft.settings.quizEvery,
        servedSinceQuiz: draft.feed.servedSinceQuiz,
        pendingQuiz: Boolean(draft.quiz.pending),
      });
      if (exhaustedAfter.exhausted) {
        items.push({ type: "exhausted", domains: [...draft.settings.activeDomains], weakest: weakestIdeas(draft, vault) });
      }
    }

    return {
      items,
      nextCursor: draft.feed.cursor,
      locked,
      exhausted: items.some((item) => item.type === "exhausted"),
      hasMore: !locked && !items.some((item) => item.type === "exhausted"),
      stats: computeStats(draft, config, now),
      settings: draft.settings,
      domains: vault.domains,
    } satisfies FeedResponse;
  });

  return result;
}

/**
 * Mark a card seen (learning mode). A bare note id marks every card of that
 * note, as when the whole note is opened from a link.
 */
export async function markSeen(id: string): Promise<{ firstTime: boolean; stats: Stats }> {
  const { config, vault } = getSnapshot();
  const note = vault.byId[noteIdOfKey(id)];
  if (!note) throw new AppError(404, "note not found");
  const items = reviewItemsForNote(note);
  const keys = id.includes("::") ? items.filter((item) => item.key === id).map((item) => item.key) : items.map((item) => item.key);
  if (keys.length === 0) throw new AppError(404, "card not found");
  const now = new Date();
  const { state, result } = await updateState(config, (draft) => {
    migrateNoteLevelState(draft, vault);
    let firstTime = false;
    for (const key of keys) {
      const existing = draft.seen[key];
      if (existing) {
        existing.lastSeenAt = now.toISOString();
        existing.seenCount += 1;
      } else {
        draft.seen[key] = { firstSeenAt: now.toISOString(), lastSeenAt: now.toISOString(), seenCount: 1 };
        draft.xp += config.gamification.xpPerIdea;
        firstTime = true;
      }
    }
    if (firstTime) draft.streak = applyStreakActivity(draft.streak, now, config);
    return { firstTime };
  });
  return { firstTime: result.firstTime, stats: computeStats(state, config, now) };
}

export function getNoteView(noteId: string): { note: NoteView; stats: Stats; settings: AppState["settings"] } {
  const { config, vault } = getSnapshot();
  const note = vault.byId[noteId];
  if (!note) throw new AppError(404, "note not found");
  const state = readState(config);
  return { note: toNoteView(note, state, vault), stats: computeStats(state, config), settings: state.settings };
}

export async function startQuiz(): Promise<{ quiz: PublicQuizAttempt; stats: Stats }> {
  const { config, vault } = getSnapshot();
  const now = new Date();
  const { result } = await updateState(config, (draft) => {
    const pending = draft.quiz.pending;
    if (pending && pending.answers.length > 0) {
      return { quiz: publicQuiz(pending, draft, now), stats: computeStats(draft, config, now) };
    }
    if (pending) {
      // The gate is created when its page is served, before the reader has
      // opened any of the ideas above it. Pick the questions now, so they cover
      // what was actually read. Keep the id: the feed already knows it.
      const fresh = buildQuizAttempt({ state: draft, vault, config, now });
      if (fresh) draft.quiz.pending = { ...fresh, id: pending.id, createdAt: pending.createdAt };
      return { quiz: publicQuiz(draft.quiz.pending!, draft, now), stats: computeStats(draft, config, now) };
    }
    if (draft.feed.servedSinceQuiz >= draft.settings.quizEvery) {
      const attempt = buildQuizAttempt({ state: draft, vault, config, now });
      if (!attempt) {
        throw new AppError(409, "No review questions yet. Open one of the ideas above, then start the action potential.");
      }
      draft.quiz.pending = attempt;
      return { quiz: publicQuiz(attempt, draft, now), stats: computeStats(draft, config, now) };
    }
    throw new AppError(409, "no quiz is pending");
  });
  return result;
}

const GRADES: readonly Grade[] = [RATINGS.Again, RATINGS.Hard, RATINGS.Good, RATINGS.Easy];

/** Self-reported recall for the current card: 1 Forgot, 2 Hard, 3 Medium, 4 Easy. */
export async function answerQuiz(input: {
  quizId: string;
  questionIndex: number;
  rating: number;
  elapsedMs: number;
}): Promise<{
  recalled: boolean;
  rating: number;
  xpGained: number;
  answeredCount: number;
  total: number;
  stats: Stats;
  quiz: PublicQuizAttempt;
}> {
  const { config } = getSnapshot();
  const now = new Date();
  const rating = GRADES.find((grade) => grade === input.rating);
  if (rating === undefined) throw new AppError(400, "rating must be 1 (forgot) to 4 (easy)");
  return updateState(config, (draft) => {
    const attempt = draft.quiz.pending;
    if (!attempt || attempt.id !== input.quizId) throw new AppError(409, "this quiz is no longer active");
    const index = Math.floor(input.questionIndex);
    if (index !== attempt.answers.length) throw new AppError(409, "cards must be rated in order");
    const question = attempt.questions[index];
    if (!question) throw new AppError(400, "card index out of range");
    const recalled = rating !== RATINGS.Again;
    const elapsedMs = Math.max(0, Math.min(600_000, Math.floor(input.elapsedMs || 0)));
    const graded = gradeCard({
      existing: draft.cards[question.key],
      noteId: question.noteId,
      questionKey: question.key,
      rating,
      now,
    });
    draft.cards[question.key] = graded.record;
    draft.reviews.push({ questionKey: question.key, noteId: question.noteId, rating, at: now.toISOString() });
    const xpGained = recalled ? config.gamification.xpPerCorrect : 0;
    draft.xp += xpGained;
    attempt.xpGained += xpGained;
    attempt.answers.push({ key: question.key, rating, recalled, answeredAt: now.toISOString(), elapsedMs });
    draft.streak = applyStreakActivity(draft.streak, now, config);
    return {
      recalled,
      rating,
      xpGained,
      answeredCount: attempt.answers.length,
      total: attempt.questions.length,
      stats: computeStats(draft, config, now),
      quiz: publicQuiz(attempt, draft, now),
    };
  }).then(({ result }) => result);
}

/**
 * Save the user's wording for a card. Stored in state, layered over the vault
 * text wherever the card is shown; the vault itself is never written. Empty
 * input is rejected; use resetCardEdit to go back to the vault wording.
 */
export async function editCard(input: { key: string; front: string; back: string }): Promise<{ quiz: PublicQuizAttempt | null }> {
  const { config } = getSnapshot();
  const front = input.front.trim();
  const back = input.back.trim();
  if (!front || !back) throw new AppError(400, "both sides of the card need text");
  if (front.length > 500) throw new AppError(400, "the front is too long (500 characters max)");
  if (back.length > 4000) throw new AppError(400, "the back is too long (4000 characters max)");
  const now = new Date();
  return updateState(config, (draft) => {
    const pending = draft.quiz.pending?.questions.find((question) => question.key === input.key);
    if (!pending && !draft.cards[input.key] && !draft.cardEdits[input.key]) throw new AppError(404, "card not found");
    draft.cardEdits[input.key] = { front, back, editedAt: now.toISOString() };
    if (pending) Object.assign(pending, { front, back, edited: true });
    return { quiz: draft.quiz.pending ? publicQuiz(draft.quiz.pending, draft, now) : null };
  }).then(({ result }) => result);
}

/** Drop the user's edit; the card shows the vault wording again. */
export async function resetCardEdit(key: string): Promise<{ quiz: PublicQuizAttempt | null }> {
  const { config, vault } = getSnapshot();
  const now = new Date();
  return updateState(config, (draft) => {
    delete draft.cardEdits[key];
    const pending = draft.quiz.pending?.questions.find((question) => question.key === key);
    if (pending) {
      const original = vault.byId[pending.noteId] ? reviewItemsForNote(vault.byId[pending.noteId]).find((item) => item.key === key) : undefined;
      if (original) Object.assign(pending, { front: original.front, back: original.back, edited: false });
    }
    return { quiz: draft.quiz.pending ? publicQuiz(draft.quiz.pending, draft, now) : null };
  }).then(({ result }) => result);
}

export async function completeQuiz(input: { quizId: string }): Promise<{
  score: number;
  total: number;
  xpGained: number;
  xpFromAnswers: number;
  completionBonus: number;
  stats: Stats;
}> {
  const { config } = getSnapshot();
  const now = new Date();
  return updateState(config, (draft) => {
    const attempt = draft.quiz.pending;
    if (!attempt || attempt.id !== input.quizId) throw new AppError(409, "this quiz is no longer active");
    if (attempt.answers.length < attempt.questions.length) throw new AppError(400, "answer every question before finishing");
    const score = attempt.answers.filter((answer) => answer.recalled).length;
    const xpFromAnswers = attempt.xpGained;
    const completionBonus = config.gamification.xpPerQuizComplete;
    draft.xp += completionBonus;
    attempt.xpGained += completionBonus;
    attempt.completedAt = now.toISOString();
    draft.quiz.pending = null;
    draft.feed.servedSinceQuiz = 0;
    draft.feed.batch = [];
    draft.streak = applyStreakActivity(draft.streak, now, config);
    return {
      score,
      total: attempt.questions.length,
      xpGained: attempt.xpGained,
      xpFromAnswers,
      completionBonus,
      stats: computeStats(draft, config, now),
    };
  }).then(({ result }) => result);
}

export async function getSettingsView(): Promise<{
  settings: AppState["settings"];
  domains: string[];
  stats: Stats;
  bounds: {
    quizEvery: { min: number; max: number };
    questionsPerQuiz: { min: number; max: number };
    randomness: { min: number; max: number };
  };
}> {
  const { config, vault } = getSnapshot();
  const { result } = await updateState(config, (draft) => {
    ensureSettings(draft, config, vault);
    return {
      settings: draft.settings,
      domains: vault.domains,
      stats: computeStats(draft, config),
      bounds: {
        quizEvery: { min: 1, max: 50 },
        questionsPerQuiz: { min: 1, max: 10 },
        randomness: { min: 0, max: 1 },
      },
    };
  });
  return result;
}

export async function updateSettings(input: {
  activeDomains?: string[];
  quizEvery?: number;
  questionsPerQuiz?: number;
  randomness?: number;
}): Promise<{ settings: AppState["settings"]; stats: Stats; domains: string[] }> {
  const { config, vault } = getSnapshot();
  const available = new Set(vault.domains);
  return updateState(config, (draft) => {
    if (input.activeDomains) {
      const requested = [...new Set(input.activeDomains)].filter((domain) => available.has(domain));
      if (requested.length === 0) throw new AppError(400, "choose at least one available domain");
      draft.settings.activeDomains = requested;
    }
    if (input.quizEvery !== undefined) draft.settings.quizEvery = Math.round(input.quizEvery);
    if (input.questionsPerQuiz !== undefined) draft.settings.questionsPerQuiz = Math.round(input.questionsPerQuiz);
    if (input.randomness !== undefined) draft.settings.randomness = input.randomness;
    draft.feed.order = [];
    draft.feed.cursor = 0;
    draft.feed.resurface = [];
    if (!draft.quiz.pending) {
      draft.feed.servedSinceQuiz = 0;
      draft.feed.batch = [];
    }
    draft.feed.domainsSignature = "";
    return {
      settings: draft.settings,
      stats: computeStats(draft, config),
      domains: vault.domains,
    };
  }).then(({ result }) => result);
}

export async function resurfaceWeakest(limit = 5): Promise<{ resurfaced: FeedRelatedIdea[]; stats: Stats }> {
  const { config, vault } = getSnapshot();
  return updateState(config, (draft) => {
    migrateNoteLevelState(draft, vault);
    const weakest = weakestIdeas(draft, vault, Math.max(1, Math.min(20, limit)));
    draft.feed.resurface = mixCards({
      keys: weakest.flatMap((idea) => (vault.byId[idea.id] ? reviewItemsForNote(vault.byId[idea.id]).map((item) => item.key) : [])),
      noteIdOf: noteIdOfKey,
      prereqs: vault.graph.prereqs,
      rng: Math.random,
    });
    if (!draft.quiz.pending) {
      draft.feed.servedSinceQuiz = 0;
      draft.feed.batch = [];
    }
    return { resurfaced: weakest, stats: computeStats(draft, config) };
  }).then(({ result }) => result);
}


export const SHALLOWER_SIGNAL_TEXT =
  "The reader asked to go shallower: they need a broader, higher-level treatment of this topic — more context and foundations, not more depth.";

export async function createInterest(input: {
  kind: InterestKind;
  noteId: string;
  text?: string;
  title?: string;
}): Promise<{ item: InterestRecord; stats: Stats }> {
  const { config, vault } = getSnapshot();
  const note = vault.byId[input.noteId];
  if (!note) throw new AppError(404, "note not found");
  const text = (input.text ?? "").trim() || (input.kind === "shallower" ? SHALLOWER_SIGNAL_TEXT : "");
  if (!text) throw new AppError(400, "nothing to save");
  if (input.kind !== "highlight" && input.kind !== "card" && input.kind !== "shallower") throw new AppError(400, "invalid interest kind");
  if (input.kind === "highlight" && text.length > 2000) throw new AppError(400, "highlight is too long");
  if (input.kind === "card" && text.length > 4000) throw new AppError(400, "card is too long");
  if (input.kind === "shallower" && text.length > 2000) throw new AppError(400, "shallower signal is too long");
  const title = input.kind === "card" ? (input.title?.trim() || text.split(/\n/)[0].slice(0, 200)) : null;
  if (input.kind === "card" && !title) throw new AppError(400, "card title is required");
  const now = new Date();
  return updateState(config, (draft) => {
    const item: InterestRecord = {
      id: randomUUID(),
      kind: input.kind,
      noteId: note.id,
      noteTitle: note.title,
      domain: note.domain,
      title,
      text,
      createdAt: now.toISOString(),
      sentAt: null,
    };
    draft.interests.unshift(item);
    return { item, stats: computeStats(draft, config, now) };
  }).then(({ result }) => result);
}

/** Highlight id → concept of the vault card Hermes generated from it. */
function cardsByHighlight(vault: VaultIndex): Map<string, string> {
  const map = new Map<string, string>();
  for (const note of vault.notes) {
    for (const card of note.cards) if (card.highlightId) map.set(card.highlightId, card.concept);
  }
  return map;
}

export function listInterests(): { items: InterestRecord[]; unsent: number } {
  const { config, vault } = getSnapshot();
  const state = readState(config);
  const carded = cardsByHighlight(vault);
  return {
    items: [...state.interests]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => ({ ...item, cardConcept: carded.get(item.id) ?? null })),
    unsent: state.interests.filter((item) => !item.sentAt).length,
  };
}

export async function deleteInterest(id: string): Promise<{ stats: Stats }> {
  const { config } = getSnapshot();
  return updateState(config, (draft) => {
    draft.interests = draft.interests.filter((item) => item.id !== id);
    return { stats: computeStats(draft, config) };
  }).then(({ result }) => result);
}

function handoffDir(): string {
  return path.join(dataDir(), "handoff");
}

function handoffMarkdown(items: InterestRecord[], now: Date): string {
  const highlights = items.filter((item) => item.kind === "highlight");
  const cards = items.filter((item) => item.kind === "card");
  const shallowers = items.filter((item) => item.kind === "shallower");
  const lines: string[] = [
    "---",
    "type: dendrite-interest-handoff",
    `created: ${now.toISOString()}`,
    `count: ${items.length}`,
    "---",
    "",
    "# Interests for Hermes",
    "",
    "These are user-authored interest signals. Use them to seed new notes, deep dives,",
    "broader context, or dream connections. They are not facts to copy verbatim.",
    "",
  ];
  const render = (item: InterestRecord) => {
    lines.push(`### ${item.title ?? item.noteTitle}`);
    lines.push(`- note: \`${item.noteId}\` (${item.domain})`);
    lines.push(`- captured: ${item.createdAt}`);
    if (item.kind === "highlight") {
      for (const line of item.text.split(/\n/)) lines.push(`> ${line}`);
    } else {
      lines.push("", item.text);
    }
    lines.push("");
  };
  if (highlights.length > 0) {
    lines.push("## Highlights", "");
    highlights.forEach(render);
  }
  if (cards.length > 0) {
    lines.push("## Cards", "");
    cards.forEach(render);
  }
  if (shallowers.length > 0) {
    lines.push("## Go shallower", "");
    shallowers.forEach(render);
  }
  lines.push("## Suggested use", "");
  lines.push("- Prefer adding new atomic notes or Go deeper sections from these signals.");
  lines.push("- For Go shallower signals, step back: add or enrich broader, higher-level notes (overviews, concept hubs, prerequisites) and link them to the topic.");
  lines.push("- Do not rename existing card concepts or change note ids.");
  lines.push("");
  return lines.join("\n");
}

export async function sendInterests(): Promise<{ count: number; file: string; stats: Stats }> {
  const { config } = getSnapshot();
  const now = new Date();
  return updateState(config, (draft) => {
    const unsent = draft.interests.filter((item) => !item.sentAt);
    if (unsent.length === 0) throw new AppError(400, "no new interests to send");
    const dir = handoffDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    const file = path.join(dir, `interests-${stamp}.md`);
    const temp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(temp, handoffMarkdown(unsent, now), "utf8");
    fs.renameSync(temp, file);
    for (const item of unsent) item.sentAt = now.toISOString();
    return {
      count: unsent.length,
      file: path.relative(dataDir(), file),
      stats: computeStats(draft, config, now),
    };
  }).then(({ result }) => result);
}
export function getGraphView(): {
  nodes: { id: string; title: string; domain: string; isConcept: boolean; seen: boolean; mastery: number; reviews: number }[];
  edges: { from: string; to: string; weight: number }[];
  domains: string[];
  settings: AppState["settings"];
} {
  const { config, vault } = getSnapshot();
  const state = readState(config);
  const reviewsByNote = new Map<string, { total: number; good: number }>();
  for (const review of state.reviews) {
    const entry = reviewsByNote.get(review.noteId) ?? { total: 0, good: 0 };
    entry.total += 1;
    if (review.rating >= RATINGS.Hard) entry.good += 1;
    reviewsByNote.set(review.noteId, entry);
  }
  return {
    nodes: vault.graph.nodes.map((node) => {
      const card = Object.values(state.cards).find((item) => item.noteId === node.id);
      const reviews = reviewsByNote.get(node.id);
      const mastery = reviews && reviews.total > 0 ? reviews.good / reviews.total : card ? Math.min(1, card.reps / 5) : 0;
      return { ...node, seen: noteSeen(state, node.id), mastery: Number(mastery.toFixed(2)), reviews: reviews?.total ?? 0 };
    }),
    edges: vault.graph.edges.map((edge) => ({ from: edge.from, to: edge.to, weight: edge.weight })),
    domains: vault.domains,
    settings: state.settings,
  };
}

export function refreshVault(): { notes: number; domains: string[]; warnings: number } {
  const vault = loadVault(true);
  return { notes: vault.notes.length, domains: vault.domains, warnings: vault.warnings.length };
}

export function todayKey(now = new Date()): string {
  return utcDayKey(now);
}
