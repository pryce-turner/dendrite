import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../config";
import type { AppConfig, AppState, QuizAnswerRecord, QuizAttempt, QuizQuestionSnapshot } from "../types";

export function emptyState(config: AppConfig, now = new Date()): AppState {
  return {
    version: 1,
    createdAt: now.toISOString(),
    settings: {
      activeDomains: [...config.feed.activeDomains],
      quizEvery: config.feed.quizEvery,
      questionsPerQuiz: config.feed.questionsPerQuiz,
      randomness: config.feed.randomness,
    },
    seen: {},
    cards: {},
    cardEdits: {},
    reviews: [],
    interests: [],
    quiz: { pending: null },
    feed: {
      order: [],
      cursor: 0,
      servedSinceQuiz: 0,
      batch: [],
      resurface: [],
      domainsSignature: "",
      vaultSignature: "",
      lastServedAt: null,
    },
    xp: 0,
    streak: { current: 0, longest: 0, lastActiveDay: null },
  };
}

export function stateFile(): string {
  return path.join(dataDir(), "state.json");
}

function ensureDir(): void {
  fs.mkdirSync(dataDir(), { recursive: true });
}

function normalizeFeed(base: AppState["feed"], parsed: Partial<AppState["feed"]> | undefined): AppState["feed"] {
  const feed = { ...base, ...(parsed ?? {}) };
  if (!Array.isArray(parsed?.batch)) {
    // State from before batches were tracked: the ideas served since the last
    // gate sit just behind the cursor (skipped seen ones make this approximate).
    const count = Math.max(0, Math.min(feed.servedSinceQuiz, feed.cursor));
    feed.batch = feed.order.slice(feed.cursor - count, feed.cursor);
  }
  return feed;
}

interface LegacySnapshot {
  key: string;
  noteId: string;
  noteTitle: string;
  prompt?: string;
  options?: string[];
  correctIndex?: number;
  explanation?: string | null;
  front?: string;
  back?: string;
  origin?: QuizQuestionSnapshot["origin"];
  edited?: boolean;
}

interface LegacyAnswer {
  key: string;
  rating: number;
  recalled?: boolean;
  correct?: boolean;
  answeredAt: string;
  elapsedMs: number;
}

/** A gate pending from the multiple-choice days: show its questions as cards. */
function normalizePending(pending: QuizAttempt | null): QuizAttempt | null {
  if (!pending) return null;
  const questions = (pending.questions as LegacySnapshot[]).map((question): QuizQuestionSnapshot => {
    if (question.front !== undefined && question.back !== undefined) {
      return { ...question, front: question.front, back: question.back, origin: question.origin ?? "card", edited: question.edited ?? false };
    }
    const answer = question.options?.[question.correctIndex ?? 0] ?? "";
    return {
      key: question.key,
      noteId: question.noteId,
      noteTitle: question.noteTitle,
      front: question.prompt ?? "",
      back: question.explanation ? `${answer}\n\n${question.explanation}` : answer,
      origin: "quiz",
      edited: false,
    };
  });
  const answers = (pending.answers as LegacyAnswer[]).map((answer): QuizAnswerRecord => ({
    key: answer.key,
    rating: answer.rating,
    recalled: answer.recalled ?? answer.correct ?? answer.rating > 1,
    answeredAt: answer.answeredAt,
    elapsedMs: answer.elapsedMs,
  }));
  return { ...pending, questions, answers };
}

function normalizeState(parsed: Partial<AppState>, config: AppConfig): AppState {
  const base = emptyState(config);
  return {
    ...base,
    ...parsed,
    settings: { ...base.settings, ...(parsed.settings ?? {}) },
    seen: parsed.seen ?? {},
    cards: parsed.cards ?? {},
    cardEdits: parsed.cardEdits ?? {},
    reviews: parsed.reviews ?? [],
    interests: parsed.interests ?? [],
    quiz: { pending: normalizePending(parsed.quiz?.pending ?? null) },
    feed: normalizeFeed(base.feed, parsed.feed),
    streak: {
      current: parsed.streak?.current ?? base.streak.current,
      longest: parsed.streak?.longest ?? base.streak.longest,
      lastActiveDay: parsed.streak?.lastActiveDay ?? base.streak.lastActiveDay,
    },
  };
}

function writeToDisk(state: AppState): void {
  ensureDir();
  const file = stateFile();
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
}

function loadFromDisk(config: AppConfig): AppState {
  const file = stateFile();
  if (!fs.existsSync(file)) {
    const state = emptyState(config);
    writeToDisk(state);
    return state;
  }
  try {
    return normalizeState(JSON.parse(fs.readFileSync(file, "utf8")) as Partial<AppState>, config);
  } catch {
    try {
      fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {
      // ignore
    }
    const state = emptyState(config);
    writeToDisk(state);
    return state;
  }
}

interface StoreCache {
  key: string;
  state: AppState;
  chain: Promise<unknown>;
}

const globalStore = globalThis as typeof globalThis & { __dendriteStore?: StoreCache };

function cacheKey(): string {
  return `${dataDir()}::${stateFile()}`;
}

function getCache(config: AppConfig): StoreCache {
  const key = cacheKey();
  if (!globalStore.__dendriteStore || globalStore.__dendriteStore.key !== key) {
    globalStore.__dendriteStore = { key, state: loadFromDisk(config), chain: Promise.resolve() };
  }
  return globalStore.__dendriteStore;
}

export function readState(config: AppConfig): AppState {
  return structuredClone(getCache(config).state);
}

export function updateState<T>(
  config: AppConfig,
  mutator: (state: AppState) => T | Promise<T>,
): Promise<{ state: AppState; result: T }> {
  const cache = getCache(config);
  const run = async () => {
    const draft = structuredClone(cache.state);
    const result = await mutator(draft);
    writeToDisk(draft);
    cache.state = draft;
    return { state: structuredClone(draft), result };
  };
  const next = cache.chain.then(run, run);
  cache.chain = next.catch(() => undefined);
  return next;
}

export function resetStoreForTests(): void {
  globalStore.__dendriteStore = undefined;
}
