import matter from "gray-matter";
import path from "node:path";
import type { FlashCard, HarvestConfig, ParsedNote, QuizQuestion, WikilinkRef } from "../types";
import { asStringArray, firstSentence, normalizeKey, sha1, slugify, stripMarkdown, unique } from "../utils";

const WIKILINK_RE = /!?\[\[([^\]]+)\]\]/g;

export function extractWikilinks(text: string): WikilinkRef[] {
  const refs: WikilinkRef[] = [];
  for (const match of text.matchAll(WIKILINK_RE)) {
    const raw = match[0];
    let inner = match[1].trim();
    if (!inner) continue;
    let label: string | null = null;
    let heading: string | null = null;
    const pipe = inner.indexOf("|");
    if (pipe !== -1) {
      label = inner.slice(pipe + 1).trim() || null;
      inner = inner.slice(0, pipe).trim();
    }
    const hash = inner.indexOf("#");
    if (hash !== -1) {
      heading = inner.slice(hash + 1).trim() || null;
      inner = inner.slice(0, hash).trim();
    }
    if (!inner) continue;
    refs.push({ target: inner, label, heading, raw });
  }
  return refs;
}

export function refsFromFrontmatter(value: unknown): WikilinkRef[] {
  const result: WikilinkRef[] = [];
  for (const item of asStringArray(value)) {
    if (item.includes("[[")) result.push(...extractWikilinks(item));
    else if (item.trim()) {
      result.push({
        target: item.replace(/^\[|\]$/g, "").trim(),
        label: null,
        heading: null,
        raw: `[[${item.trim()}]]`,
      });
    }
  }
  return result;
}

interface Heading {
  index: number;
  level: number;
  text: string;
}

function findHeadings(lines: string[]): Heading[] {
  const headings: Heading[] = [];
  lines.forEach((line, index) => {
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match) {
      headings.push({
        index,
        level: match[1].length,
        text: stripMarkdown(match[2]).replace(/:$/, "").trim(),
      });
    }
  });
  return headings;
}

function matchesAlias(text: string, aliases: string[]): boolean {
  const normalized = normalizeKey(text).replace(/:$/, "");
  return aliases.some((alias) => normalizeKey(alias).replace(/:$/, "") === normalized);
}

function sectionBounds(headings: Heading[], heading: Heading, totalLines: number) {
  const next = headings.find((candidate) => candidate.index > heading.index && candidate.level <= heading.level);
  return { start: heading.index + 1, end: next ? next.index : totalLines };
}

function stripCodeFences(content: string): string {
  return content.replace(/```[\s\S]*?```/g, "").replace(/~~~[\s\S]*?~~~/g, "");
}

function parseKeyPoints(lines: string[], headings: Heading[], harvest: HarvestConfig): string[] {
  const heading = headings.find((candidate) => candidate.level >= 2 && matchesAlias(candidate.text, harvest.keyPoints));
  if (!heading) return [];
  const { start, end } = sectionBounds(headings, heading, lines.length);
  const points: string[] = [];
  let current: string | null = null;
  for (let i = start; i < end; i++) {
    const line = lines[i];
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) {
      const text = bullet[1];
      if (/^\[[ xX]\]\s+/.test(text)) continue;
      if (current) points.push(stripMarkdown(current));
      current = text;
    } else if (current && /^\s{2,}\S/.test(line) && line.trim()) {
      current += ` ${line.trim()}`;
    } else if (line.trim()) {
      if (current) points.push(stripMarkdown(current));
      current = null;
    } else if (current) {
      points.push(stripMarkdown(current));
      current = null;
    }
  }
  if (current) points.push(stripMarkdown(current));
  return points.filter((point) => point.length > 0);
}

function parseHook(content: string, keyPoints: string[], harvest: HarvestConfig): string {
  const aliases = harvest.hook.map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(
    `^\\s*>?\\s*(?:\\*\\*)?(?:${aliases.join("|")})(?:\\*\\*)?\\s*:\\s*(.+)$`,
    "im",
  );
  const match = content.match(pattern);
  if (match?.[1]) {
    const hook = stripMarkdown(match[1]);
    if (hook) return hook;
  }
  return keyPoints[0] ? firstSentence(keyPoints[0]) : "";
}

function parseQuestions(
  lines: string[],
  headings: Heading[],
  harvest: HarvestConfig,
  noteTitle: string,
): { questions: QuizQuestion[]; errors: string[]; warnings: string[] } {
  const questions: QuizQuestion[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const quizHeadings = headings.filter(
    (candidate) => candidate.level >= 2 && matchesAlias(candidate.text, harvest.quiz),
  );
  if (quizHeadings.length === 0) return { questions, errors, warnings };

  const questionAliases = harvest.question.map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const questionStart = new RegExp(`^#{1,6}\\s*(?:${questionAliases})\\s*[:.-]?\\s*(.*)$`, "i");
  const explanationAliases = harvest.explanation.map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const explanationPattern = new RegExp(`^\\s*(?:\\*\\*)?(?:${explanationAliases})(?:\\*\\*)?\\s*:\\s*(.+)$`, "i");
  const seenHashes = new Set<string>();

  for (const quizHeading of quizHeadings) {
    const { start, end } = sectionBounds(headings, quizHeading, lines.length);
    let block: { promptLines: string[]; lines: string[]; startLine: number } | null = null;

    const flush = () => {
      if (!block) return;
      const headingMatch = block.promptLines[0]?.match(questionStart);
      const headingPrompt = headingMatch ? stripMarkdown(headingMatch[1]) : "";
      const promptExtra: string[] = [];
      const options: string[] = [];
      const checked: number[] = [];
      let explanation: string | null = null;
      let optionStarted = false;

      for (const line of block.lines) {
        const option = line.match(/^\s*[-*+]\s*\[([ xX])\]\s*(.+)$/);
        if (option) {
          optionStarted = true;
          if (option[1].toLowerCase() === "x") checked.push(options.length);
          options.push(stripMarkdown(option[2]));
          continue;
        }
        const expl = line.match(explanationPattern);
        if (expl) {
          explanation = stripMarkdown(expl[1]);
          continue;
        }
        if (!optionStarted && line.trim()) promptExtra.push(stripMarkdown(line));
      }

      const continuation = promptExtra.filter(Boolean).join(" ");
      const prompt = [headingPrompt, continuation].filter(Boolean).join(" ").trim();
      const lineLabel = `line ${block.startLine + 1}`;
      if (!prompt) errors.push(`${lineLabel}: skipped a quiz question with no prompt`);
      else if (options.length < 2) errors.push(`${lineLabel}: skipped quiz question "${prompt}" — needs at least 2 options`);
      else if (checked.length !== 1) {
        errors.push(`${lineLabel}: skipped quiz question "${prompt}" — found ${checked.length} correct options (need exactly 1)`);
      } else if (options.some((option) => !option)) {
        errors.push(`${lineLabel}: skipped quiz question "${prompt}" — empty option`);
      } else {
        const correctIndex = checked[0];
        const correctText = options[correctIndex];
        const hash = sha1(
          [normalizeKey(prompt), options.map(normalizeKey).sort().join("|"), normalizeKey(correctText)].join("::"),
          16,
        );
        if (seenHashes.has(hash)) warnings.push(`duplicate quiz question in ${noteTitle}: "${prompt}"`);
        else {
          seenHashes.add(hash);
          if (options.length < 3) warnings.push(`quiz question "${prompt}" has only ${options.length} options`);
          questions.push({ hash, prompt, options, correctIndex, explanation });
        }
      }
      block = null;
    };

    for (let i = start; i < end; i++) {
      const line = lines[i];
      if (questionStart.test(line)) {
        flush();
        block = { promptLines: [line], lines: [], startLine: i };
      } else if (block) {
        if (/^#{1,6}\s+/.test(line) && !explanationPattern.test(line)) continue;
        block.lines.push(line);
      }
    }
    flush();
  }

  return { questions, errors, warnings };
}

function escapeAliases(aliases: string[]): string {
  return aliases.map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
}

/** Stable review key for a card: the concept alone, so the explanation can be
 *  reworded without losing review history. */
export function cardHash(concept: string): string {
  return sha1(`card::${normalizeKey(concept)}`, 16);
}

/**
 * `## Cards` holds one `### <concept>` heading per card; the lines under it,
 * up to the next heading, are the explanation. An optional
 * `Highlight: <interest id>` line ties the card to the highlight it came from.
 */
function parseCards(
  lines: string[],
  headings: Heading[],
  harvest: HarvestConfig,
  noteTitle: string,
): { cards: FlashCard[]; errors: string[]; warnings: string[] } {
  const cards: FlashCard[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const highlightPattern = new RegExp(`^\\s*(?:\\*\\*)?(?:${escapeAliases(harvest.highlight)})(?:\\*\\*)?\\s*:\\s*(\\S+)\\s*$`, "i");
  const seen = new Set<string>();
  for (const section of headings.filter((candidate) => candidate.level === 2 && matchesAlias(candidate.text, harvest.cards))) {
    const { end } = sectionBounds(headings, section, lines.length);
    const cardHeadings = headings.filter((candidate) => candidate.index > section.index && candidate.index < end && candidate.level === 3);
    for (const heading of cardHeadings) {
      const bounds = sectionBounds(headings, heading, end);
      const stop = Math.min(bounds.end, end);
      const concept = heading.text.trim();
      let highlightId: string | null = null;
      const paragraphs: string[] = [];
      let current: string[] = [];
      const flush = () => {
        const text = current.map((line) => stripMarkdown(line)).filter(Boolean).join(" ");
        if (text) paragraphs.push(text);
        current = [];
      };
      for (let i = bounds.start; i < stop; i++) {
        const line = lines[i];
        const highlight = line.match(highlightPattern);
        if (highlight) {
          highlightId = highlight[1];
          continue;
        }
        if (!line.trim()) flush();
        else current.push(line.trim());
      }
      flush();
      const explanation = paragraphs.join("\n\n");
      const label = `line ${heading.index + 1}`;
      if (!concept) {
        errors.push(`${label}: skipped a card with no concept`);
        continue;
      }
      if (!explanation) {
        errors.push(`${label}: skipped card "${concept}" — no explanation under the heading`);
        continue;
      }
      const hash = cardHash(concept);
      if (seen.has(hash)) {
        warnings.push(`duplicate card in ${noteTitle}: "${concept}"`);
        continue;
      }
      seen.add(hash);
      if (explanation.length > 600) warnings.push(`card "${concept}" explanation is ${explanation.length} characters (keep cards under ~600)`);
      cards.push({ hash, concept, explanation, highlightId });
    }
  }
  return { cards, errors, warnings };
}

function parseDeepDive(lines: string[], headings: Heading[], harvest: HarvestConfig): string {
  const heading = headings.find((candidate) => candidate.level >= 2 && matchesAlias(candidate.text, harvest.deepDive));
  if (!heading) return "";
  const { start, end } = sectionBounds(headings, heading, lines.length);
  const paragraphs: string[] = [];
  let current: string[] = [];
  const flush = () => {
    const text = current.map((line) => stripMarkdown(line)).filter(Boolean).join(" ");
    if (text) paragraphs.push(text);
    current = [];
  };
  for (let i = start; i < end; i++) {
    const line = lines[i].trim();
    if (!line) flush();
    else current.push(line.replace(/^[-*+]\s+/, ""));
  }
  flush();
  return paragraphs.join("\n\n");
}

function parseRelated(lines: string[], headings: Heading[], harvest: HarvestConfig): WikilinkRef[] {
  const refs: WikilinkRef[] = [];
  for (const heading of headings) {
    if (heading.level < 2 || !matchesAlias(heading.text, harvest.related)) continue;
    const { start, end } = sectionBounds(headings, heading, lines.length);
    refs.push(...extractWikilinks(lines.slice(start, end).join("\n")));
  }
  return refs;
}

export interface ParseNoteOptions {
  relPath: string;
  harvest: HarvestConfig;
  ideasFolders: string[];
  conceptsFolders: string[];
}

export function parseNote(raw: string, options: ParseNoteOptions): ParsedNote {
  const warnings: string[] = [];
  const errors: string[] = [];
  let data: Record<string, unknown> = {};
  let content = raw;
  try {
    const parsed = matter(raw);
    data = parsed.data as Record<string, unknown>;
    content = parsed.content;
  } catch (error) {
    warnings.push(`invalid YAML frontmatter (${(error as Error).message})`);
  }

  const relPath = options.relPath.split(path.sep).join("/");
  const filename = path.basename(relPath);
  const dir = path.dirname(relPath) === "." ? "" : path.dirname(relPath).split("/");
  const isConcept = options.conceptsFolders.some((folder) => {
    const normalized = folder.replace(/^\.?\//, "").replace(/\/$/, "");
    return relPath.startsWith(`${normalized}/`);
  });

  let parent = "";
  const rootFolder = (isConcept ? options.conceptsFolders[0] : options.ideasFolders[0]) ?? "";
  const rootSegments = rootFolder.replace(/^\.?\//, "").replace(/\/$/, "").split("/").filter(Boolean);
  const relativeDir = dir.slice(rootSegments.length);
  if (relativeDir.length > 0) parent = relativeDir[relativeDir.length - 1] ?? "";

  const explicitDomain = typeof data.domain === "string" && data.domain.trim() ? data.domain.trim().toLowerCase() : "";
  const domain = explicitDomain || parent.toLowerCase() || "general";
  const domainSource: ParsedNote["domainSource"] = explicitDomain ? "frontmatter" : parent ? "folder" : "default";

  const lines = content.split(/\r?\n/);
  const headings = findHeadings(lines);
  const keyPoints = parseKeyPoints(lines, headings, options.harvest);

  const h1 = headings.find((heading) => heading.level === 1);
  const frontmatterTitle = typeof data.title === "string" && data.title.trim() ? data.title.trim() : "";
  const title = stripMarkdown(h1?.text ?? frontmatterTitle) || filename.replace(/\.md$/i, "");

  const hook = parseHook(content, keyPoints, options.harvest);
  const deepDive = parseDeepDive(lines, headings, options.harvest);
  const { questions, errors: questionErrors, warnings: questionWarnings } = parseQuestions(lines, headings, options.harvest, title);
  errors.push(...questionErrors);
  warnings.push(...questionWarnings);
  const { cards, errors: cardErrors, warnings: cardWarnings } = parseCards(lines, headings, options.harvest, title);
  errors.push(...cardErrors);
  warnings.push(...cardWarnings);

  const normalizedContent = stripCodeFences(content);
  const bodyLinks = extractWikilinks(normalizedContent);
  const related = parseRelated(lines, headings, options.harvest);
  const prereqLinks = refsFromFrontmatter(data.prereqs ?? data.prerequisites);

  const aliases = asStringArray(data.aliases);
  const id = typeof data.id === "string" && data.id.trim() ? data.id.trim() : slugify(filename.replace(/\.md$/i, ""));

  const createdRaw = data.created ?? data.date;
  const created =
    createdRaw instanceof Date
      ? createdRaw.toISOString().slice(0, 10)
      : typeof createdRaw === "string" && createdRaw.trim()
        ? createdRaw.trim()
        : null;

  if (!explicitDomain) {
    warnings.push(`missing "domain" in frontmatter; using "${domain}" from ${domainSource === "folder" ? "folder name" : "fallback"}`);
  }
  if (!isConcept && keyPoints.length === 0) errors.push("idea has no Key points section");
  if (!isConcept && questions.length === 0 && cards.length === 0) errors.push("idea has no valid Cards or Quiz questions");
  if (!isConcept && related.length + prereqLinks.length + bodyLinks.length === 0) {
    warnings.push("note has no wikilinks; it will be an orphan in the graph");
  }
  if (hook.length > 220) warnings.push("hook is longer than 220 characters");

  return {
    id,
    path: relPath,
    filename,
    title,
    domain,
    domainSource,
    tags: unique(asStringArray(data.tags).map((tag) => tag.replace(/^#/, ""))),
    created,
    sources: asStringArray(data.sources),
    aliases,
    hook,
    keyPoints,
    deepDive,
    questions,
    cards,
    related: dedupeRefs(related),
    prereqLinks: dedupeRefs(prereqLinks),
    bodyLinks: dedupeRefs(bodyLinks),
    isConcept,
    hasKeyPoints: keyPoints.length > 0,
    warnings,
    errors,
  };
}

function dedupeRefs(refs: WikilinkRef[]): WikilinkRef[] {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = `${normalizeKey(ref.target)}#${normalizeKey(ref.heading ?? "")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function isAssetLink(target: string): boolean {
  return /\.(png|jpe?g|gif|svg|webp|pdf|mp3|mp4|wav|ogg|webm|zip)$/i.test(target);
}
