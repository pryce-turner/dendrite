import { expect, test, type Locator } from "@playwright/test";

/** Reveal each card and rate it Forgot, the worst case for unlocking. */
async function reviewAllForgot(gate: Locator, total = 3) {
  for (let index = 0; index < total; index++) {
    // Wait for the card itself: right after "Start" the gate still shows the
    // intro while /api/quiz/start is in flight.
    await expect(gate.getByRole("button", { name: "Show answer" })).toBeVisible();
    await expect(gate.getByTestId("card-front")).not.toBeEmpty();
    await gate.getByRole("button", { name: "Show answer" }).click();
    await expect(gate.getByTestId("card-back")).not.toBeEmpty();
    await gate.getByRole("group", { name: "Rate your recall" }).getByRole("button", { name: /^Forgot/ }).click();
  }
}

test("gate cannot be scrolled past and feed resumes after rating every card Forgot", async ({ page }) => {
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
  await reviewAllForgot(gate);
  await expect(gate.getByText("Action potential complete", { exact: true })).toBeVisible();
  await expect(page.getByText("Action potential required to continue")).toHaveCount(0);
  await expect.poll(async () => page.getByTestId("idea-post").count(), { timeout: 15_000 }).toBeGreaterThan(initialIdeas);
});

test("continue reading scrolls past the finished gate", async ({ page }) => {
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
  await reviewAllForgot(gate);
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
