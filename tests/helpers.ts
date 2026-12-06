import type {
  CardRecord,
  FeedSettings,
  GraphEdge,
  KnowledgeGraph,
  ParsedNote,
  QuizQuestion,
  SeenRecord,
} from "../lib/types";

export function makeQuestion(overrides: Partial<QuizQuestion> = {}): QuizQuestion {
  return {
    hash: overrides.prompt ? `hash-${overrides.prompt}` : "hash-default",
    prompt: "What is the answer?",
    options: ["One", "Two", "Three", "Four"],
    correctIndex: 1,
    explanation: "Because two.",
    ...overrides,
  };
}

export function makeNote(overrides: Partial<ParsedNote> = {}): ParsedNote {
  const id = overrides.id ?? "note";
  return {
    id,
    path: `ideas/physics/${id}.md`,
    filename: `${id}.md`,
    title: overrides.title ?? id,
    domain: overrides.domain ?? "physics",
    domainSource: "frontmatter",
    tags: [],
    created: null,
    sources: [],
    aliases: [],
    hook: "A hook.",
    keyPoints: ["A point."],
    deepDive: "",
    questions: [makeQuestion()],
    cards: [],
    related: [],
    prereqLinks: [],
    bodyLinks: [],
    isConcept: false,
    hasKeyPoints: true,
    warnings: [],
    errors: [],
    ...overrides,
  };
}

export function makeSeen(date = "2026-11-10T12:00:00.000Z"): SeenRecord {
  return { firstSeenAt: date, lastSeenAt: date, seenCount: 1 };
}

export function makeCard(overrides: Partial<CardRecord> = {}): CardRecord {
  return {
    noteId: "note",
    questionKey: "note::hash-default",
    due: "2026-11-11T12:00:00.000Z",
    stability: 5,
    difficulty: 5,
    elapsedDays: 0,
    scheduledDays: 1,
    learningSteps: 0,
    reps: 1,
    lapses: 0,
    state: 2,
    lastReview: "2026-11-10T12:00:00.000Z",
    ...overrides,
  };
}

export function makeGraph(input: {
  ids: string[];
  edges?: Partial<GraphEdge>[];
  prereqs?: Record<string, string[]>;
}): KnowledgeGraph {
  const edges: GraphEdge[] = (input.edges ?? []).map((edge) => ({
    from: edge.from ?? input.ids[0],
    to: edge.to ?? input.ids[1] ?? input.ids[0],
    weight: edge.weight ?? 1,
    kinds: edge.kinds ?? ["related"],
  }));
  const adjacency: Record<string, GraphEdge[]> = {};
  for (const id of input.ids) adjacency[id] = [];
  for (const edge of edges) {
    adjacency[edge.from]?.push(edge);
    adjacency[edge.to]?.push(edge);
  }
  return {
    nodes: input.ids.map((id) => ({ id, title: id, domain: "physics", isConcept: false, hasKeyPoints: true })),
    edges,
    adjacency,
    prereqs: input.prereqs ?? {},
  };
}

export const defaultSettings: FeedSettings = {
  activeDomains: ["physics"],
  quizEvery: 5,
  questionsPerQuiz: 3,
  randomness: 0,
};
