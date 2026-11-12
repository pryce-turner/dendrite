import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { answerQuiz, completeQuiz, getFeedPage, markSeen, startQuiz } from "../lib/service";
import { resetStoreForTests } from "../lib/store";
import { invalidateVaultCache, loadVault } from "../lib/vault";

const tempDirs: string[] = [];
const originalVault = process.env.KNOWLEDGE_VAULT_PATH;
const originalData = process.env.DATA_DIR;

function noteMarkdown(index: number, count: number): string {
  return `---
domain: physics
id: note-${index}
tags: [test]
---

# Test note ${index}

> Hook: A compact hook for note ${index}.

## Key points
- First point for note ${index}.
- Second point for note ${index}.
- Third point for note ${index}.

## Quiz
### Q: Which option is correct for note ${index} Q1?
- [x] Alpha ${index}
- [ ] Beta ${index}
- [ ] Gamma ${index}
Explanation: Alpha is right.

### Q: Which option is correct for note ${index} Q2?
- [x] Delta ${index}
- [ ] Epsilon ${index}
- [ ] Zeta ${index}
Explanation: Delta is right.

### Q: Which option is correct for note ${index} Q3?
- [x] Eta ${index}
- [ ] Theta ${index}
- [ ] Iota ${index}
Explanation: Eta is right.

## Related
- [[Test note ${(index + 1) % count}]]
`;
}

function setupVault(count = 9): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kf-service-"));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, "ideas", "physics"), { recursive: true });
  for (let index = 0; index < count; index++) {
    fs.writeFileSync(path.join(root, "ideas", "physics", `note-${index}.md`), noteMarkdown(index, count), "utf8");
  }
  process.env.KNOWLEDGE_VAULT_PATH = root;
  process.env.DATA_DIR = path.join(root, "data");
  resetStoreForTests();
  invalidateVaultCache();
  return root;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (originalVault === undefined) delete process.env.KNOWLEDGE_VAULT_PATH;
  else process.env.KNOWLEDGE_VAULT_PATH = originalVault;
  if (originalData === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalData;
  resetStoreForTests();
  invalidateVaultCache();
});

describe("vault reloading", () => {
  it("picks up new notes without a restart", () => {
    const root = setupVault(1);
    expect(loadVault().feedNotes).toHaveLength(1);
    fs.writeFileSync(path.join(root, "ideas", "physics", "note-new.md"), noteMarkdown(99, 2).replace("id: note-99", "id: note-new"), "utf8");
    expect(loadVault().feedNotes).toHaveLength(2);
  });
});

describe("feed service", () => {
  it("gates, persists across refresh, and resumes after completion", async () => {
    const root = setupVault();
    await markSeen("note-0");
    const first = await getFeedPage(8);
    expect(first.locked).toBe(true);
    expect(first.items.filter((item) => item.type === "idea")).toHaveLength(5);
    const gate = first.items.find((item) => item.type === "quiz");
    expect(gate && gate.type === "quiz" ? gate.questionCount : 0).toBe(3);

    resetStoreForTests();
    const refreshed = await getFeedPage(8);
    expect(refreshed.locked).toBe(true);
    expect(refreshed.items).toHaveLength(1);
    expect(refreshed.items[0].type).toBe("quiz");

    const started = await startQuiz();
    expect(started.quiz.total).toBe(3);
    for (let index = 0; index < started.quiz.total; index++) {
      await answerQuiz({ quizId: started.quiz.id, questionIndex: index, selectedIndex: started.quiz.questions[index].options.length - 1, elapsedMs: 1200 });
    }
    const summary = await completeQuiz({ quizId: started.quiz.id });
    expect(summary.score).toBeLessThan(3);
    const resumed = await getFeedPage(8);
    expect(resumed.locked).toBe(false);
    expect(resumed.items.some((item) => item.type === "idea")).toBe(true);
    const state = JSON.parse(fs.readFileSync(path.join(root, "data", "state.json"), "utf8")) as { cards: Record<string, unknown>; reviews: unknown[] };
    expect(Object.keys(state.cards).length).toBeGreaterThanOrEqual(3);
    expect(state.reviews.length).toBeGreaterThanOrEqual(3);
  });
});
