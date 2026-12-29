import { expect, test } from "@playwright/test";
import { PASSWORD, STRATEGY_OFFICE, signIn } from "./helpers";

test.describe("Signing in", () => {
  test("refuses a wrong password and says why", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(STRATEGY_OFFICE);
    await page.getByLabel("Password").fill(`${PASSWORD}-wrong`);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByText("That email and password do not match."),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("opens the Command Centre, survives a reload, and signs out", async ({
    page,
  }) => {
    await signIn(page, STRATEGY_OFFICE);
    await expect(
      page.getByRole("link", { name: "Overview", exact: true }),
    ).toBeVisible();

    // The session is kept across a reload (refresh cookie).
    await page.reload();
    await expect(page.locator("aside nav")).toBeVisible();

    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);

    // Signed out means signed out: the app sends you back to sign in.
    await page.goto("/projects");
    await expect(page).toHaveURL(/\/login/);
  });

  test("sends someone to the page they asked for after signing in", async ({
    page,
  }) => {
    await page.goto("/projects");
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Email").fill(STRATEGY_OFFICE);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/projects$/);
  });
});
