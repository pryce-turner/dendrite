import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { loadConfig } from "../lib/config";
import { parseNote } from "../lib/vault/parse";
import { SEEN_NOTE_IDS } from "./seed";

function knownQuestions(): Map<string, string> {
  const config = loadConfig();
  const vaultRoot = path.join(process.cwd(), "test-vault");
  const map = new Map<string, string>();
  for (const id of SEEN_NOTE_IDS) {
    const candidates = [
      path.join(vaultRoot, "ideas", "physics", `${id}.md`),
      path.join(vaultRoot, "ideas", "economics", `${id}.md`),
    ];
    const file = candidates.find((candidate) => fs.existsSync(candidate));
    if (!file) continue;
    const note = parseNote(fs.readFileSync(file, "utf8"), {
      relPath: path.relative(vaultRoot, file).split(path.sep).join("/"),
      harvest: config.harvest,
      ideasFolders: config.folders.ideas,
      conceptsFolders: config.folders.concepts,
    });
    for (const question of note.questions) map.set(question.prompt, question.options[question.correctIndex]);
  }
  return map;
}

test("gate cannot be scrolled past and feed resumes after a wrong answer", async ({ page }) => {
  const questions = knownQuestions();
  await page.goto("/");
  await expect(page.getByTestId("idea-post").first()).toBeVisible();
  const initialIdeas = await page.getByTestId("idea-post").count();

  const firstPost = page.getByTestId("idea-post").first();
  await firstPost.locator("button[aria-expanded]").click();
  await expect(firstPost.getByText("Key points", { exact: true })).toBeVisible();

  const gate = page.getByTestId("quiz-gate");
  await expect(gate).toBeVisible();
  await expect(page.getByText("Action potential required to continue")).toBeVisible();
  await gate.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 5000);
  await page.waitForTimeout(350);
  expect(await gate.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThanOrEqual(60);

  await gate.getByRole("button", { name: "Start action potential" }).click();
  for (let index = 0; index < 3; index++) {
    // Wait for the question itself: right after "Start" the h2 is still the
    // intro heading while /api/quiz/start is in flight.
    await expect(gate.locator("button.option-button").first()).toBeEnabled();
    const promptElement = gate.locator("h2");
    const prompt = (await promptElement.textContent())?.trim() ?? "";
    const correct = questions.get(prompt);
    expect(correct, `question "${prompt}" should come from a seen note`).toBeTruthy();
    const options = gate.locator("button.option-button");
    const texts = await options.allTextContents();
    const wrongIndex = texts.findIndex((text) => !text.includes(correct!));
    expect(wrongIndex).toBeGreaterThanOrEqual(0);
    await options.nth(wrongIndex).click();
    await expect(gate.getByText("Not quite", { exact: true })).toBeVisible();
    await gate.getByRole("button", { name: index < 2 ? "Next question" : "See results" }).click();
  }
  await expect(gate.getByText("Action potential complete", { exact: true })).toBeVisible();
  await expect(page.getByText("Action potential required to continue")).toHaveCount(0);
  await expect.poll(async () => page.getByTestId("idea-post").count(), { timeout: 15_000 }).toBeGreaterThan(initialIdeas);
});

test("continue reading scrolls past the finished gate", async ({ page }) => {
  const questions = knownQuestions();
  await page.goto("/");
  await expect(page.getByTestId("idea-post").first()).toBeVisible();
  const initialIdeas = await page.getByTestId("idea-post").count();

  const firstPost = page.getByTestId("idea-post").first();
  await firstPost.locator("button[aria-expanded]").click();
  await expect(firstPost.getByText("Key points", { exact: true })).toBeVisible();

  const gate = page.getByTestId("quiz-gate").first();
  await expect(gate).toBeVisible();
  await gate.scrollIntoViewIfNeeded();

  await gate.getByRole("button", { name: "Start action potential" }).click();
  for (let index = 0; index < 3; index++) {
    // Wait for the question itself: right after "Start" the h2 is still the
    // intro heading while /api/quiz/start is in flight.
    await expect(gate.locator("button.option-button").first()).toBeEnabled();
    const promptElement = gate.locator("h2");
    const prompt = (await promptElement.textContent())?.trim() ?? "";
    const correct = questions.get(prompt);
    expect(correct, `question "${prompt}" should come from a seen note`).toBeTruthy();
    const options = gate.locator("button.option-button");
    const texts = await options.allTextContents();
    const wrongIndex = texts.findIndex((text) => !text.includes(correct!));
    expect(wrongIndex).toBeGreaterThanOrEqual(0);
    await options.nth(wrongIndex).click();
    await expect(gate.getByText("Not quite", { exact: true })).toBeVisible();
    await gate.getByRole("button", { name: index < 2 ? "Next question" : "See results" }).click();
  }
  await expect(gate.getByText("Action potential complete", { exact: true })).toBeVisible();

  // A finished gate must stop acting as the lock anchor, otherwise the scroll
  // clamp keeps dragging the page back to a gate the reader has already passed.
  await expect(gate).toHaveAttribute("data-gate", "false");

  const before = await page.evaluate(() => window.scrollY);
  await gate.getByRole("button", { name: "Continue reading" }).click();
  await expect
    .poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 })
    .toBeGreaterThan(before + 40);

  await expect.poll(async () => page.getByTestId("idea-post").count(), { timeout: 15_000 }).toBeGreaterThan(initialIdeas);
  await expect(page.getByTestId("idea-post").nth(initialIdeas)).toBeInViewport();
});
