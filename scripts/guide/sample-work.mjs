#!/usr/bin/env node
/**
 * Adds a sample project and two meetings to the demo organisation, and two
 * subsidiaries with group roles, so the user guide's screenshots of the PMO,
 * MMO and Group of companies pages have something to show, and the Board's
 * questions on an initiative for its Conversation tab.
 * Run once against a test copy after `npm run db:seed`, through the API.
 *
 * Usage: node scripts/guide/sample-work.mjs
 *   GUIDE_API  the API (default http://localhost:3100/api/v1)
 */
const API = process.env.GUIDE_API ?? "http://localhost:3100/api/v1";
const PASSWORD = process.env.GUIDE_PASSWORD ?? "Meridian-demo-2026";

let token = "";

async function call(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok)
    throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const items = (r) => (Array.isArray(r) ? r : (r?.items ?? r?.data ?? []));

const login = await call("POST", "/auth/login", {
  email: "amara.bello@meridian.example",
  password: PASSWORD,
});
token = login.accessToken;

async function person(name) {
  const found = items(
    await call("GET", `/members?q=${encodeURIComponent(name)}`),
  );
  const m = found.find((x) => x.name === name);
  if (!m) throw new Error(`No member called ${name}`);
  return m.membershipId;
}

const departments = items(await call("GET", "/departments"));
const dept = (word) =>
  departments.find((d) => d.name.toLowerCase().includes(word))?.id ?? null;

const existing = items(await call("GET", "/projects"));
// Run again, it starts over: the earlier sample project and meetings go.
for (const p of existing.filter(
  (p) => p.name === "Lagos Island flagship branch",
))
  await call("DELETE", `/projects/${p.id}`);
const SAMPLE_MEETINGS = [
  "Flagship branch progress review",
  "January strategy committee",
];
for (const m of items(await call("GET", "/meetings")).filter((m) =>
  SAMPLE_MEETINGS.includes(m.title),
))
  await call("DELETE", `/meetings/${m.id}`);

const owner = await person("Bola Johnson");
const sponsor = await person("Tunde Bakare");
const leadIt = await person("Hassan Danjuma");
const leadOps = await person("Adaeze Okafor");
const staff = await person("Victor Ekpo");
const staff2 = await person("Sade Adewale");
// Decides its resource requests up to the rules' limit (slice 51i).
const approver = await person("Ibrahim Musa");

const project = await call("POST", "/projects", {
  name: "Lagos Island flagship branch",
  description:
    "Open a flagship branch on Lagos Island with a digital banking lounge, ready for customers by March 2027.",
  ownerId: owner,
  sponsorId: sponsor,
  approverId: approver,
  startDate: "2026-09-01",
  endDate: "2027-03-31",
});
const id = project.id;
await call("PATCH", `/projects/${id}`, { status: "ACTIVE" }).catch(() => {});

await call("POST", `/projects/${id}/workstreams`, {
  name: "Building and fit-out",
  departmentId: dept("oper"),
  leadId: leadOps,
});
const detail = await call("POST", `/projects/${id}/workstreams`, {
  name: "Technology and systems",
  departmentId: dept("tech"),
  leadId: leadIt,
});

const ws = (name) => detail.workstreams.find((w) => w.name === name).id;
const ws1 = { id: ws("Building and fit-out") };
const ws2 = { id: ws("Technology and systems") };

const tasks = [
  [ws1.id, "Sign the lease", staff, "2026-09-30", true, "DONE"],
  [
    ws1.id,
    "Complete the interior fit-out",
    staff,
    "2026-12-12",
    false,
    "IN_PROGRESS",
  ],
  [ws1.id, "Fire and safety certificate", staff2, "2027-01-20", true, "TODO"],
  [
    ws2.id,
    "Install the network and ATMs",
    staff2,
    "2026-12-15",
    false,
    "BLOCKED",
  ],
  [
    ws2.id,
    "Set up the digital lounge tablets",
    staff2,
    "2027-02-10",
    false,
    "TODO",
  ],
  [ws2.id, "Branch go-live", leadIt, "2027-03-15", true, "TODO"],
];
for (const [
  workstreamId,
  title,
  assigneeId,
  dueDate,
  isMilestone,
  status,
] of tasks) {
  const after = await call("POST", `/projects/${id}/tasks`, {
    workstreamId,
    title,
    assigneeId,
    dueDate,
    isMilestone,
  });
  if (status !== "TODO") {
    const taskId = after.workstreams
      .flatMap((w) => w.tasks)
      .find((x) => x.title === title).id;
    await call("PATCH", `/project-tasks/${taskId}`, { status }).catch((e) =>
      console.warn(" ", e.message),
    );
  }
}

const budget = await call("POST", `/projects/${id}/budget-lines`, {
  category: "Fit-out",
  description: "Contractor, furniture and signage",
  budgeted: 180_000_000,
  spent: 126_000_000,
});
const budgetAll = await call("POST", `/projects/${id}/budget-lines`, {
  category: "Technology",
  description: "Network, ATMs and lounge tablets",
  budgeted: 95_000_000,
  spent: 31_000_000,
});
await call("POST", `/projects/${id}/resources`, {
  name: "Two customer service officers",
  type: "PEOPLE",
  quantity: 2,
  estimatedCost: 14_000_000,
  neededBy: "2027-02-15",
  justification: "Staff the digital lounge from opening day.",
  workstreamId: ws1.id,
  budgetLineId: budget.lines.find((l) => l.category === "Fit-out").id,
}).catch((e) => console.warn(" ", e.message));
// Above the approver's limit (10% of the budget), so it goes to the MD/CEO.
await call("POST", `/projects/${id}/resources`, {
  name: "Two drive-through ATMs",
  type: "EQUIPMENT",
  quantity: 2,
  estimatedCost: 42_000_000,
  neededBy: "2027-02-28",
  justification: "Serve customers outside banking hours from opening day.",
  workstreamId: ws2.id,
  budgetLineId: budgetAll.lines.find((l) => l.category === "Technology").id,
}).catch((e) => console.warn(" ", e.message));

const review = await call("POST", "/meetings", {
  title: "Flagship branch progress review",
  meetingDate: "2026-12-18",
  startTime: "10:00",
  endTime: "11:00",
  location: "Board room, Head Office",
  agenda: "1. Fit-out progress\n2. Network and ATM delay\n3. Opening date",
  projectId: id,
  chairId: owner,
  attendeeIds: [sponsor, leadIt, leadOps, staff],
});
await call("PATCH", `/meetings/${review.id}`, {
  status: "HELD",
  minutes:
    "Fit-out is 70% done. The ATM vendor is two weeks late; Technology will escalate. Opening date kept at 15 March.",
}).catch((e) => console.warn(" ", e.message));
await call("POST", `/meetings/${review.id}/actions`, {
  title: "Escalate the ATM delivery delay to the vendor",
  assigneeId: leadIt,
  dueDate: "2026-12-22",
});
await call("POST", `/meetings/${review.id}/actions`, {
  title: "Share the revised fit-out schedule",
  assigneeId: leadOps,
  dueDate: "2027-01-09",
});

await call("POST", "/meetings", {
  title: "January strategy committee",
  meetingDate: "2027-01-14",
  startTime: "09:00",
  endTime: "11:30",
  location: "Executive floor",
  agenda:
    "1. October cycle results\n2. Quarterly review decisions\n3. Board pack for Q4",
  attendeeIds: [
    sponsor,
    await person("Ngozi Eze"),
    await person("Daniel Okoro"),
  ],
});

// The group of companies: two subsidiaries (added once) and two group roles.
const group = await call("GET", "/group");
const SUBSIDIARIES = [
  ["Meridian Microfinance Bank", "Chika Obi", "chika.obi@meridian-mfb.example"],
  ["Meridian Asset Management", "Kunle Ade", "kunle.ade@meridian-am.example"],
];
for (const [organisationName, adminName, adminEmail] of SUBSIDIARIES) {
  if (group.subsidiaries.some((s) => s.name === organisationName)) continue;
  await call("POST", "/group/subsidiaries", {
    organisationName,
    sector: "PRIVATE",
    country: "NG",
    currency: "NGN",
    timezone: "Africa/Lagos",
    adminName,
    adminEmail,
    adminJobTitle: "Managing Director",
  });
}
await call("PUT", `/group/oversight/${await person("Ngozi Eze")}`, {
  groupRole: "GROUP_EXECUTIVE",
});
await call("PUT", `/group/oversight/${await person("Olumide Adeyemi")}`, {
  groupRole: "GROUP_BOARD",
});

// Group objectives (slice 56c): with GUIDE_DB (the test copy's admin URL),
// both subsidiaries are set up and running, Amara Bello works in them as the
// Strategy Office (her set-up record there becomes a real membership), and each links an objective of its own to the group's O1.1,
// with scores to show. The database is used only for what an invitation
// e-mail would do: finishing set-up and joining.
if (process.env.GUIDE_DB) {
  const { default: pg } = await import("pg");
  const db = new pg.Client({ connectionString: process.env.GUIDE_DB });
  await db.connect();
  const parentMap = await call("GET", "/plans/current/map");
  const groupObjective = parentMap.elements.find((e) => e.code === "O1.1");
  const companies = (await call("GET", "/group")).subsidiaries;
  const me = (
    await db.query(`SELECT id FROM "User" WHERE email = $1`, [
      "amara.bello@meridian.example",
    ])
  ).rows[0].id;
  const SAMPLES = {
    "Meridian Microfinance Bank": {
      pillar: "Reach the unbanked",
      objective: "Grow fee income from micro-merchants",
      scores: [58, 41, "AMBER"],
      // Title, health, verified and planned progress, budget, spent (slice 56d).
      initiatives: [
        ["Roll out merchant wallets", "RED", 22, 48, 1800000, 650000],
        ["Agent banking in the north", "AMBER", 35, 40, 950000, 300000],
      ],
    },
    "Meridian Asset Management": {
      pillar: "Grow assets under management",
      objective: "Grow advisory fees",
      scores: [82, 66, "GREEN"],
      initiatives: [
        ["Launch the advisory desk", "GREEN", 64, 60, 420000000, 150000000],
        ["Digital fund onboarding", "GREEN", 51, 55, 260000000, 90000000],
      ],
    },
  };
  // Each switch needs a fresh sign-in: switching rotates the refresh cookie.
  const signInFresh = async () => {
    const res = await fetch(`${API}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "amara.bello@meridian.example",
        password: PASSWORD,
      }),
    });
    return {
      accessToken: (await res.json()).accessToken,
      cookie: (res.headers.get("set-cookie") ?? "").split(";")[0],
    };
  };
  const parentToken = token;
  for (const company of companies) {
    const sample = SAMPLES[company.name];
    if (!sample) continue;
    await db.query(
      `UPDATE "Organisation" SET status = 'ACTIVE', "onboardingStep" = 4 WHERE id = $1`,
      [company.id],
    );
    await db.query(
      `INSERT INTO "Membership" (id, "organisationId", "userId", roles, "jobTitle", status, "joinedAt", "updatedAt")
       VALUES (gen_random_uuid(), $1, $2, '{STRATEGY_OFFICE,SYSTEM_ADMIN}', 'Head, Strategy Office', 'ACTIVE', now(), now())
       ON CONFLICT ("organisationId", "userId") DO UPDATE
         SET status = 'ACTIVE', roles = EXCLUDED.roles, "jobTitle" = EXCLUDED."jobTitle",
             "viaGroup" = false, "joinedAt" = now()`,
      [company.id, me],
    );
    const fresh = await signInFresh();
    const switched = await fetch(`${API}/auth/switch-organisation`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${fresh.accessToken}`,
        cookie: fresh.cookie,
      },
      body: JSON.stringify({ organisationId: company.id }),
    });
    if (!switched.ok)
      throw new Error(`Switching to ${company.name}: ${switched.status}`);
    token = (await switched.json()).accessToken;
    let map = await call("GET", "/plans/current/map").catch(() => null);
    if (!map) {
      await call("POST", "/plans", {
        name: `${company.name} plan 2027–2029`,
        startDate: "2027-01-01",
        endDate: "2029-12-31",
      });
      map = await call("GET", "/plans/current/map");
    }
    let objective = map.elements.find((e) => e.title === sample.objective);
    if (!objective) {
      const pillar = await call("POST", `/plans/${map.plan.id}/elements`, {
        title: sample.pillar,
      });
      objective = await call("POST", `/plans/${map.plan.id}/elements`, {
        parentId: pillar.id,
        title: sample.objective,
      });
    }
    await call("PUT", `/elements/${objective.id}/group-objective`, {
      groupElementId: groupObjective.id,
    });
    // A few initiatives under way, for the Group of companies page.
    const existing = await call("GET", "/initiatives").catch(() => ({
      items: [],
    }));
    for (const [
      title,
      ihealth,
      verified,
      planned,
      budget,
      spent,
    ] of sample.initiatives) {
      if (existing.items?.some((i) => i.title === title)) continue;
      const created = await call("POST", "/initiatives", {
        title,
        objectives: [{ elementId: objective.id, weight: 50, isPrimary: true }],
        baselineStart: "2027-01-01",
        baselineEnd: "2027-12-31",
        baselineBudget: budget,
      });
      await db.query(
        `UPDATE "Initiative" SET status = 'ACTIVE', "calculatedHealth" = $2,
           "verifiedProgress" = $3, "plannedProgress" = $4, "spentToDate" = $5
         WHERE id = $1`,
        [created.id, ihealth, verified, planned, spent],
      );
    }
    // Group Board packs (slice 56d2): the company locks November. Locking
    // recalculates health and scores, and a new company has no verified
    // updates yet, so the sample figures are put back, live and in its
    // snapshot, for the guide's pictures.
    const period = await call("POST", "/periods", {
      name: "November 2026",
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      opensOn: "2026-12-01",
    }).catch(() => null);
    if (period)
      await call("POST", `/periods/${period.id}/lock`, {
        lockUnfinished: true,
        approveAwaitingSponsor: true,
      });
    for (const [title, ihealth, verified, planned] of sample.initiatives)
      await db.query(
        `UPDATE "Initiative" SET "calculatedHealth" = $3, "verifiedProgress" = $4, "plannedProgress" = $5
         WHERE "organisationId" = $1 AND title = $2`,
        [company.id, title, ihealth, verified, planned],
      );
    const [execution, impact, health] = sample.scores;
    await db.query(
      `UPDATE "StrategyElement" SET "executionScore" = $2, "impactScore" = $3, health = $4 WHERE id = $1`,
      [objective.id, execution, impact, health],
    );
    await db.query(
      `UPDATE "ReportSnapshot" s SET data = s.data || jsonb_build_object(
         'initiatives', (SELECT coalesce(jsonb_agg(i.x || jsonb_build_object(
             'health', n."calculatedHealth", 'calculatedHealth', n."calculatedHealth",
             'verifiedProgress', n."verifiedProgress", 'plannedProgress', n."plannedProgress")), '[]')
           FROM jsonb_array_elements(s.data -> 'initiatives') AS i(x)
           JOIN "Initiative" n ON n.id = (i.x ->> 'initiativeId')::uuid),
         'elements', (SELECT coalesce(jsonb_agg(e.x || jsonb_build_object(
             'health', el.health, 'executionScore', el."executionScore", 'impactScore', el."impactScore")), '[]')
           FROM jsonb_array_elements(s.data -> 'elements') AS e(x)
           JOIN "StrategyElement" el ON el.id = (e.x ->> 'id')::uuid),
         'totals', (SELECT jsonb_build_object('initiatives', count(*), 'byHealth', jsonb_build_object(
             'GREEN', count(*) FILTER (WHERE "calculatedHealth" = 'GREEN'),
             'AMBER', count(*) FILTER (WHERE "calculatedHealth" = 'AMBER'),
             'RED', count(*) FILTER (WHERE "calculatedHealth" = 'RED'),
             'UNKNOWN', count(*) FILTER (WHERE "calculatedHealth" = 'UNKNOWN')))
           FROM "Initiative" WHERE "organisationId" = $1 AND status IN ('ACTIVE', 'ON_HOLD')))
       WHERE s."organisationId" = $1 AND s.kind = 'PERIOD_LOCK'`,
      [company.id],
    );
  }
  // The holding company's latest locked snapshot is older than its
  // subsidiaries' cycles; give it what a lock today would freeze.
  await db.query(
    `UPDATE "ReportSnapshot" s SET data = s.data || jsonb_build_object('group', (
       SELECT coalesce(jsonb_agg(jsonb_build_object(
         'organisationId', g.organisation_id, 'name', g.name,
         'reported', CASE WHEN g.period_name IS NULL THEN NULL ELSE jsonb_build_object(
           'period', g.period_name,
           'lockedAt', to_char(g.locked_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) END,
         'initiatives', g.initiatives,
         'byHealth', jsonb_build_object('GREEN', g.green, 'AMBER', g.amber, 'RED', g.red, 'UNKNOWN', g.unknown),
         'verifiedProgress', g.verified_progress, 'plannedProgress', g.planned_progress,
         'contributions', g.contributions) ORDER BY g.name), '[]')
       FROM sims_group_snapshots(s."organisationId", now()::timestamp) g))
     WHERE s.id = (
       SELECT r.id FROM "ReportSnapshot" r JOIN "ReportingPeriod" p ON p.id = r."periodId"
       WHERE r."organisationId" = (SELECT "parentId" FROM "Organisation" WHERE id = $1)
         AND r.kind = 'PERIOD_LOCK' AND p.status = 'LOCKED'
       ORDER BY p."endDate" DESC, r."createdAt" DESC LIMIT 1)`,
    [companies[0].id],
  );
  await db.end();
  token = parentToken;
}

// The Board in an initiative's Conversation (slice 59): a comment, and a
// question the owner answers. Run again, it adds nothing new.
{
  const asPerson = async (who) =>
    (
      await call("POST", "/auth/login", {
        email: who,
        password: PASSWORD,
      })
    ).accessToken;
  const parentToken = token;
  token = await asPerson("olumide.adeyemi@meridian.example");
  const dig = items(await call("GET", "/initiatives?q=DIG-004")).find(
    (i) => i.code === "DIG-004",
  );
  const said = (
    await call("GET", `/threads?subjectType=INITIATIVE&subjectId=${dig.id}`)
  ).threads.map((t) => t.body);
  const QUESTION =
    "The platform launch has slipped twice. What is the new date, and what could move it again?";
  if (!said.includes(QUESTION)) {
    const asked = await call("POST", "/threads", {
      subjectType: "INITIATIVE",
      subjectId: dig.id,
      kind: "QUESTION",
      body: QUESTION,
    });
    token = await asPerson("hassan.danjuma@meridian.example");
    await call("POST", `/threads/${asked.id}/replies`, {
      body: "Mid-February. The vendor's payment tests are the risk; we review them weekly and will tell the Board at once if the date moves.",
    });
    token = await asPerson("olumide.adeyemi@meridian.example");
    await call("POST", "/threads", {
      subjectType: "INITIATIVE",
      subjectId: dig.id,
      kind: "COMMENT",
      body: "Thank you. The Board will look at this again at the January meeting.",
    });
  }
  token = parentToken;
}

console.log(
  "Added a sample project, two meetings, two subsidiaries with group roles and Board questions on an initiative.",
);
