import type { KnowledgeGraph, ParsedNote, SeenRecord } from "./types";

export function filterFeedCandidates(notes: ParsedNote[], activeDomains: string[]): ParsedNote[] {
  const active = new Set(activeDomains);
  return notes.filter((note) => note.hasKeyPoints && active.has(note.domain));
}

export interface FeedPlanInput {
  order: string[];
  cursor: number;
  resurface: string[];
  seen: Record<string, SeenRecord>;
  limit: number;
  quizEvery: number;
  servedSinceQuiz: number;
  pendingQuiz: boolean;
}

export interface FeedPlan {
  ideaIds: string[];
  cursor: number;
  resurface: string[];
  servedSinceQuiz: number;
  gate: boolean;
  locked: boolean;
  exhausted: boolean;
}

export function planFeedPage(input: FeedPlanInput): FeedPlan {
  if (input.pendingQuiz) {
    return {
      ideaIds: [],
      cursor: input.cursor,
      resurface: input.resurface,
      servedSinceQuiz: input.servedSinceQuiz,
      gate: true,
      locked: true,
      exhausted: false,
    };
  }

  const limit = Math.max(0, Math.floor(input.limit));
  const budget = Math.min(limit, Math.max(0, input.quizEvery - input.servedSinceQuiz));
  const ideaIds: string[] = [];
  const resurface = [...input.resurface];
  let servedResurface = 0;
  while (resurface.length > 0 && ideaIds.length < budget) {
    const id = resurface.shift();
    if (id) {
      ideaIds.push(id);
      servedResurface += 1;
    }
  }

  let cursor = Math.max(0, Math.min(input.cursor, input.order.length));
  while (cursor < input.order.length && ideaIds.length < budget) {
    const id = input.order[cursor];
    cursor += 1;
    if (input.seen[id]) continue;
    ideaIds.push(id);
  }

  const servedSinceQuiz = input.servedSinceQuiz + ideaIds.length;
  const gate = servedSinceQuiz >= input.quizEvery;
  let unseenRemaining = resurface.length > 0;
  if (!unseenRemaining) {
    for (let i = cursor; i < input.order.length; i++) {
      if (!input.seen[input.order[i]]) {
        unseenRemaining = true;
        break;
      }
    }
  }

  return {
    ideaIds,
    cursor,
    resurface,
    servedSinceQuiz,
    gate,
    locked: gate,
    exhausted: !gate && !unseenRemaining && servedResurface === 0,
  };
}

export interface RankInput {
  candidates: ParsedNote[];
  seen: Record<string, SeenRecord>;
  graph: KnowledgeGraph;
  randomness: number;
  rng: () => number;
}

interface Ranked {
  note: ParsedNote;
  score: number;
  prereqIds: string[];
}

export function rankFeedCandidates(input: RankInput): string[] {
  const candidateIds = new Set(input.candidates.map((note) => note.id));
  const ranked: Ranked[] = input.candidates.map((note) => {
    const edges = input.graph.adjacency[note.id] ?? [];
    const seenNeighbors = new Set<string>();
    for (const edge of edges) {
      const other = edge.from === note.id ? edge.to : edge.from;
      if (input.seen[other]) seenNeighbors.add(other);
    }
    const prereqIds = (input.graph.prereqs[note.id] ?? []).filter((id) => candidateIds.has(id));
    const unmetPrereqs = (input.graph.prereqs[note.id] ?? []).filter(
      (id) => !input.seen[id] && !candidateIds.has(id),
    );
    const score =
      seenNeighbors.size * 3 +
      (prereqIds.length === 0 ? 0 : 1.5) -
      unmetPrereqs.length * 2 +
      input.rng() * input.randomness * 6;
    return { note, score, prereqIds };
  });

  const byId = new Map(ranked.map((item) => [item.note.id, item]));
  const remaining = new Set(byId.keys());
  const emitted = new Set<string>();
  const result: string[] = [];
  while (remaining.size > 0) {
    const ready: Ranked[] = [];
    for (const id of remaining) {
      const item = byId.get(id)!;
      const allReady = item.prereqIds.every((prereq) => !remaining.has(prereq) || emitted.has(prereq));
      if (allReady) ready.push(item);
    }
    const pool = ready.length > 0 ? ready : [...remaining].map((id) => byId.get(id)!);
    pool.sort((a, b) => b.score - a.score || a.note.title.localeCompare(b.note.title) || a.note.id.localeCompare(b.note.id));
    const pick = pool[0];
    result.push(pick.note.id);
    emitted.add(pick.note.id);
    remaining.delete(pick.note.id);
  }
  return result;
}
