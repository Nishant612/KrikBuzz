import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:8090/");
  await expect(page.getByText("Connected", { exact: true })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Email").fill(process.env.RELEASE_ADMIN_EMAIL);
  await page.getByLabel("Password").fill(process.env.RELEASE_ADMIN_PASSWORD);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Operations" })).toBeVisible({
    timeout: 15000,
  });
  for (const id of ["gateway-a", "gateway-b", "worker-jobs"])
    await expect(page.getByText(id, { exact: false }).first()).toBeVisible({
      timeout: 15000,
    });
  console.log(
    "PASS Chromium connected through edge, admin dashboard shows both gateways and worker",
  );
} finally {
  await browser.close();
}
