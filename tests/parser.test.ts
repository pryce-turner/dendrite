import { describe, expect, it } from "vitest";
import { loadConfig } from "../lib/config";
import { cardHash, extractWikilinks, parseNote } from "../lib/vault/parse";

const harvest = loadConfig().harvest;
const parse = (raw: string, relPath = "ideas/physics/example.md") =>
  parseNote(raw, { relPath, harvest, ideasFolders: ["ideas"], conceptsFolders: ["concepts"] });

const VALID = `---
domain: physics
tags: [mechanics, energy]
created: 2026-11-11
sources: ["https://example.com"]
prereqs: ["[[Kinetic energy]]"]
id: conservation-of-energy
aliases: [Energy conservation]
---

# Conservation of energy

> Hook: Energy is never created or destroyed, only transformed.

## Key points
- Total energy stays constant.
- Energy converts between forms.
  This continuation belongs to the second point.
- Friction converts motion to heat.

## Quiz
### Q: A block stops due to friction. What happens to its energy?
- [x] It becomes thermal energy
- [ ] It is destroyed
- [ ] It becomes mass
Explanation: Friction converts motion into heat.

### Q: What stays constant in an isolated system?
- [x] Total energy
- [ ] Temperature
- [ ] Speed
Why: No energy crosses the boundary.

### Q: Which is a form of energy?
- [x] Kinetic
- [ ] Mass
- [ ] Velocity
Explanation: Kinetic energy is energy of motion.

## Go deeper
Energy bookkeeping is like double-entry accounting.

A second paragraph with more intuition.

## Related
- [[Kinetic energy]] — related
- [[Thermodynamics first law]]
`;

describe("parseNote", () => {
  it("parses frontmatter, sections, links, and questions", () => {
    const note = parse(VALID);
    expect(note.id).toBe("conservation-of-energy");
    expect(note.title).toBe("Conservation of energy");
    expect(note.domain).toBe("physics");
    expect(note.tags).toEqual(["mechanics", "energy"]);
    expect(note.hook).toBe("Energy is never created or destroyed, only transformed.");
    expect(note.keyPoints).toHaveLength(3);
    expect(note.keyPoints[1]).toContain("This continuation belongs");
    expect(note.questions).toHaveLength(3);
    expect(note.questions[1].explanation).toBe("No energy crosses the boundary.");
    expect(note.related).toHaveLength(2);
    expect(note.deepDive).toContain("double-entry accounting");
    expect(note.deepDive).toContain("second paragraph");
    expect(note.errors).toEqual([]);
  });

  it("keeps the hash stable when options are reordered", () => {
    const reordered = VALID.replace(
      `- [x] It becomes thermal energy\n- [ ] It is destroyed\n- [ ] It becomes mass`,
      `- [ ] It is destroyed\n- [ ] It becomes mass\n- [x] It becomes thermal energy`,
    );
    const a = parse(VALID).questions[0];
    const b = parse(reordered).questions[0];
    expect(a.hash).toBe(b.hash);
    expect(b.correctIndex).toBe(2);
  });

  it("falls back to the first sentence of the first key point", () => {
    const note = parse(`---\ndomain: physics\n---\n# Test\n\n## Key points\n- Energy moves. It also transforms.\n- Another point.\n`);
    expect(note.hook).toBe("Energy moves.");
  });

  it("skips malformed questions and reports errors", () => {
    const note = parse(`---
domain: physics
id: broken
---
# Broken

## Key points
- One.

## Quiz
### Q: Two correct?
- [x] A
- [x] B
- [ ] C

### Q: Only one option?
- [x] A

### Q: Good?
- [x] A
- [ ] B
- [ ] C
Explanation: Fine.
`);
    expect(note.questions).toHaveLength(1);
    expect(note.questions[0].prompt).toBe("Good?");
    expect(note.errors.some((error) => error.includes("2 correct options"))).toBe(true);
    expect(note.errors.some((error) => error.includes("at least 2 options"))).toBe(true);
  });

  it("flags an idea without key points or quiz", () => {
    const note = parse(`---\ndomain: rust\nid: empty\n---\n# Empty\n`);
    expect(note.errors).toContain("idea has no Key points section");
    expect(note.errors).toContain("idea has no valid Cards or Quiz questions");
  });

  it("falls back to parent folder then general for domain", () => {
    const physics = parse(`# Note\n\n## Key points\n- A.\n\n## Quiz\n### Q: Q?\n- [x] A\n- [ ] B\n`, "ideas/physics/name.md");
    expect(physics.domain).toBe("physics");
    const general = parse(`# Note\n\n## Key points\n- A.\n\n## Quiz\n### Q: Q?\n- [x] A\n- [ ] B\n`, "ideas/name.md");
    expect(general.domain).toBe("general");
    expect(general.warnings.some((warning) => warning.includes("missing \"domain\""))).toBe(true);
  });

  it("parses flash cards with multi-paragraph explanations and highlight ids", () => {
    const note = parse(`---
domain: stats
id: rank-tests
---
# Rank tests

## Key points
- Ranks trade power for robustness.
- Ties need a correction.
- Medians are not what they compare.

## Cards
### Kruskal-Wallis
A rank-based test of whether three or more groups come from the same distribution.

The non-parametric counterpart of one-way ANOVA.

### Rarefaction
Subsampling every sample to the same read depth before comparing diversity.
Highlight: 0c0cdaf1-2648-486a-9383-db64a09341a3

### Empty card

## Related
- [[Statistics]]
`);
    expect(note.cards).toHaveLength(2);
    expect(note.cards[0]).toMatchObject({
      concept: "Kruskal-Wallis",
      explanation: "A rank-based test of whether three or more groups come from the same distribution.\n\nThe non-parametric counterpart of one-way ANOVA.",
      highlightId: null,
      hash: cardHash("kruskal-wallis"),
    });
    expect(note.cards[1].highlightId).toBe("0c0cdaf1-2648-486a-9383-db64a09341a3");
    expect(note.cards[1].explanation).not.toContain("Highlight");
    expect(note.errors).toEqual([expect.stringContaining('skipped card "Empty card"')]);
    expect(note.questions).toHaveLength(0);
  });

  it("keeps a card's key when only its explanation changes", () => {
    const base = `# N

## Key points
- A.

## Cards
### Leiden clustering
`;
    const first = parse(`${base}Optimises modularity with refinement.
`);
    const second = parse(`${base}A community-detection algorithm that guarantees connected clusters.
`);
    expect(first.cards[0].hash).toBe(second.cards[0].hash);
  });

  it("treats concept hubs as valid without quiz sections", () => {
    const note = parse(`---\ndomain: physics\n---\n# Energy\n\nA hub for [[Kinetic energy]].\n\n## Related\n- [[Kinetic energy]]\n`, "concepts/Energy.md");
    expect(note.isConcept).toBe(true);
    expect(note.errors).toEqual([]);
  });
});

describe("extractWikilinks", () => {
  it("supports aliases, headings, and embeds", () => {
    const refs = extractWikilinks("[[A]] [[B|bee]] [[C#Part]] [[D#Part|dee]] ![[image.png]]");
    expect(refs).toHaveLength(5);
    expect(refs[1]).toMatchObject({ target: "B", label: "bee" });
    expect(refs[3]).toMatchObject({ target: "D", heading: "Part", label: "dee" });
  });
});
