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
  keyPoints: string[];
  deepDive: string;
  questions: QuizQuestion[];
  related: WikilinkRef[];
  prereqLinks: WikilinkRef[];
  bodyLinks: WikilinkRef[];
  isConcept: boolean;
  hasKeyPoints: boolean;
  warnings: string[];
  errors: string[];
}

export interface GraphNode {
  id: string;
  title: string;
  domain: string;
  isConcept: boolean;
  hasKeyPoints: boolean;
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
  keyPoints: string[];
  quiz: string[];
  related: string[];
  hook: string[];
  explanation: string[];
  question: string[];
  deepDive: string[];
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
    fastCorrectEasy: boolean;
    fastAnswerMs: number;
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
}

export interface ReviewRecord {
  questionKey: string;
  noteId: string;
  rating: number;
  at: string;
}

export interface QuizQuestionSnapshot {
  key: string;
  noteId: string;
  noteTitle: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
  optionOrder: number[];
}

export interface QuizAnswerRecord {
  key: string;
  selectedIndex: number;
  correct: boolean;
  rating: number;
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
  reviews: ReviewRecord[];
  interests: InterestRecord[];
  quiz: { pending: QuizAttempt | null };
  feed: FeedRuntimeState;
  xp: number;
  streak: StreakState;
}

export interface PublicQuizQuestion {
  key: string;
  // Which note the question came from, so a highlight can be attributed to it.
  noteId: string;
  prompt: string;
  options: string[];
  noteTitle: string;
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

export interface FeedIdea {
  id: string;
  title: string;
  domain: string;
  tags: string[];
  hook: string;
  keyPoints: string[];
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
