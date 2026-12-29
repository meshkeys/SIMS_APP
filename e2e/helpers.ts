import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** The API the browser tests start (playwright.config.ts). */
export const API = "http://localhost:3200/api/v1";
export const PASSWORD = "Meridian-demo-2026";

/** "Amara Bello" → amara.bello@meridian.example (the demo organisation). */
export const email = (name: string) => {
  const [first, ...rest] = name.toLowerCase().split(" ");
  return `${first}.${rest.join("-")}@meridian.example`;
};

export const STRATEGY_OFFICE = email("Amara Bello");
export const BOARD_CHAIR = email("Olumide Adeyemi");

/** Signs in through the sign-in page and waits for the app's menu. */
export async function signIn(page: Page, who: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(who);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("aside nav")).toBeVisible();
}

/** Calls the API as someone, for setting up what a test needs. */
export async function apiAs(request: APIRequestContext, who: string) {
  const login = await request.post(`${API}/auth/login`, {
    data: { email: who, password: PASSWORD },
  });
  expect(login.ok()).toBeTruthy();
  const { accessToken } = await login.json();
  const headers = { authorization: `Bearer ${accessToken}` };
  const send = async (
    method: "get" | "post" | "patch",
    path: string,
    data?: object,
  ) => {
    const res = await request[method](`${API}${path}`, { headers, data });
    expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBeTruthy();
    return res.json();
  };
  return {
    get: (path: string) => send("get", path),
    post: (path: string, data: object) => send("post", path, data),
    patch: (path: string, data: object) => send("patch", path, data),
    /** A member's id, by their full name. */
    async member(name: string): Promise<string> {
      const found = await send("get", `/members?q=${encodeURIComponent(name)}`);
      const list = Array.isArray(found) ? found : found.items;
      const m = list.find((x: { name: string }) => x.name === name);
      expect(m, `no member called ${name}`).toBeTruthy();
      return m.membershipId;
    },
  };
}
