import fs from "node:fs";
import path from "node:path";
import { loadConfig, resolveVaultPath } from "../config";
import type { GraphEdge, KnowledgeGraph, ParsedNote, VaultIndex, VaultWarning, WikilinkRef } from "../types";
import { normalizeKey, sha1, slugify } from "../utils";
import { isAssetLink, parseNote } from "./parse";

interface VaultFile {
  rel: string;
  absolute: string;
  mtimeMs: number;
  size: number;
}

function walkDir(root: string, relative: string, ignore: Set<string>, files: VaultFile[]): void {
  const absolute = path.join(root, relative);
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(absolute, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const rel = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      if (ignore.has(entry.name)) continue;
      walkDir(root, rel, ignore, files);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      const stat = fs.statSync(path.join(root, rel));
      files.push({
        rel: rel.split(path.sep).join("/"),
        absolute: path.join(root, rel),
        mtimeMs: stat.mtimeMs,
        size: stat.size,
      });
    }
  }
}

function collectFiles(root: string, folders: string[], ignore: string[]): VaultFile[] {
  const files: VaultFile[] = [];
  const ignored = new Set(ignore);
  for (const folder of folders) walkDir(root, folder, ignored, files);
  const seen = new Set<string>();
  return files.filter((file) => {
    if (seen.has(file.rel)) return false;
    seen.add(file.rel);
    return true;
  });
}

function resolutionIndex(notes: ParsedNote[]): Map<string, ParsedNote> {
  const map = new Map<string, ParsedNote>();
  const add = (key: string, note: ParsedNote) => {
    const normalized = normalizeKey(key);
    if (!normalized) return;
    if (!map.has(normalized)) map.set(normalized, note);
    const slug = slugify(key);
    if (slug && !map.has(slug)) map.set(slug, note);
  };
  for (const note of [...notes].sort((a, b) => a.path.localeCompare(b.path))) {
    add(note.title, note);
    add(note.filename.replace(/\.md$/i, ""), note);
    add(note.id, note);
    for (const alias of note.aliases) add(alias, note);
  }
  return map;
}

export function resolveRef(ref: WikilinkRef, index: Map<string, ParsedNote>): ParsedNote | null {
  const target = ref.target.trim();
  if (!target) return null;
  const candidates = [
    target,
    target.replace(/\.md$/i, ""),
    target.split("/").pop() ?? target,
    target.replace(/\.md$/i, "").split("/").pop() ?? target,
  ];
  for (const candidate of candidates) {
    const found = index.get(normalizeKey(candidate)) ?? index.get(slugify(candidate));
    if (found) return found;
  }
  return null;
}

function buildGraph(notes: ParsedNote[], index: Map<string, ParsedNote>, warnings: VaultWarning[]): KnowledgeGraph {
  const nodes = notes.map((note) => ({
    id: note.id,
    title: note.title,
    domain: note.domain,
    isConcept: note.isConcept,
    hasKeyPoints: note.hasKeyPoints,
  }));
  const edgeMap = new Map<string, GraphEdge>();
  const prereqs: Record<string, string[]> = {};
  const reportedBroken = new Set<string>();

  const addEdge = (from: string, to: string, weight: number, kind: GraphEdge["kinds"][number]) => {
    if (from === to) return;
    const key = `${from}->${to}`;
    const existing = edgeMap.get(key);
    if (existing) {
      existing.weight = Math.max(existing.weight, weight);
      if (!existing.kinds.includes(kind)) existing.kinds.push(kind);
    } else edgeMap.set(key, { from, to, weight, kinds: [kind] });
  };

  const resolveMany = (note: ParsedNote, refs: WikilinkRef[], kind: GraphEdge["kinds"][number], weight: number) => {
    for (const ref of refs) {
      if (isAssetLink(ref.target)) continue;
      const target = resolveRef(ref, index);
      if (!target) {
        const key = `${note.path}::${ref.target}`;
        if (!reportedBroken.has(key)) {
          reportedBroken.add(key);
          warnings.push({ file: note.path, message: `broken wikilink ${ref.raw}`, severity: "error" });
        }
        continue;
      }
      addEdge(note.id, target.id, weight, kind);
      if (kind === "prereq") {
        if (!prereqs[note.id]) prereqs[note.id] = [];
        if (!prereqs[note.id].includes(target.id)) prereqs[note.id].push(target.id);
      }
    }
  };

  for (const note of notes) {
    resolveMany(note, note.prereqLinks, "prereq", 4);
    resolveMany(note, note.related, "related", 3);
    resolveMany(note, note.bodyLinks, "body", 1);
  }

  const adjacency: Record<string, GraphEdge[]> = {};
  for (const node of nodes) adjacency[node.id] = [];
  for (const edge of edgeMap.values()) {
    adjacency[edge.from]?.push(edge);
    adjacency[edge.to]?.push(edge);
  }
  return { nodes, edges: [...edgeMap.values()], adjacency, prereqs };
}

export function buildVaultIndex(input: { root: string; files: VaultFile[]; signature: string }): VaultIndex {
  const config = loadConfig();
  const warnings: VaultWarning[] = [];
  const notes: ParsedNote[] = [];
  for (const file of input.files) {
    try {
      const note = parseNote(fs.readFileSync(file.absolute, "utf8"), {
        relPath: file.rel,
        harvest: config.harvest,
        ideasFolders: config.folders.ideas,
        conceptsFolders: config.folders.concepts,
      });
      notes.push(note);
      for (const warning of note.warnings) warnings.push({ file: note.path, message: warning, severity: "warning" });
      for (const error of note.errors) warnings.push({ file: note.path, message: error, severity: "error" });
    } catch (error) {
      warnings.push({ file: file.rel, message: `failed to read note: ${(error as Error).message}`, severity: "error" });
    }
  }

  const byId: Record<string, ParsedNote> = {};
  const idCounts = new Map<string, string[]>();
  for (const note of notes) {
    if (!byId[note.id]) byId[note.id] = note;
    const paths = idCounts.get(note.id) ?? [];
    paths.push(note.path);
    idCounts.set(note.id, paths);
  }
  for (const [id, paths] of idCounts) {
    if (paths.length > 1) warnings.push({ file: paths.join(", "), message: `duplicate note id "${id}"`, severity: "error" });
  }

  const index = resolutionIndex(notes);
  const graph = buildGraph(notes, index, warnings);
  const domains = [...new Set(notes.filter((note) => note.hasKeyPoints).map((note) => note.domain))].sort();
  return {
    root: input.root,
    signature: input.signature,
    notes,
    byId,
    feedNotes: notes.filter((note) => note.hasKeyPoints),
    domains,
    graph,
    warnings,
  };
}

interface VaultCache {
  root: string;
  signature: string;
  index: VaultIndex;
}

const globalCache = globalThis as typeof globalThis & { __dendriteVaultCache?: VaultCache };

export function loadVault(force = false): VaultIndex {
  const config = loadConfig();
  const root = resolveVaultPath(config);
  const files = collectFiles(root, [...config.folders.ideas, ...config.folders.concepts], config.folders.ignore);
  const signature = sha1(files.map((file) => `${file.rel}:${Math.round(file.mtimeMs)}:${file.size}`).sort().join("|"), 24);

  if (!force && globalCache.__dendriteVaultCache) {
    const cached = globalCache.__dendriteVaultCache;
    if (cached.root === root && cached.signature === signature) return cached.index;
  }

  const index = buildVaultIndex({ root, files, signature });
  if (!fs.existsSync(root)) index.warnings.push({ file: root, message: "vault path does not exist", severity: "error" });
  globalCache.__dendriteVaultCache = { root, signature, index };
  return index;
}

export function invalidateVaultCache(): void {
  globalCache.__dendriteVaultCache = undefined;
}

export function reindexVault(): VaultIndex {
  invalidateVaultCache();
  return loadVault(true);
}
