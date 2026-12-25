import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const step = async (page: Page, action = "step") => {
  const res = await page.request.post(
    "/api/test/" + process.env.KB_CONTROL + "/" + action,
  );
  expect(res.ok()).toBeTruthy();
  return res.json();
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const go = async (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
const ready = async (page: Page) => {
  await page.goto("/");
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
};
async function audit(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
}
test("score advances over native socket, pause, resume and desktop accessibility", async ({
  page,
}) => {
  let socket = false;
  page.on("websocket", () => {
    socket = true;
  });
  await ready(page);
  expect(socket).toBe(true);
  await expect(page.getByText(/Fallback/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/desktop.png" });
  const before = await page.locator(".entry").first().innerText();
  await button(page, "Pause").click();
  const ball = await step(page);
  await expect(page.locator(".total b").last()).toHaveText(
    ball.score + "/" + ball.wickets,
  );
  expect(await page.locator(".entry").first().innerText()).toBe(before);
  await button(page, "Jump to live").click();
  await expect(page.locator(".entry").first()).not.toHaveText(before);
  await audit(page);
});
test("signup, prediction, settlement, sign out, login, chat and grounded Ask", async ({
  page,
}) => {
  await ready(page);
  await button(page, "Sign in").click();
  await button(page, "Create account").click();
  await page.getByLabel("Display name").fill("Boundary Fan");
  const email = `fan-${Date.now()}@example.com`;
  const password = "Browser-test-784!";

  const credentials = async () => {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
  };
  await credentials();
  await page
    .getByRole("dialog")
    .getByRole("button", {
      name: "Create fan account",
      exact: true,
    })
    .click();

  // Verify that account creation succeeded.
  await expect(page.getByRole("dialog")).not.toBeVisible({ timeout: 15000 });

  // Verify authenticated UI.
  await expect(page.locator(".user-menu > button")).toBeVisible({
    timeout: 15000,
  });

  // Explicitly navigate to the prediction page.
  await go(page, "Predict");

  // Verify that the prediction option is available.
  const predictionOption = button(page, "6-10");

  await expect(predictionOption).toBeVisible({
    timeout: 15000,
  });

  await expect(predictionOption).toBeEnabled();

  await predictionOption.click();

  const lockButton = button(page, "Lock prediction");

  await expect(lockButton).toBeEnabled();
  await lockButton.click();

  await expect(page.getByText(/Prediction saved/)).toBeVisible();
  await step(page, "settle");
  await expect(page.getByText(/Your rank #1/)).toBeVisible();
  await page.locator(".user-menu > button").click();
  await button(page, "Sign out").click();
  await button(page, "Sign in").click();
  await credentials();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(page.locator(".user-menu > button")).toBeVisible();
  await go(page, "Chat");
  await page.getByLabel("Chat message").fill("blocked test");
  await button(page, "Send message").click();
  await expect(page.getByText(/Message blocked/)).toBeVisible();
  await page.getByLabel("Chat message").fill("That was a fine over!");
  await button(page, "Send message").click();
  await expect(page.getByText("That was a fine over!")).toBeVisible();
  await go(page, "Ask AI");
  await button(page, "Who is the top scorer?").click();
  await expect(page.locator("blockquote")).toContainText("leads with");
  await page.getByLabel("Match question").fill("Weather at the stadium?");
  await button(page, "Ask question").click();
  await expect(page.locator("blockquote")).toContainText("unavailable");
});
test("unavailable API, retry, offline snapshot and reconnect", async ({
  page,
  context,
}) => {
  await page.route("**/api/matches", (r) =>
    r.fulfill({ status: 503, json: { error: "down" } }),
  );
  await page.goto("/");
  await expect(button(page, "Retry")).toBeVisible();
  await page.unroute("**/api/matches");
  await button(page, "Retry").click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText("offline", { exact: true })).toBeVisible();
  await expect(page.locator(".total b").first()).toBeVisible();
  const ball = await step(page);
  await context.setOffline(false);
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await expect(page.locator(".total b").last()).toHaveText(
    ball.score + "/" + ball.wickets,
  );
});
test("mobile routes, keyboard, recap, scorecard and narrow widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await button(page, "Sign in").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Email")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "Sign in")).toBeFocused();
  await step(page, "finish");
  await expect(page.getByText(/recap/)).toBeVisible();
  await expect(page.locator(".recap li")).toHaveCount(3);
  await page.keyboard.press("Tab");
  await page.mouse.click(4, 4);
  await page.screenshot({ path: "test-results/mobile.png" });
  await audit(page);
  for (const name of [
    "Scorecard",
    "Insights",
    "Predict",
    "Chat",
    "Ask AI",
    "Live",
  ]) {
    await go(page, name);
    await expect(page.locator("main")).toBeFocused();
    await audit(page);
    if (name === "Scorecard") {
      await page.locator("summary").first().click();
      await expect(page.locator("details").first()).not.toHaveAttribute(
        "open",
        "",
      );
    }
    if (name === "Insights")
      await expect(page.locator(".recharts-surface").first()).toBeVisible();
    for (const width of [320, 390, 768, 1024, 1440, 390]) {
      await page.setViewportSize({ width, height: 800 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        name + " " + width,
      ).toBeLessThanOrEqual(width);
    }
  }
  await page.evaluate(() => window.scrollTo(0, 600));
  expect((await page.locator(".score").boundingBox())?.y).toBeLessThan(3);
});
