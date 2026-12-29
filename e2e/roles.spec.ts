import { expect, test } from "@playwright/test";
import { BOARD_CHAIR, STRATEGY_OFFICE, signIn } from "./helpers";

/** The menu follows each person's roles (chapter 18). */
test.describe("What each role sees", () => {
  test("the Strategy Office has Administration", async ({ page }) => {
    await signIn(page, STRATEGY_OFFICE);
    const menu = page.locator("aside nav");
    await expect(
      menu.getByRole("link", { name: "Administration" }),
    ).toBeVisible();
    await expect(menu.getByRole("link", { name: "Reports" })).toBeVisible();
  });

  test("the Board does not have Administration", async ({ page }) => {
    await signIn(page, BOARD_CHAIR);
    const menu = page.locator("aside nav");
    await expect(
      menu.getByRole("link", { name: "Strategy map" }),
    ).toBeVisible();
    await expect(
      menu.getByRole("link", { name: "Administration" }),
    ).toHaveCount(0);
  });
});
