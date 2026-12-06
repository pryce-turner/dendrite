import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "./types";

const DEFAULT_CONFIG: AppConfig = {
  vaultPath: "./vault",
  folders: {
    ideas: ["ideas"],
    concepts: ["concepts"],
    ignore: [".obsidian", ".trash", ".git", "node_modules"],
  },
  harvest: {
    keyPoints: ["Key points", "Key takeaways", "Takeaways", "Points", "Main points"],
    quiz: ["Quiz", "Questions", "Check yourself"],
    related: ["Related", "See also", "Connections", "Related concepts"],
    hook: ["Hook", "Big idea", "TL;DR"],
    explanation: ["Explanation", "Why"],
    question: ["Q", "Question"],
    deepDive: ["Go deeper", "Deep dive", "Going deeper", "Go further"],
    cards: ["Cards", "Flashcards", "Flash cards"],
    highlight: ["Highlight"],
  },
  feed: {
    quizEvery: 5,
    questionsPerQuiz: 3,
    randomness: 0.35,
    activeDomains: [],
  },
  gamification: {
    xpPerIdea: 5,
    xpPerCorrect: 10,
    xpPerQuizComplete: 5,
    levelBaseXp: 100,
  },
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge<T>(base: T, override: DeepPartial<T> | undefined): T {
  if (!override) return base;
  if (Array.isArray(base) || !isPlainObject(base) || !isPlainObject(override)) {
    return (override as T) ?? base;
  }
  const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const current = result[key];
    result[key] =
      isPlainObject(current) && isPlainObject(value)
        ? deepMerge(current, value as Record<string, unknown>)
        : value;
  }
  return result as T;
}

export function configPath(): string {
  return process.env.FEED_CONFIG_PATH
    ? path.resolve(process.env.FEED_CONFIG_PATH)
    : path.join(process.cwd(), "feed.config.json");
}

export function resolveVaultPath(config: AppConfig): string {
  const raw = process.env.KNOWLEDGE_VAULT_PATH || config.vaultPath || "./vault";
  return path.isAbsolute(raw) ? raw : path.resolve(/* turbopackIgnore: true */ process.cwd(), raw);
}

export function dataDir(): string {
  const raw = process.env.DATA_DIR || "./data";
  return path.isAbsolute(raw) ? raw : path.resolve(/* turbopackIgnore: true */ process.cwd(), raw);
}

let cached: { key: string; config: AppConfig } | null = null;

function readConfigFile(): DeepPartial<AppConfig> {
  const file = configPath();
  try {
    const stat = fs.statSync(file);
    const key = `${file}:${stat.mtimeMs}:${stat.size}:${process.env.KNOWLEDGE_VAULT_PATH ?? ""}`;
    if (cached?.key === key) return cached.config as DeepPartial<AppConfig>;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as DeepPartial<AppConfig>;
    const merged = deepMerge(DEFAULT_CONFIG, parsed);
    cached = { key, config: merged };
    return merged;
  } catch {
    return {};
  }
}

export function loadConfig(): AppConfig {
  const merged = deepMerge(DEFAULT_CONFIG, readConfigFile());
  return merged;
}
