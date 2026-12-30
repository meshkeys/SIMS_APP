#!/usr/bin/env node
/**
 * Takes the user guide's screenshots from a running SIMS loaded with the
 * demo organisation (npm run db:seed), with numbered markers on the parts
 * the guide explains. The numbers here must match the keys in
 * docs/user-guide/*.md.
 *
 * Usage: node scripts/guide/capture-screens.mjs [screen ...]
 *   GUIDE_URL       the app (default http://localhost:4174)
 *   GUIDE_PASSWORD  the demo password
 * With screen names, only those are taken again.
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, mark, open, pause, settle, shot, signIn } from "./shoot.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(root, "docs", "user-guide", "images");
const only = new Set(process.argv.slice(2));

const email = (name) => {
  const [first, ...rest] = name.toLowerCase().split(" ");
  return `${first}.${rest.join("-")}@meridian.example`;
};
const STRATEGY_OFFICE = email("Amara Bello");
const CELL = '[class*="-soft"], [class*="bg-surface-muted"]';

/** Each screen: a name (or several) and how to take it. */
const SCREENS = [];
const screen = (names, take) => SCREENS.push({ names: [names].flat(), take });

// --- Getting started -------------------------------------------------------

screen("sign-in", async (b) => {
  const p = await signIn(b, null);
  await shot(p, OUT, "sign-in", {
    area: "viewport",
    marks: [
      { n: 1, selector: "input[type=email]" },
      { n: 2, selector: "input[type=password]" },
      { n: 3, text: "Forgot your password?", exact: true },
      { n: 4, selector: "button[type=submit]" },
      { n: 5, label: "Switch to dark mode" },
    ],
  });
});

screen(["layout", "account-menu", "dark-mode"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await shot(p, OUT, "layout", {
    area: "viewport",
    marks: [
      { n: 1, selector: "aside nav", pad: 2 },
      { n: 2, selector: 'nav[aria-label="Command Centre"]' },
      { n: 3, selector: 'aside a[aria-label^="Help with this page"]' },
      { n: 4, label: "Alerts", at: "right" },
      { n: 5, text: "October reporting cycle", up: "div" },
      { n: 6, label: "Account:" },
      { n: 7, label: "Switch to dark mode" },
    ],
  });
  await p.click('aside button[aria-label^="Account"]');
  await pause(600);
  await shot(p, OUT, "account-menu", {
    area: { selector: "[role=menu]" },
    pad: 12,
    marks: [
      { n: 1, text: "Appearance", exact: true },
      { n: 2, text: "User guide", exact: true },
      { n: 3, text: "Your designation", exact: true },
      { n: 4, text: "Change password", exact: true },
      { n: 5, text: "Sign out", exact: true },
    ],
  });
  await p.keyboard.press("Escape");
  const d = await signIn(b, STRATEGY_OFFICE, { theme: "dark" });
  await shot(d, OUT, "dark-mode", { area: "viewport" });
});

// --- Command Centre --------------------------------------------------------

screen(["cc-top", "cc-middle", "cc-bottom", "cc-matrix"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/");
  await shot(p, OUT, "cc-top", {
    marks: [
      { n: 1, text: "Good morning", at: "left" },
      { n: 2, selector: "select", nth: 0 },
      { n: 3, text: "Portfolio health", up: "div" },
      { n: 4, text: "October cycle", up: "card" },
      { n: 5, text: "Total initiatives", up: "card" },
      { n: 6, text: "Updates outstanding", up: "card" },
    ],
  });
  await shot(p, OUT, "cc-middle", {
    scrollTo: { text: "Strategic pillar performance", exact: true },
    marks: [
      { n: 1, text: "Strategic pillar performance", exact: true, up: "card" },
      { n: 2, text: "Decisions required", exact: true, up: "card" },
      { n: 3, text: "Delivery vs value matrix", exact: true, up: "card" },
      { n: 4, text: "Escalations", exact: true, up: "card" },
    ],
  });
  await shot(p, OUT, "cc-matrix", {
    area: { text: "Delivery vs value matrix", exact: true, up: "card" },
    marks: [
      { n: 1, text: "On plan · value on track", up: CELL },
      { n: 2, text: "Behind plan · value on track", up: CELL },
      { n: 3, text: "On plan · value below target", up: CELL },
      { n: 4, text: "Behind plan · value below target", up: CELL },
    ],
  });
  await shot(p, OUT, "cc-bottom", {
    scrollTo: { text: "Initiative monitoring" },
    marks: [
      { n: 1, text: "Initiative monitoring", up: "card" },
      { n: 2, text: "Milestones", up: "card" },
    ],
  });
});

screen(
  ["oversight-top", "oversight-checks", "oversight-delivery"],
  async (b) => {
    const p = await signIn(b, STRATEGY_OFFICE);
    await open(p, "/oversight");
    await shot(p, OUT, "oversight-top", {
      marks: [
        { n: 1, selector: "select", nth: 0 },
        {
          n: 2,
          text: "Projects and meetings",
          exact: true,
          up: '[class*="inline-flex"], [role=group], [role=tablist]',
        },
        { n: 3, text: "Missing", exact: true, up: "card" },
        { n: 4, text: "Overdue", exact: true, up: "card" },
        { n: 5, text: "Off track", exact: true, up: "card" },
        { n: 6, text: "Who to follow up with", up: "card" },
      ],
    });
    await shot(p, OUT, "oversight-checks", {
      scrollTo: { text: "Tasks overdue" },
      marks: [
        { n: 1, text: "Tasks overdue", up: "card" },
        { n: 2, text: "Show all", nth: 0 },
      ],
    });
    await open(p, "/oversight?view=delivery");
    await shot(p, OUT, "oversight-delivery", { height: 820 });
  },
);

const clickText = (p, text, scope = "document") =>
  p.evaluate(
    (text, scope) => {
      const root =
        scope === "dialog" ? document.querySelector("[role=dialog]") : document;
      const el = [...(root ?? document).querySelectorAll("button, a")].find(
        (x) => x.textContent.trim().startsWith(text),
      );
      el?.click();
      return Boolean(el);
    },
    text,
    scope,
  );

screen(["quarterly-review", "quarterly-decide"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/realignment");
  if (
    await p.evaluate(() => document.body.innerText.includes("No reviews yet"))
  ) {
    await clickText(p, "Start the");
    await settle(p, 1200);
    await clickText(p, "Start", "dialog");
    await settle(p, 2500);
    await open(p, "/realignment");
  }
  await shot(p, OUT, "quarterly-review", {
    marks: [
      { n: 1, text: "Q4 2026 review", exact: true, up: "card" },
      { n: 2, text: "Continue the rest" },
      { n: 3, text: "Close the review", exact: true },
      { n: 4, text: "65% done vs 74% planned" },
      { n: 5, text: "Decide", exact: true },
    ],
    height: 900,
  });
  if (await clickText(p, "Decide")) {
    await settle(p, 1000);
    await shot(p, OUT, "quarterly-decide", {
      area: { selector: "[role=dialog]" },
      pad: 8,
    });
  }
});

// --- Strategy --------------------------------------------------------------

screen(["strategy-map", "strategy-detail"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/strategy");
  await shot(p, OUT, "strategy-map", {
    marks: [
      {
        n: 1,
        text: "Strategic aspiration",
        up: "div.relative, header, section",
      },
      { n: 2, text: "Revenue Diversification", nth: 0, up: "card" },
      { n: 3, text: "Grow non-interest income share", up: "button, a" },
      { n: 4, text: "Add strategic objective", nth: 0 },
    ],
  });
  await p.evaluate(() => {
    const t = [...document.querySelectorAll("#main *")].find(
      (el) =>
        el.childElementCount === 0 &&
        el.textContent.trim() === "Grow non-interest income share",
    );
    (t?.closest("button, a") ?? t)?.click();
  });
  await settle(p, 1200);
  await shot(p, OUT, "strategy-detail", {
    scrollTo: { selector: "#element-title" },
    marks: [
      { n: 1, selector: "#element-title", at: "left" },
      { n: 2, selector: "#kpis-title", up: "section" },
      { n: 3, selector: "#contributors-title", up: "section" },
    ],
    height: 860,
  });
});

// Group objectives (slice 56c): needs `guide:sample` with GUIDE_DB.
screen(["group-objective-link", "group-objective-across"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  const clickText = (text) =>
    p.evaluate((t) => {
      const el = [...document.querySelectorAll("body *")].find(
        (x) => x.childElementCount === 0 && x.textContent.trim() === t,
      );
      (el?.closest("button, a, [role=menuitem]") ?? el)?.click();
    }, text);

  // In the holding company: how O1.1 is doing in each company.
  await open(p, "/strategy");
  await clickText("Grow non-interest income share");
  await settle(p, 1200);
  await shot(p, OUT, "group-objective-across", {
    scrollTo: { selector: "#across-group-title" },
    height: 520,
    marks: [{ n: 1, selector: "#across-group-title", up: "section" }],
  });

  // In a subsidiary: its objective, linked to the group's.
  await p.click("aside button[aria-haspopup=menu]");
  await settle(p, 500);
  await p.evaluate(() =>
    [...document.querySelectorAll("[role=menuitem]")]
      .find((x) => x.textContent.trim() === "Meridian Microfinance Bank")
      ?.click(),
  );
  // Switching finishes when the plan of the subsidiary is the one shown.
  await p
    .waitForFunction(
      () =>
        document.body.innerText
          .toLowerCase()
          .includes("meridian microfinance bank plan"),
      { timeout: 30000 },
    )
    .catch(async () => {
      await settle(p, 3000);
    });
  await settle(p, 1000);
  await open(p, "/strategy");
  await clickText("Grow fee income from micro-merchants");
  await settle(p, 1200);
  await shot(p, OUT, "group-objective-link", {
    scrollTo: { selector: "#element-title" },
    height: 420,
    marks: [
      { n: 1, text: "Contributes to the group’s", at: "left" },
      { n: 2, text: "Change", exact: true, at: "right" },
    ],
  });
});

// Group of companies page (slice 56d): needs `guide:sample` with GUIDE_DB.
screen("group-overview", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/group");
  await p.waitForSelector("table tbody tr", { timeout: 15000 });
  await settle(p, 800);
  // The column headings carry the numbers; the Open button is outlined.
  const heading = (n, text) => ({
    n,
    selector: "thead th",
    nth: n - 1,
    outline: false,
    text,
  });
  await shot(p, OUT, "group-overview", {
    height: 560,
    marks: [
      heading(1, "Company"),
      heading(2, "Initiatives delivering"),
      heading(3, "Progress"),
      heading(4, "Risks and issues"),
      heading(5, "Budget"),
      heading(6, "Last cycle locked"),
      { n: 7, selector: "tbody button", at: "right" },
    ],
  });
});

screen(["plan", "plan-tasks"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/plan");
  await shot(p, OUT, "plan", {
    marks: [
      { n: 1, text: "Our vision", up: "card" },
      { n: 2, text: "Strategic objectives", exact: true, up: "nav" },
      {
        n: 3,
        selector: "#main input:not([type]), #main input[type=text]",
        nth: 0,
      },
      { n: 4, text: "Bulk set-up", exact: true },
      // The plan's dates (slice 56g).
      { n: 5, text: "Plan dates", exact: true, at: "left" },
    ],
  });
  await open(p, "/plan?tab=tasks");
  await shot(p, OUT, "plan-tasks", {
    height: 820,
    marks: [
      { n: 1, selector: 'input[placeholder^="New task"]' },
      { n: 2, selector: "#main select", nth: 0 },
      { n: 3, selector: "input[type=date]" },
      { n: 4, text: "Add task", exact: true },
    ],
  });
});

// --- Initiatives -----------------------------------------------------------

screen("register", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/initiatives");
  await shot(p, OUT, "register", {
    marks: [
      { n: 1, text: "Active ·", up: "nav" },
      { n: 2, selector: 'input[type=search], input[placeholder^="Search"]' },
      { n: 3, selector: "select", nth: 0 },
      { n: 4, text: "All ·", up: "div" },
      { n: 5, text: "Only those to be reviewed" },
      { n: 6, selector: "tbody tr", nth: 0 },
      { n: 7, text: "Export to Excel" },
      { n: 8, text: "Add initiative", exact: true },
    ],
  });
});

screen("add-initiative", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/initiatives/new");
  await shot(p, OUT, "add-initiative", {
    marks: [
      { n: 1, text: "1 · Details", up: "card" },
      { n: 2, text: "What happens next", up: "card" },
      { n: 3, text: "Back to initiatives", at: "right" },
    ],
  });
});

async function openInitiative(p, title) {
  await open(p, "/initiatives");
  const href = await p.$$eval(
    'a[href^="/initiatives/"]',
    (as, title) =>
      as.find((a) => a.textContent.includes(title))?.getAttribute("href"),
    title,
  );
  await open(p, href);
  return href;
}

screen(
  [
    "initiative-top",
    "initiative-overview",
    "initiative-why",
    "initiative-milestones",
    "initiative-benefits",
    "initiative-risks",
    "initiative-assumptions",
    "initiative-dependencies",
    "initiative-changes",
    "request-change",
  ],
  async (b) => {
    const p = await signIn(b, STRATEGY_OFFICE);
    const href = await openInitiative(p, "Automate Customer Onboarding");
    await shot(p, OUT, "initiative-top", {
      marks: [
        { n: 1, selector: "h1", at: "left" },
        { n: 2, text: "Delayed", exact: true, nth: 0 },
        { n: 3, text: "Edit details", exact: true },
        { n: 4, text: "Request change", exact: true },
        { n: 5, text: "Change status" },
        { n: 6, text: "Initiative owner", up: 'dl, div.grid, [class*="grid"]' },
        {
          n: 7,
          text: "Monthly update overdue",
          up: "[role=alert], [role=status], div",
        },
        { n: 8, selector: "[role=tablist]" },
      ],
    });
    await shot(p, OUT, "initiative-overview", {
      scrollTo: { text: "Execution performance" },
      marks: [
        { n: 1, text: "Execution performance", up: "card" },
        { n: 2, text: "Strategic impact", up: "card" },
        { n: 3, text: "Latest response", up: "card" },
        { n: 4, text: "Risks & issues", exact: true, up: "card" },
      ],
    });
    await shot(p, OUT, "initiative-why", {
      area: { text: "Why this status?", up: "card" },
      maxHeight: 900,
    });
    const tabs = [
      ["initiative-milestones", "milestones"],
      ["initiative-benefits", "benefits"],
      ["initiative-risks", "risks"],
      ["initiative-assumptions", "assumptions"],
      ["initiative-dependencies", "dependencies"],
      ["initiative-changes", "changes"],
    ];
    const TAB_ROW = {
      text: "Overview",
      exact: true,
      within: { selector: "#main" },
      up: "nav",
    };
    for (const [name, tab] of tabs) {
      let at = href;
      if (tab === "benefits") {
        // An initiative that has benefits to show.
        for (const title of [
          "Wealth Advisory Expansion",
          "Mobile Banking 2.0",
          "Digital Lending App",
          "Bancassurance Product Bundle",
          "Expand Institutional Partnerships",
          "Launch Digital Investment Platform",
        ]) {
          const h = await openInitiative(p, title).catch(() => null);
          if (!h) continue;
          await open(p, `${h}?tab=benefits`);
          if (
            !(await p.evaluate(() =>
              document.body.innerText.includes("No benefits yet"),
            ))
          ) {
            at = h;
            break;
          }
        }
      }
      await open(p, `${at}?tab=${tab}`);
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await pause(300);
      await shot(p, OUT, name, { from: TAB_ROW, height: 820 });
    }
    await open(p, href);
    await p.evaluate(() =>
      [...document.querySelectorAll("button")]
        .find((x) => x.textContent.trim() === "Request change")
        ?.click(),
    );
    await settle(p, 1200);
    await p.evaluate(() =>
      document
        .querySelector("[role=dialog] input[name=change-type][value^=BUDGET]")
        ?.click(),
    );
    await pause(700);
    const amount = await p.$(
      "[role=dialog] input:not([type=date]):not([type=radio]):not([type=checkbox])",
    );
    if (amount) {
      await amount.click();
      await p.keyboard.down("Control");
      await p.keyboard.press("KeyA");
      await p.keyboard.up("Control");
      await p.keyboard.press("Backspace");
      await p.keyboard.type("345000000");
    }
    await p.type(
      "[role=dialog] textarea",
      "Vendor costs rose after the core banking delay; more testing is needed.",
    );
    await settle(p, 2500);
    await p.evaluate(() => {
      const d = document.querySelector("[role=dialog]");
      const body = [...d.querySelectorAll("*")].find(
        (el) =>
          el.scrollHeight > el.clientHeight + 20 &&
          getComputedStyle(el).overflowY !== "visible",
      );
      const goes = [...d.querySelectorAll("*")].find((el) =>
        el.textContent.trim().startsWith("Goes to"),
      );
      if (body && goes)
        body.scrollTop =
          goes.getBoundingClientRect().top -
          body.getBoundingClientRect().top +
          body.scrollTop -
          260;
    });
    await pause(400);
    await shot(p, OUT, "request-change", {
      area: { selector: "[role=dialog]" },
      pad: 8,
      marks: [
        {
          n: 1,
          text: "Budget",
          exact: true,
          within: { selector: "[role=dialog]" },
        },
        { n: 2, text: "Goes to", up: "[role=alert], [role=status], div" },
      ],
    });
  },
);

// --- Monthly updates -------------------------------------------------------

const OWNERS = [
  "Hassan Danjuma",
  "Adaeze Okafor",
  "Segun Alabi",
  "Zainab Yusuf",
  "Emeka Obi",
  "Bola Johnson",
  "Uche Nnamdi",
  "Yemi Salami",
  "Tolu Fashola",
  "Peter Okon",
];

screen(
  [
    "my-work",
    "my-update-top",
    "my-update-progress",
    "my-update-commentary",
    "my-update-checklist",
  ],
  async (b) => {
    let p;
    for (const owner of OWNERS) {
      p = await signIn(b, email(owner));
      await open(p, "/my-updates");
      const hasForm = await p.evaluate(() =>
        document.body.innerText.includes("Milestone progress"),
      );
      if (hasForm) {
        console.log("  owner:", owner);
        break;
      }
      await p.browserContext().close();
      p = null;
    }
    if (!p) return console.warn("  no owner with an update to show");
    await shot(p, OUT, "my-update-top", {
      marks: [
        { n: 1, text: "Needs your changes", up: "a, button" },
        { n: 2, text: "Submitted this cycle", up: "div" },
        {
          n: 3,
          text: "The Strategy Office challenged",
          up: "[role=alert], [role=status], div",
        },
        { n: 4, text: "1 · Milestone progress", up: "card" },
        { n: 5, text: "Before you submit", up: "card" },
        { n: 6, text: "What happens next", up: "card" },
        { n: 7, text: "Conversation", exact: true, up: "card" },
      ],
    });
    await shot(p, OUT, "my-update-progress", {
      area: { text: "1 · Milestone progress", up: "card" },
      maxHeight: 1000,
    });
    await shot(p, OUT, "my-update-commentary", {
      area: { text: "2 · Commentary", up: "card" },
      maxHeight: 1100,
    });
    await shot(p, OUT, "my-update-checklist", {
      area: { text: "Before you submit", up: "card" },
      maxHeight: 900,
    });
    await open(p, "/my-work");
    await shot(p, OUT, "my-work", { height: 860 });
  },
);

screen(["review-queue", "review-panel"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/reviews");
  await p.evaluate(() =>
    [...document.querySelectorAll("a, button")]
      .find((x) => x.textContent.trim().startsWith("Waiting for sponsor"))
      ?.click(),
  );
  await settle(p);
  await shot(p, OUT, "review-queue", {
    marks: [
      { n: 1, text: "To verify", up: "nav" },
      { n: 2, selector: "tbody tr", nth: 0 },
      // Running the cycle (slices 56f, 56g): open, next step, lock.
      { n: 3, text: "Open the next cycle", exact: true, at: "left" },
    ],
  });
  await p.evaluate(() =>
    [...document.querySelectorAll("button, a")]
      .find((x) => x.textContent.trim() === "Review")
      ?.click(),
  );
  await settle(p, 1500);
  await shot(p, OUT, "review-panel", {
    scrollTo: { text: "Milestone progress", exact: true },
    height: 900,
    marks: [
      { n: 1, text: "Milestone progress", exact: true, up: "card" },
      { n: 2, text: "The owner", up: "card" },
      { n: 3, text: "Conversation", exact: true, up: "card" },
    ],
  });
});

const SPONSORS = [
  "Tunde Bakare",
  "Chioma Nwosu",
  "Ibrahim Musa",
  "Funmi Ogunleye",
  "Kemi Adebayo",
];

screen("review-sponsor", async (b) => {
  for (const sponsor of SPONSORS) {
    const p = await signIn(b, email(sponsor));
    await open(p, "/reviews");
    const opened = await p.evaluate(() => {
      const btn = [...document.querySelectorAll("button, a")].find(
        (x) => x.textContent.trim() === "Review",
      );
      btn?.click();
      return Boolean(btn);
    });
    if (opened) {
      await settle(p, 1500);
      if (
        await p.evaluate(() =>
          document.body.innerText.includes("Confirm and approve"),
        )
      ) {
        console.log("  sponsor:", sponsor);
        await shot(p, OUT, "review-sponsor", {
          scrollTo: { text: "Confirm and approve" },
          area: { text: "Confirm and approve", up: "card" },
          marks: [
            { n: 1, text: "Confirm and approve" },
            { n: 2, text: "Challenge", exact: true },
          ],
        });
        return;
      }
    }
    await p.browserContext().close();
  }
  console.warn("  no sponsor with an update waiting");
});

// --- Performance and indicators -------------------------------------------

screen(["performance-top", "performance-scorecard"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/performance");
  await shot(p, OUT, "performance-top", {
    marks: [
      { n: 1, selector: "select", nth: 0 },
      { n: 2, text: "Expected vs realised benefits", up: "card" },
      { n: 3, text: "Delivered, but not creating value", up: "card" },
    ],
  });
  await shot(p, OUT, "performance-scorecard", {
    area: { text: "Strategic KPI scorecard", up: "card" },
    maxHeight: 900,
  });
});

screen(["indicators", "indicator-page"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/indicators");
  const empty = await p.evaluate(() =>
    document.body.innerText.includes("No indicators yet"),
  );
  if (empty) {
    await p.evaluate(() =>
      [...document.querySelectorAll("button")]
        .find((x) => x.textContent.trim() === "Add the usual indicators")
        ?.click(),
    );
    await settle(p, 1500);
    await p.evaluate(() => {
      const d = document.querySelector("[role=dialog]");
      [...(d ?? document).querySelectorAll("button")]
        .filter((x) => /^Add/.test(x.textContent.trim()))
        .pop()
        ?.click();
    });
    await settle(p, 2000);
    await p.evaluate(() =>
      [...document.querySelectorAll("button")]
        .find((x) => x.textContent.trim() === "Fetch latest values")
        ?.click(),
    );
    await settle(p, 20000);
    await open(p, "/indicators");
  }
  await shot(p, OUT, "indicators", {
    marks: [
      { n: 1, text: "Watching", exact: true, up: "div" },
      { n: 2, text: "Fetch latest values" },
      { n: 3, text: "Add indicator" },
    ],
  });
  const href = await p.$$eval(
    'a[href^="/indicators/"]',
    (as) =>
      as
        .find((a) => /dollar|exchange/i.test(a.textContent))
        ?.getAttribute("href") ?? as[0]?.getAttribute("href"),
  );
  if (href) {
    await open(p, href);
    await shot(p, OUT, "indicator-page", { height: 900 });
  }
});

// --- Risks, reports --------------------------------------------------------

screen(["risks-top", "risks-escalations"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/risks");
  await shot(p, OUT, "risks-top", {
    marks: [
      { n: 1, text: "Escalation ladder", up: "card" },
      { n: 2, text: "Portfolio risk heatmap", up: "card" },
      { n: 3, text: "Raise escalation", at: "right" },
      { n: 4, text: "Log risk or issue" },
    ],
  });
  await shot(p, OUT, "risks-escalations", {
    area: { text: "Open escalations", up: "card" },
    maxHeight: 900,
  });
});

screen(["reports", "reports-group", "reports-issued"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/reports");
  await shot(p, OUT, "reports", {
    marks: [
      { n: 1, text: "1 · Choose a template", up: "card" },
      { n: 2, text: "2 · Snapshot", up: "card" },
      { n: 3, text: "3 · Sections", up: "card" },
      { n: 4, text: "Preview", exact: true, up: "card" },
    ],
  });
  // Group of companies (slice 56d2): needs `guide:sample` with GUIDE_DB.
  for (let i = 0; i < 8; i += 1) {
    const title = await p.$eval('[aria-label^="Preview, page"]', (el) =>
      el.getAttribute("aria-label"),
    );
    if (title.endsWith(": Group of companies")) break;
    await p.evaluate(() =>
      [...document.querySelectorAll("button")]
        .find((b) => b.textContent.trim() === "Next page")
        ?.click(),
    );
    await settle(p, 300);
  }
  await shot(p, OUT, "reports-group", {
    area: { text: "Preview", exact: true, up: "card" },
  });
  await shot(p, OUT, "reports-issued", {
    area: { text: "Issued packs", up: "card" },
    maxHeight: 700,
  });
});

// --- Projects and meetings -------------------------------------------------

screen(["projects", "project-page", "project-budget"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/projects");
  await shot(p, OUT, "projects", {
    marks: [
      { n: 1, text: "New project" },
      { n: 2, selector: 'a[href^="/projects/"]', nth: 0 },
    ],
  });
  const href = await p.$eval('a[href^="/projects/"]', (a) =>
    a.getAttribute("href"),
  );
  await open(p, href);
  await shot(p, OUT, "project-page", { height: 900 });
  await shot(p, OUT, "project-budget", {
    area: "main",
    from: { text: "Budget & resources", exact: true },
    scrollTo: { text: "Budget & resources", exact: true },
    height: 1000,
  });
});

screen(["meetings", "meeting-page"], async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/meetings");
  await shot(p, OUT, "meetings", {
    marks: [
      { n: 1, text: "Schedule a meeting" },
      { n: 2, text: "Coming up", up: "card" },
    ],
  });
  const href = await p.$eval(
    'a[href^="/meetings/"]:not([href="/meetings/bulk"])',
    (a) => a.getAttribute("href"),
  );
  await open(p, href);
  await shot(p, OUT, "meeting-page", { height: 900 });
});

// --- Alerts, administration, phone ----------------------------------------

screen("alerts", async (b) => {
  for (const who of [
    "Victor Ekpo",
    "Sade Adewale",
    "Bola Johnson",
    "Adaeze Okafor",
    "Hassan Danjuma",
  ]) {
    const p = await signIn(b, email(who));
    await open(p, "/alerts");
    if (
      !(await p.evaluate(() =>
        document.body.innerText.includes("No alerts yet"),
      ))
    ) {
      console.log("  alerts for:", who);
      await shot(p, OUT, "alerts", { height: 760 });
      return;
    }
    await p.browserContext().close();
  }
  console.warn("  nobody has alerts");
});

screen(
  [
    "admin-rules",
    "admin-rights",
    "admin-oversight",
    "admin-users",
    "admin-reminders",
  ],
  async (b) => {
    const p = await signIn(b, STRATEGY_OFFICE);
    await open(p, "/admin?section=rules");
    await shot(p, OUT, "admin-rules", {
      marks: [
        { n: 1, text: "Strategy set-up", up: "nav, card" },
        { n: 2, text: "Ruleset v", up: "div" },
        { n: 3, text: "RAG thresholds", up: "card" },
      ],
    });
    await open(p, "/admin?section=rights");
    await shot(p, OUT, "admin-rights", { height: 900 });
    await open(p, "/admin?section=oversight");
    await shot(p, OUT, "admin-oversight", { height: 900 });
    await open(p, "/admin?section=people");
    await shot(p, OUT, "admin-users", { height: 820 });
    await open(p, "/admin?section=reminders");
    await shot(p, OUT, "admin-reminders", { height: 820 });
  },
);

// An initiative's Conversation (slice 59), as the Board chair sees it.
screen("initiative-conversation", async (b) => {
  const p = await signIn(b, email("Olumide Adeyemi"));
  const href = await openInitiative(p, "Launch Digital Investment Platform");
  await open(p, `${href}?tab=conversation`);
  await settle(p, 1200);
  await shot(p, OUT, "initiative-conversation", {
    area: { selector: 'section[aria-labelledby="initiative-conversation"]' },
    scrollTo: {
      selector: 'section[aria-labelledby="initiative-conversation"]',
    },
    maxHeight: 2000,
    marks: [
      { n: 1, text: "Update · ", nth: 0, at: "left" },
      { n: 2, text: "Challenge · ", nth: 0, at: "right" },
      { n: 3, text: "Question", exact: true, nth: 0, at: "left" },
      { n: 4, text: "Kind", exact: true, at: "left" },
    ],
  });
});

// Project resource requests (slice 51i): only its card.
screen("admin-project-rights", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/admin?section=rights");
  await shot(p, OUT, "admin-project-rights", {
    area: { selector: 'section[aria-labelledby="rights-project-title"]' },
    scrollTo: { selector: 'section[aria-labelledby="rights-project-title"]' },
    marks: [
      { n: 1, text: "Approver: up to (% of the project’s budget)", at: "right" },
      { n: 2, text: "Approver: and up to", at: "right" },
    ],
  });
});

// The reporting line (slice 56e2): only its card, so the side menu stays out.
screen("admin-review-line", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/admin?section=cycle");
  await shot(p, OUT, "admin-review-line", {
    area: { selector: 'section[aria-labelledby="review-line-title"]' },
    scrollTo: { selector: 'section[aria-labelledby="review-line-title"]' },
    marks: [
      {
        n: 1,
        text: "Line managers check their people’s updates first",
        at: "right",
      },
      { n: 2, text: "The Strategy Office verifies (always)", at: "right" },
      { n: 3, text: "Sponsors confirm verified updates", at: "right" },
    ],
  });
});

screen("admin-licence", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/admin?section=licence");
  await shot(p, OUT, "admin-licence", {
    height: 1040,
    marks: [
      { n: 1, text: "Trial", exact: true, at: "left" },
      { n: 2, text: "People with access", up: "div" },
      { n: 3, text: "Choose licence file", at: "right" },
    ],
  });
});

screen("admin-group", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await open(p, "/admin?section=group");
  await shot(p, OUT, "admin-group", {
    // From the title, so a test copy's trial notice stays out of it.
    from: { selector: "main header" },
    height: 1180,
    marks: [
      { n: 1, text: "Add a company", exact: true, at: "right" },
      { n: 2, text: "Being set up", exact: true, at: "left" },
      { n: 3, label: "Group role for Ngozi Eze", at: "left" },
      { n: 4, text: "Give group role", exact: true, at: "right" },
    ],
  });
});

screen("phone", async (b) => {
  const p = await signIn(b, STRATEGY_OFFICE);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await open(p, "/");
  await shot(p, OUT, "phone", {
    area: "viewport",
    marks: [
      { n: 1, label: "Help with this page" },
      { n: 2, label: "Switch to dark mode" },
      { n: 3, label: "Alerts" },
      { n: 4, label: "Open menu" },
    ],
  });
});

// ---------------------------------------------------------------------------

const browser = await launch();
try {
  for (const s of SCREENS) {
    if (only.size && !s.names.some((n) => only.has(n))) continue;
    console.log(s.names.join(", "));
    try {
      await s.take(browser);
    } catch (error) {
      console.error(`  failed: ${error.message}`);
    }
  }
} finally {
  await browser.close();
}
export { mark, settle };
