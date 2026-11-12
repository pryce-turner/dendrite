import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildVaultIndex } from "../lib/vault";
import type { VaultIndex } from "../lib/types";

const tempDirs: string[] = [];

function makeVault(files: Record<string, string>): VaultIndex {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kf-graph-"));
  tempDirs.push(root);
  const entries = Object.entries(files).map(([rel, content]) => {
    const absolute = path.join(root, rel);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content, "utf8");
    const stat = fs.statSync(absolute);
    return { rel: rel.split(path.sep).join("/"), absolute, mtimeMs: stat.mtimeMs, size: stat.size };
  });
  return buildVaultIndex({ root, files: entries, signature: "test" });
}

function note(input: { title: string; id: string; domain?: string; body?: string; related?: string[]; prereqs?: string[]; aliases?: string[] }): string {
  return `---
domain: ${input.domain ?? "physics"}
id: ${input.id}
${input.aliases ? `aliases: [${input.aliases.join(", ")}]` : ""}
${input.prereqs ? `prereqs: [${input.prereqs.map((item) => `"[[${item}]]"`).join(", ")}]` : ""}
---
# ${input.title}

${input.body ?? "An idea."}

## Key points
- A point.

## Quiz
### Q: Which one?
- [x] A
- [ ] B

## Related
${(input.related ?? []).map((link) => `- [[${link}]]`).join("\n")}
`;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("graph building", () => {
  it("resolves case-insensitive titles, headings, filenames, and aliases", () => {
    const vault = makeVault({
      "ideas/physics/Alpha.md": note({ title: "Alpha", id: "alpha", body: "Links [[beta]], [[GAMMA#Section|g]], [[B]], and a broken [[Missing note]].", related: ["Gamma"], prereqs: ["Delta"] }),
      "ideas/physics/Beta.md": note({ title: "Beta", id: "beta", aliases: ["B"] }),
      "ideas/physics/Gamma.md": note({ title: "Gamma", id: "gamma" }),
      "ideas/physics/Delta.md": note({ title: "Delta", id: "delta" }),
    });
    const edges = vault.graph.edges.filter((edge) => edge.from === "alpha");
    expect(edges.some((edge) => edge.to === "beta")).toBe(true);
    expect(edges.find((edge) => edge.to === "delta")?.weight).toBe(4);
    expect(edges.find((edge) => edge.to === "gamma")?.weight).toBe(3);
    expect(vault.graph.prereqs.alpha).toEqual(["delta"]);
    expect(vault.warnings.some((warning) => warning.severity === "error" && warning.message.includes("Missing note"))).toBe(true);
  });

  it("makes adjacency bidirectional and merges duplicate edges", () => {
    const vault = makeVault({
      "ideas/physics/Alpha.md": note({ title: "Alpha", id: "alpha", body: "See [[Beta]].", related: ["Beta"] }),
      "ideas/physics/Beta.md": note({ title: "Beta", id: "beta" }),
    });
    const alphaToBeta = vault.graph.edges.find((edge) => edge.from === "alpha" && edge.to === "beta");
    expect(alphaToBeta?.weight).toBe(3);
    expect(alphaToBeta?.kinds).toEqual(expect.arrayContaining(["related", "body"]));
    expect(vault.graph.adjacency.beta.some((edge) => edge.from === "alpha")).toBe(true);
  });

  it("detects duplicate ids and lists domains", () => {
    const vault = makeVault({
      "ideas/physics/A.md": note({ title: "Same", id: "duplicate" }),
      "ideas/physics/B.md": note({ title: "Other", id: "duplicate" }),
      "ideas/economics/C.md": note({ title: "C", id: "c", domain: "economics" }),
      "concepts/Hub.md": `---\ndomain: physics\n---\n# Hub\n\nA hub linking [[A]].\n`,
    });
    expect(vault.warnings.some((warning) => warning.message.includes("duplicate note id"))).toBe(true);
    expect(vault.domains).toEqual(["economics", "physics"]);
    expect(vault.feedNotes.map((item) => item.id).sort()).toEqual(["c", "duplicate", "duplicate"]);
  });
});
