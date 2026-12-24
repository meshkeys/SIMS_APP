/**
 * Helpers for the user guide's screenshots: sign in, open a page, put
 * numbered markers on parts of it, and save a picture. Used by
 * capture-screens.mjs.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

export const BASE = process.env.GUIDE_URL ?? "http://localhost:4174";
export const PASSWORD = process.env.GUIDE_PASSWORD ?? "Meridian-demo-2026";

const CHROME =
  process.env.CHROME_PATH ??
  "C:/Program Files/Google/Chrome/Application/chrome.exe";

export async function launch() {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1.25 },
  });
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export async function settle(page, ms = 900) {
  await page
    .waitForNetworkIdle({ idleTime: 400, timeout: 20000 })
    .catch(() => {});
  await pause(ms);
}

/** A fresh page signed in as this person, in light mode unless asked. */
export async function signIn(browser, email, { theme = "light" } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle0" });
  await page.evaluate((t) => localStorage.setItem("sims-theme", t), theme);
  await page.reload({ waitUntil: "networkidle0" });
  if (email) {
    await page.type("input[type=email]", email);
    await page.type("input[type=password]", PASSWORD);
    await page.click("button[type=submit]");
    await page.waitForSelector("aside nav", { timeout: 30000 });
    await settle(page);
  }
  return page;
}

export async function open(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page);
  await page.evaluate(() => window.scrollTo(0, 0));
}

/**
 * Finds an element in the page: by `selector`, by `label` (aria-label
 * start), or by the start of its text (the deepest element whose text
 * starts so). `up` widens to the enclosing card, row, or a selector.
 */
function finder() {
  window.__guideFind = (q) => {
    const norm = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    let hits;
    if (q.selector) hits = [...document.querySelectorAll(q.selector)];
    else if (q.label)
      hits = [...document.querySelectorAll("[aria-label]")].filter((el) =>
        el.getAttribute("aria-label").startsWith(q.label),
      );
    else {
      const all = [...document.querySelectorAll("body *")].filter(
        (el) => !el.closest("[data-guide]"),
      );
      hits = all.filter((el) => {
        const t = norm(el.textContent);
        return q.exact ? t === q.text : t.startsWith(q.text);
      });
      hits = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
    }
    if (q.within) {
      const scope = window.__guideFind(q.within);
      hits = hits.filter((el) => scope && scope.contains(el));
    }
    hits = hits.filter(visible);
    let el = hits[q.nth ?? 0];
    if (!el) return null;
    if (q.up === "card")
      el = el.closest('.rounded-card, [class*="rounded-card"]') ?? el;
    else if (q.up === "row") el = el.closest("tr, li") ?? el;
    else if (q.up) el = el.closest(q.up) ?? el;
    return el;
  };
}

/** Numbered markers: a gold outline and a navy numbered disc. */
export async function mark(page, marks) {
  await page.evaluate(finder);
  const missing = await page.evaluate((marks) => {
    const missing = [];
    const layer = document.createElement("div");
    layer.dataset.guide = "layer";
    layer.style.cssText =
      "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none";
    document.body.appendChild(layer);
    for (const m of marks) {
      const el = window.__guideFind(m);
      if (!el) {
        missing.push(m.n + " " + (m.text ?? m.label ?? m.selector));
        continue;
      }
      const r = el.getBoundingClientRect();
      const x = r.left + window.scrollX;
      const y = r.top + window.scrollY;
      const pad = m.pad ?? 4;
      if (m.outline !== false) {
        const box = document.createElement("div");
        box.style.cssText = `position:absolute;left:${x - pad}px;top:${y - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px;border:3px solid #d4a849;border-radius:10px;box-shadow:0 0 0 2px rgba(255,255,255,.85)`;
        layer.appendChild(box);
      }
      const size = 28;
      let bx = x - pad - size / 2;
      let by = y - pad - size / 2;
      if (m.at === "right") bx = x + r.width + pad - size / 2;
      if (m.at === "left") {
        bx = x - pad - size - 4;
        by = y + r.height / 2 - size / 2;
      }
      bx = Math.max(window.scrollX + 2, bx);
      by = Math.max(2, by);
      const disc = document.createElement("div");
      disc.textContent = String(m.n);
      disc.style.cssText = `position:absolute;left:${bx}px;top:${by}px;width:${size}px;height:${size}px;border-radius:50%;background:#0c1a2e;color:#fff;border:2.5px solid #d4a849;font:700 14px/23px Inter, system-ui, sans-serif;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.35)`;
      layer.appendChild(disc);
    }
    return missing;
  }, marks);
  if (missing.length) console.warn("  markers not found:", missing.join("; "));
}

export async function unmark(page) {
  await page.evaluate(() =>
    document.querySelectorAll("[data-guide]").forEach((el) => el.remove()),
  );
}

/**
 * Saves a picture. `area`: 'viewport' (what is on screen), 'main' (the
 * page without the sidebar), or a finder query for one part, with `pad`.
 * `height` limits a 'main' shot; `scrollTo` scrolls a part to the top first.
 */
export async function shot(page, outDir, name, opts = {}) {
  mkdirSync(outDir, { recursive: true });
  const { area = "main", pad = 16, height } = opts;
  await page.evaluate(finder);
  if (opts.scrollTo) {
    await page.evaluate((q) => {
      const el = window.__guideFind(q);
      if (el)
        window.scrollTo(
          0,
          el.getBoundingClientRect().top + window.scrollY - 40,
        );
    }, opts.scrollTo);
    await pause(400);
  }
  if (opts.marks) await mark(page, opts.marks);
  let clip;
  if (area === "viewport") clip = null;
  else if (area === "main") {
    const box = await page.evaluate(() => {
      const main = document.querySelector("#main") ?? document.body;
      const r = main.getBoundingClientRect();
      return { x: r.left + window.scrollX, y: window.scrollY, w: r.width };
    });
    let y = box.y;
    if (opts.from) {
      const top = await page.evaluate((q) => {
        const el = window.__guideFind(q);
        return el ? el.getBoundingClientRect().top + window.scrollY : null;
      }, opts.from);
      if (top !== null) y = Math.max(0, top - 16);
    }
    // Stop at the page footer, so short pages have no empty band.
    const footerTop = await page.evaluate(() => {
      const f = [...document.querySelectorAll("#main footer, footer")].pop();
      return f ? f.getBoundingClientRect().top + window.scrollY : null;
    });
    let h = height ?? 900;
    if (footerTop !== null && footerTop - y < h)
      h = Math.max(200, footerTop - y);
    clip = { x: box.x, y, width: box.w, height: h };
  } else {
    const r = await page.evaluate((q) => {
      const el = window.__guideFind(q);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return {
        x: b.left + window.scrollX,
        y: b.top + window.scrollY,
        w: b.width,
        h: b.height,
      };
    }, area);
    if (!r) {
      console.warn(`  ${name}: area not found`, JSON.stringify(area));
      await unmark(page);
      return;
    }
    clip = {
      x: Math.max(0, r.x - pad),
      y: Math.max(0, r.y - pad),
      width: r.w + pad * 2,
      height: Math.min(r.h + pad * 2, opts.maxHeight ?? 2400),
    };
  }
  const path = join(outDir, `${name}.jpg`);
  await page.screenshot({
    path,
    type: "jpeg",
    quality: 82,
    ...(clip ? { clip, captureBeyondViewport: true } : {}),
  });
  console.log("  saved", name);
  await unmark(page);
}

export { pause };
