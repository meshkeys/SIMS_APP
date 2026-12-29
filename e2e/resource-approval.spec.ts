import { expect, test } from "@playwright/test";
import { STRATEGY_OFFICE, apiAs, email, signIn } from "./helpers";

/**
 * A resource request goes to the project's approver, who decides it in the
 * browser (slice 51i, ADR-079). The project is set up through the API; the
 * decision is made on the page.
 */
test("the project's approver approves a resource request", async ({
  page,
  request,
}) => {
  const office = await apiAs(request, STRATEGY_OFFICE);
  const approver = await office.member("Ibrahim Musa");
  const project = await office.post("/projects", {
    name: `Browser test project ${Date.now()}`,
    approverId: approver,
  });
  await office.post(`/projects/${project.id}/budget-lines`, {
    category: "Equipment",
    budgeted: 100_000_000,
  });
  // 5% of the budget: within the approver's default limit of 10%.
  await office.post(`/projects/${project.id}/resources`, {
    name: "Laptops for the branch team",
    type: "EQUIPMENT",
    quantity: 10,
    estimatedCost: 5_000_000,
  });

  await signIn(page, email("Ibrahim Musa"));
  await page.goto(`/projects/${project.id}`);
  const row = page
    .locator("li")
    .filter({ hasText: "Laptops for the branch team" });
  await expect(row.getByText(/Goes to Ibrahim Musa/)).toBeVisible();

  await row.getByRole("button", { name: "Decide" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Decide: Laptops for the branch team",
  });
  await dialog.getByLabel("Note for the requester").fill("Order this week.");
  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(dialog).toBeHidden();

  await expect(row.getByText("Approved", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: "Decide" })).toHaveCount(0);
});
