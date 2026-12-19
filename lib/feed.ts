import type { KnowledgeGraph, ParsedNote, SeenRecord } from "./types";

export function filterFeedCandidates(notes: ParsedNote[], activeDomains: string[]): ParsedNote[] {
  const active = new Set(activeDomains);
  return notes.filter((note) => note.hasCards && active.has(note.domain));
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

/** How many notes are in rotation at once. Wide enough to feel random, narrow
 *  enough that the ranking still decides which notes come up first. */
const MIX_WINDOW = 12;

/** Other cards to show before a note comes up again, when there are enough. */
const MIX_GAP = 4;

/** Longest run of one domain while another still has cards. */
const DOMAIN_RUN = 2;

export interface MixInput {
  /** Card keys. Notes rank by first appearance, and a note's cards keep their
   *  relative order. */
  keys: string[];
  noteIdOf: (key: string) => string;
  /** Domain of a note. Domains are interleaved; omit it to mix notes only. */
  domainOf?: (noteId: string) => string;
  prereqs: Record<string, string[]>;
  rng: () => number;
  /** Note of the card served just before these, so the seam is mixed too. */
  previousNoteId?: string;
}

/** Weighted by cards left, so long queues don't pile up at the end. */
function pickWeighted<T>(pool: T[], weight: (item: T) => number, rng: () => number): T {
  let roll = rng() * pool.reduce((sum, item) => sum + weight(item), 0);
  return pool.find((item) => (roll -= weight(item)) < 0) ?? pool[pool.length - 1];
}

/**
 * Shuffle cards across domains and notes. Domains take turns, in proportion to
 * the cards each has left, and none runs more than DOMAIN_RUN cards while
 * another is waiting. Inside a domain one note never runs back to back while
 * another is available, and a note waits for its prerequisites' cards, unless
 * waiting would mean repeating a subject.
 */
export function mixCards(input: MixInput): string[] {
  const domainOf = input.domainOf ?? (() => "");
  const queues = new Map<string, string[]>();
  for (const key of input.keys) {
    const noteId = input.noteIdOf(key);
    const queue = queues.get(noteId);
    if (queue) queue.push(key);
    else queues.set(noteId, [key]);
  }

  const result: string[] = [];
  let recent = input.previousNoteId ? [input.previousNoteId] : [];
  let lastDomain = input.previousNoteId ? domainOf(input.previousNoteId) : undefined;
  let domainRun = input.previousNoteId ? 1 : 0;
  while (queues.size > 0) {
    const notPrevious = (id: string) => id !== recent.at(-1);
    const byDomain = new Map<string, { ids: string[]; left: number }>();
    for (const [id, queue] of queues) {
      const domain = domainOf(id);
      const entry = byDomain.get(domain) ?? { ids: [], left: 0 };
      entry.ids.push(id);
      entry.left += queue.length;
      byDomain.set(domain, entry);
    }
    const domains = [...byDomain.keys()];
    // Skip a domain whose only note was just served, or that has had its run.
    const open = domains.filter(
      (domain) => byDomain.get(domain)!.ids.some(notPrevious) && !(domain === lastDomain && domainRun >= DOMAIN_RUN),
    );
    const domain = pickWeighted(open.length > 0 ? open : domains, (d) => byDomain.get(d)!.left, input.rng);
    const { ids, left } = byDomain.get(domain)!;

    const ready = ids.filter((id) => !(input.prereqs[id] ?? []).some((prereq) => prereq !== id && queues.has(prereq)));
    // A note holding over half of what its domain has left must go now or repeat later.
    const majority = ids.filter((id) => notPrevious(id) && queues.get(id)!.length * 2 > left);
    const pool = (
      [majority, ready.filter((id) => !recent.includes(id)), ready.filter(notPrevious), ids.filter(notPrevious)]
        .find((group) => group.length > 0) ?? ids
    ).slice(0, MIX_WINDOW);
    const pick = pickWeighted(pool, (id) => queues.get(id)!.length, input.rng);
    const queue = queues.get(pick)!;
    result.push(queue.shift()!);
    if (queue.length === 0) queues.delete(pick);
    recent = [...recent, pick].slice(-MIX_GAP);
    domainRun = domain === lastDomain ? domainRun + 1 : 1;
    lastDomain = domain;
  }
  return result;
}
