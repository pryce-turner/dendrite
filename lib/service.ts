import { randomUUID } from "node:crypto";
import { loadConfig } from "./config";
import { filterFeedCandidates, planFeedPage, rankFeedCandidates } from "./feed";
import { applyStreakActivity, displayStreak, levelForXp, weakestSeenNotes } from "./gamification";
import { selectQuizQuestions, type QuizCandidate } from "./quiz";
import { gradeCard, questionCardKey, ratingForAnswer } from "./scheduler";
import type {
  AppConfig,
  AppState,
  FeedIdea,
  FeedItem,
  FeedRelatedIdea,
  FeedResponse,
  ParsedNote,
  PublicQuizAttempt,
  QuizAttempt,
  QuizQuestionSnapshot,
  Stats,
  VaultIndex,
} from "./types";
import { createRng, shuffleInPlace, utcDayKey } from "./utils";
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

function rankIds(candidates: ParsedNote[], state: AppState, vault: VaultIndex, seed: string): string[] {
  return rankFeedCandidates({
    candidates,
    seen: state.seen,
    graph: vault.graph,
    randomness: state.settings.randomness,
    rng: createRng(seed),
  });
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
    feed.order = rankIds(candidates, state, vault, `${state.createdAt}:${activeKey}:${vault.signature}`);
    feed.cursor = 0;
    feed.resurface = [];
    if (!state.quiz.pending) feed.servedSinceQuiz = 0;
    feed.domainsSignature = activeKey;
    feed.vaultSignature = vault.signature;
    return true;
  }

  if (feed.vaultSignature !== vault.signature) {
    const validIds = new Set(candidates.map((note) => note.id));
    const filtered: string[] = [];
    let removedBeforeCursor = 0;
    feed.order.forEach((id, index) => {
      if (validIds.has(id)) filtered.push(id);
      else if (index < feed.cursor) removedBeforeCursor += 1;
    });
    feed.cursor = Math.max(0, Math.min(feed.cursor - removedBeforeCursor, filtered.length));
    const inOrder = new Set(filtered);
    const additions = candidates.filter((note) => !inOrder.has(note.id) && !state.seen[note.id]);
    const ranked = rankIds(additions, state, vault, `${state.createdAt}:${activeKey}:${vault.signature}:${filtered.length}`);
    feed.order = [...filtered, ...ranked];
    feed.vaultSignature = vault.signature;
    return true;
  }

  if (feed.cursor > feed.order.length) {
    feed.cursor = feed.order.length;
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

export function toFeedIdea(note: ParsedNote, state: AppState, vault: VaultIndex): FeedIdea {
  return {
    id: note.id,
    title: note.title,
    domain: note.domain,
    tags: note.tags,
    hook: note.hook,
    keyPoints: note.keyPoints,
    deepDive: note.deepDive,
    sources: note.sources,
    related: buildRelated(note, vault),
    prerequisites: buildPrerequisites(note, vault),
    seen: Boolean(state.seen[note.id]),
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
  };
}

function publicQuiz(attempt: QuizAttempt): PublicQuizAttempt {
  return {
    id: attempt.id,
    createdAt: attempt.createdAt,
    answeredCount: attempt.answers.length,
    total: attempt.questions.length,
    questions: attempt.questions.map((question) => ({
      key: question.key,
      noteTitle: question.noteTitle,
      prompt: question.prompt,
      options: question.optionOrder.map((index) => question.options[index]),
    })),
  };
}

function buildQuizAttempt(input: {
  state: AppState;
  vault: VaultIndex;
  config: AppConfig;
  now: Date;
}): QuizAttempt | null {
  const candidates: QuizCandidate[] = [];
  const activeDomains = new Set(input.state.settings.activeDomains);
  for (const note of input.vault.notes) {
    if (!input.state.seen[note.id] || note.questions.length === 0) continue;
    if (!activeDomains.has(note.domain)) continue;
    for (const question of note.questions) {
      candidates.push({ noteId: note.id, noteTitle: note.title, question });
    }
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
  const questions: QuizQuestionSnapshot[] = selected.map((candidate, index) => {
    const key = questionCardKey(candidate.noteId, candidate.question.hash);
    const order = candidate.question.options.map((_, optionIndex) => optionIndex);
    shuffleInPlace(order, createRng(`${quizId}:${key}:${index}`));
    return {
      key,
      noteId: candidate.noteId,
      noteTitle: candidate.noteTitle,
      prompt: candidate.question.prompt,
      options: candidate.question.options,
      correctIndex: candidate.question.correctIndex,
      explanation: candidate.question.explanation,
      optionOrder: order,
    };
  });

  return {
    id: quizId,
    createdAt: input.now.toISOString(),
    questions,
    answers: [],
    xpGained: 0,
    completedAt: null,
  };
}

export async function getFeedPage(limit: number): Promise<FeedResponse> {
  const { config, vault } = getSnapshot();
  const now = new Date();
  const safeLimit = Math.max(1, Math.min(30, Math.floor(limit || 8)));

  const { result } = await updateState(config, (draft) => {
    ensureSettings(draft, config, vault);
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
    for (const id of plan.ideaIds) {
      const note = vault.byId[id];
      if (note) items.push({ type: "idea", idea: toFeedIdea(note, draft, vault) });
    }
    if (plan.ideaIds.length > 0) draft.feed.lastServedAt = now.toISOString();

    if (plan.gate) {
      if (!draft.quiz.pending) {
        const attempt = buildQuizAttempt({ state: draft, vault, config, now });
        if (attempt) draft.quiz.pending = attempt;
        else draft.feed.servedSinceQuiz = 0;
      }
      if (draft.quiz.pending) {
        locked = true;
        items.push({
          type: "quiz",
          locked: true,
          quizId: draft.quiz.pending.id,
          questionCount: draft.quiz.pending.questions.length,
          quiz: publicQuiz(draft.quiz.pending),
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

export async function markSeen(noteId: string): Promise<{ seen: FeedIdea; firstTime: boolean; stats: Stats }> {
  const { config, vault } = getSnapshot();
  const note = vault.byId[noteId];
  if (!note) throw new AppError(404, "note not found");
  const now = new Date();
  const { state, result } = await updateState(config, (draft) => {
    const existing = draft.seen[noteId];
    const firstTime = !existing;
    if (existing) {
      existing.lastSeenAt = now.toISOString();
      existing.seenCount += 1;
    } else {
      draft.seen[noteId] = { firstSeenAt: now.toISOString(), lastSeenAt: now.toISOString(), seenCount: 1 };
      if (note.hasKeyPoints) {
        draft.xp += config.gamification.xpPerIdea;
        draft.streak = applyStreakActivity(draft.streak, now, config);
      }
    }
    return { firstTime };
  });
  return { seen: toFeedIdea(note, state, vault), firstTime: result.firstTime, stats: computeStats(state, config, now) };
}

export function getNoteView(noteId: string): { idea: FeedIdea; stats: Stats; settings: AppState["settings"] } {
  const { config, vault } = getSnapshot();
  const note = vault.byId[noteId];
  if (!note) throw new AppError(404, "note not found");
  const state = readState(config);
  return { idea: toFeedIdea(note, state, vault), stats: computeStats(state, config), settings: state.settings };
}

export async function startQuiz(): Promise<{ quiz: PublicQuizAttempt; stats: Stats }> {
  const { config } = getSnapshot();
  const state = readState(config);
  if (!state.quiz.pending) throw new AppError(409, "no quiz is pending");
  return { quiz: publicQuiz(state.quiz.pending), stats: computeStats(state, config) };
}

export async function answerQuiz(input: {
  quizId: string;
  questionIndex: number;
  selectedIndex: number;
  elapsedMs: number;
}): Promise<{
  correct: boolean;
  correctIndex: number;
  correctAnswer: string;
  explanation: string | null;
  xpGained: number;
  answeredCount: number;
  total: number;
  stats: Stats;
  quiz: PublicQuizAttempt;
}> {
  const { config } = getSnapshot();
  const now = new Date();
  return updateState(config, (draft) => {
    const attempt = draft.quiz.pending;
    if (!attempt || attempt.id !== input.quizId) throw new AppError(409, "this quiz is no longer active");
    const index = Math.floor(input.questionIndex);
    if (index !== attempt.answers.length) throw new AppError(409, "questions must be answered in order");
    const question = attempt.questions[index];
    if (!question) throw new AppError(400, "question index out of range");
    if (!Number.isInteger(input.selectedIndex) || input.selectedIndex < 0 || input.selectedIndex >= question.options.length) {
      throw new AppError(400, "invalid option");
    }
    const originalIndex = question.optionOrder[input.selectedIndex] ?? input.selectedIndex;
    const correct = originalIndex === question.correctIndex;
    const elapsedMs = Math.max(0, Math.min(600_000, Math.floor(input.elapsedMs || 0)));
    const rating = ratingForAnswer({
      correct,
      elapsedMs,
      fastCorrectEasy: config.feed.fastCorrectEasy,
      fastAnswerMs: config.feed.fastAnswerMs,
    });
    const graded = gradeCard({
      existing: draft.cards[question.key],
      noteId: question.noteId,
      questionKey: question.key,
      rating,
      now,
    });
    draft.cards[question.key] = graded.record;
    draft.reviews.push({ questionKey: question.key, noteId: question.noteId, rating, at: now.toISOString() });
    const xpGained = correct ? config.gamification.xpPerCorrect : 0;
    draft.xp += xpGained;
    attempt.xpGained += xpGained;
    attempt.answers.push({
      key: question.key,
      selectedIndex: input.selectedIndex,
      correct,
      rating,
      answeredAt: now.toISOString(),
      elapsedMs,
    });
    draft.streak = applyStreakActivity(draft.streak, now, config);
    return {
      correct,
      correctIndex: question.optionOrder.indexOf(question.correctIndex),
      correctAnswer: question.options[question.correctIndex],
      explanation: question.explanation,
      xpGained,
      answeredCount: attempt.answers.length,
      total: attempt.questions.length,
      stats: computeStats(draft, config, now),
      quiz: publicQuiz(attempt),
    };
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
    const score = attempt.answers.filter((answer) => answer.correct).length;
    const xpFromAnswers = attempt.xpGained;
    const completionBonus = config.gamification.xpPerQuizComplete;
    draft.xp += completionBonus;
    attempt.xpGained += completionBonus;
    attempt.completedAt = now.toISOString();
    draft.quiz.pending = null;
    draft.feed.servedSinceQuiz = 0;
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
    if (!draft.quiz.pending) draft.feed.servedSinceQuiz = 0;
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
    const weakest = weakestIdeas(draft, vault, Math.max(1, Math.min(20, limit)));
    draft.feed.resurface = weakest.map((idea) => idea.id);
    if (!draft.quiz.pending) draft.feed.servedSinceQuiz = 0;
    return { resurfaced: weakest, stats: computeStats(draft, config) };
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
    if (review.rating >= 3) entry.good += 1;
    reviewsByNote.set(review.noteId, entry);
  }
  return {
    nodes: vault.graph.nodes.map((node) => {
      const card = Object.values(state.cards).find((item) => item.noteId === node.id);
      const reviews = reviewsByNote.get(node.id);
      const mastery = reviews && reviews.total > 0 ? reviews.good / reviews.total : card ? Math.min(1, card.reps / 5) : 0;
      return { ...node, seen: Boolean(state.seen[node.id]), mastery: Number(mastery.toFixed(2)), reviews: reviews?.total ?? 0 };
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
