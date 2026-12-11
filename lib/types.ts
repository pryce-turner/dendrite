export type Domain = string;

export interface WikilinkRef {
  target: string;
  label: string | null;
  heading: string | null;
  raw: string;
}

export interface QuizQuestion {
  hash: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
}

/** A vault-authored flash card: `### <concept>` under `## Cards`. */
export interface FlashCard {
  hash: string;
  concept: string;
  explanation: string;
  /** Interest id of the highlight this card was generated from, if any. */
  highlightId: string | null;
}

export interface ParsedNote {
  id: string;
  path: string;
  filename: string;
  title: string;
  domain: string;
  domainSource: "frontmatter" | "folder" | "default";
  tags: string[];
  created: string | null;
  sources: string[];
  aliases: string[];
  hook: string;
  deepDive: string;
  questions: QuizQuestion[];
  cards: FlashCard[];
  related: WikilinkRef[];
  prereqLinks: WikilinkRef[];
  bodyLinks: WikilinkRef[];
  isConcept: boolean;
  hasCards: boolean;
  warnings: string[];
  errors: string[];
}

export interface GraphNode {
  id: string;
  title: string;
  domain: string;
  isConcept: boolean;
  hasCards: boolean;
}

export type EdgeKind = "related" | "prereq" | "body";

export interface GraphEdge {
  from: string;
  to: string;
  weight: number;
  kinds: EdgeKind[];
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  adjacency: Record<string, GraphEdge[]>;
  prereqs: Record<string, string[]>;
}

export interface VaultWarning {
  file: string;
  message: string;
  severity: "error" | "warning";
}

export interface VaultIndex {
  root: string;
  signature: string;
  notes: ParsedNote[];
  byId: Record<string, ParsedNote>;
  feedNotes: ParsedNote[];
  domains: string[];
  graph: KnowledgeGraph;
  warnings: VaultWarning[];
}

export interface FeedSettings {
  activeDomains: Domain[];
  quizEvery: number;
  questionsPerQuiz: number;
  randomness: number;
}

export interface HarvestConfig {
  quiz: string[];
  related: string[];
  hook: string[];
  explanation: string[];
  question: string[];
  deepDive: string[];
  cards: string[];
  highlight: string[];
}

export interface AppConfig {
  vaultPath: string;
  folders: { ideas: string[]; concepts: string[]; ignore: string[] };
  harvest: HarvestConfig;
  feed: {
    quizEvery: number;
    questionsPerQuiz: number;
    randomness: number;
    activeDomains: Domain[];
  };
  gamification: {
    xpPerIdea: number;
    xpPerCorrect: number;
    xpPerQuizComplete: number;
    levelBaseXp: number;
  };
}

export interface SeenRecord {
  firstSeenAt: string;
  lastSeenAt: string;
  seenCount: number;
}

export interface CardRecord {
  noteId: string;
  questionKey: string;
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  state: number;
  lastReview: string | null;
}

export type InterestKind = "highlight" | "card" | "shallower";

export interface InterestRecord {
  id: string;
  kind: InterestKind;
  noteId: string;
  noteTitle: string;
  domain: string;
  title: string | null;
  text: string;
  createdAt: string;
  sentAt: string | null;
  /** Concept of the vault card made from this highlight; derived, not stored. */
  cardConcept?: string | null;
}

export interface ReviewRecord {
  questionKey: string;
  noteId: string;
  rating: number;
  at: string;
}

/** Where a review card came from: a vault `## Cards` entry, one generated
 *  from a highlight, or a legacy multiple-choice question shown as a card. */
export type ReviewOrigin = "card" | "highlight" | "quiz";

export interface QuizQuestionSnapshot {
  key: string;
  noteId: string;
  noteTitle: string;
  front: string;
  back: string;
  origin: ReviewOrigin;
  edited: boolean;
}

export interface QuizAnswerRecord {
  key: string;
  rating: number;
  recalled: boolean;
  answeredAt: string;
  elapsedMs: number;
}

export interface QuizAttempt {
  id: string;
  createdAt: string;
  questions: QuizQuestionSnapshot[];
  answers: QuizAnswerRecord[];
  xpGained: number;
  completedAt: string | null;
}

/** A user edit to a card, layered over the vault text. The vault is never
 *  written; Hermes never sees or overwrites these. */
export interface CardEdit {
  front: string;
  back: string;
  editedAt: string;
}

export interface FeedRuntimeState {
  order: string[];
  cursor: number;
  servedSinceQuiz: number;
  /** Ideas served since the last completed action potential, in order. A fresh
   *  session re-serves them so the gate never shows up on its own. */
  batch: string[];
  resurface: string[];
  domainsSignature: string;
  vaultSignature: string;
  lastServedAt: string | null;
}

export interface StreakState {
  current: number;
  longest: number;
  lastActiveDay: string | null;
}

export interface AppState {
  version: 1;
  createdAt: string;
  settings: FeedSettings;
  seen: Record<string, SeenRecord>;
  cards: Record<string, CardRecord>;
  cardEdits: Record<string, CardEdit>;
  reviews: ReviewRecord[];
  interests: InterestRecord[];
  quiz: { pending: QuizAttempt | null };
  feed: FeedRuntimeState;
  xp: number;
  streak: StreakState;
}

/** Next interval label per rating, Anki-style ("10m", "3d"). */
export interface RatingIntervals {
  again: string;
  hard: string;
  good: string;
  easy: string;
}

export interface PublicQuizQuestion {
  key: string;
  // Which note the card came from, so a highlight can be attributed to it.
  noteId: string;
  noteTitle: string;
  front: string;
  back: string;
  origin: ReviewOrigin;
  edited: boolean;
  intervals: RatingIntervals | null;
}

export interface PublicQuizAttempt {
  id: string;
  createdAt: string;
  questions: PublicQuizQuestion[];
  answeredCount: number;
  total: number;
}

export interface Stats {
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  streak: number;
  longestStreak: number;
  seenCount: number;
  masteredCount: number;
  cardsDue: number;
  pendingQuiz: boolean;
  unsentInterests: number;
}

export interface FeedRelatedIdea {
  id: string;
  title: string;
  label: string;
  domain: string;
}

/**
 * One flash card served in the feed — learning mode. The same card (same key)
 * is reviewed in action potentials; only the mode differs.
 */
export interface FeedIdea {
  /** The card's review key, `<noteId>::card:<hash>`; also its feed id. */
  id: string;
  noteId: string;
  noteTitle: string;
  domain: string;
  tags: string[];
  /** Card front: the specific concept. */
  title: string;
  /** Card back: the explanation. */
  body: string;
  origin: ReviewOrigin;
  edited: boolean;
  deepDive: string;
  sources: string[];
  related: FeedRelatedIdea[];
  prerequisites: FeedRelatedIdea[];
  seen: boolean;
}

/** A whole note, as opened from a link: its cards in order. */
export interface NoteView {
  id: string;
  title: string;
  domain: string;
  tags: string[];
  hook: string;
  isConcept: boolean;
  cards: { key: string; front: string; back: string; edited: boolean; seen: boolean }[];
  deepDive: string;
  sources: string[];
  related: FeedRelatedIdea[];
  prerequisites: FeedRelatedIdea[];
  seen: boolean;
}

export type FeedItem =
  | { type: "idea"; idea: FeedIdea }
  | {
      type: "quiz";
      locked: true;
      quizId: string;
      questionCount: number;
      quiz: PublicQuizAttempt | null;
      needsQuestions?: boolean;
    }
  | { type: "exhausted"; domains: Domain[]; weakest: FeedRelatedIdea[] };

export interface FeedResponse {
  items: FeedItem[];
  nextCursor: number;
  locked: boolean;
  exhausted: boolean;
  hasMore: boolean;
  stats: Stats;
  settings: FeedSettings;
  domains: Domain[];
}
