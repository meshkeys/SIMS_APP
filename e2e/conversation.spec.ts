import { expect, test } from "@playwright/test";
import { BOARD_CHAIR, apiAs, signIn } from "./helpers";

/** The Board follows an initiative and comments on it (ADR-082). */
test("the Board chair reads an initiative's conversation and comments", async ({
  page,
  request,
}) => {
  const api = await apiAs(request, BOARD_CHAIR);
  const list = await api.get("/initiatives?q=DIG-004");
  const items = Array.isArray(list) ? list : list.items;
  const initiative = items.find((i: { code: string }) => i.code === "DIG-004");
  expect(initiative, "DIG-004 in the demo").toBeTruthy();

  await signIn(page, BOARD_CHAIR);
  await page.goto(`/initiatives/${initiative.id}?tab=conversation`);
  const card = page.getByRole("region", { name: "Conversation" });
  await expect(
    card.getByRole("article", { name: /^Update for / }).first(),
  ).toBeVisible();

  const remark = `Good progress; keep the Board posted (${Date.now()}).`;
  await card.getByRole("combobox", { name: "Kind" }).selectOption("COMMENT");
  await card.getByRole("textbox", { name: /Your comment/ }).fill(remark);
  await card.getByRole("button", { name: "Comment" }).click();

  const stream = card.getByRole("list", { name: "Conversation" });
  await expect(stream.locator(":scope > li").last()).toContainText(remark);
});
