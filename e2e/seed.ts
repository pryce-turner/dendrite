import fs from "node:fs";
import path from "node:path";

export const SEEN_NOTE_IDS = ["conservation-of-energy", "kinetic-energy", "supply-and-demand"];

export function writeE2EState(): void {
  const dataDir = path.join(process.cwd(), ".data-e2e");
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const now = new Date();
  const seen = Object.fromEntries(SEEN_NOTE_IDS.map((id) => [id, { firstSeenAt: now.toISOString(), lastSeenAt: now.toISOString(), seenCount: 1 }]));
  const state = {
    version: 1,
    createdAt: now.toISOString(),
    settings: { activeDomains: ["physics", "economics"], quizEvery: 5, questionsPerQuiz: 3, randomness: 0.35 },
    seen,
    cards: {},
    reviews: [],
    quiz: { pending: null },
    feed: { order: [], cursor: 0, servedSinceQuiz: 0, resurface: [], domainsSignature: "", vaultSignature: "", lastServedAt: null },
    xp: 15,
    streak: { current: 1, longest: 1, lastActiveDay: now.toISOString().slice(0, 10) },
  };
  fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify(state, null, 2));
}
