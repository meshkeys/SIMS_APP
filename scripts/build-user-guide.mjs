#!/usr/bin/env node
/**
 * Builds the user guide in docs/user-guide/ into one file for staff:
 *   docs/dist/SIMS-User-Guide.html   (pictures embedded, works offline)
 *   docs/dist/SIMS-User-Guide.pdf    (via headless Chrome/Edge)
 *
 * With --web it writes the edition served inside the app instead, at
 * /guide/index.html: pictures as separate files that load as you scroll,
 * a bar to go back to SIMS or print, and no PDF. The web app's build runs
 * this, so the guide ships with every deploy.
 *   node scripts/build-user-guide.mjs --web [outDir]
 *   (default outDir: apps/client/public/guide)
 *
 * Usage: npm run guide:build   (set CHROME_PATH to override browser discovery)
 *
 * Writing conventions (docs/user-guide/README.md):
 * - A picture on its own line becomes a figure; a numbered list straight
 *   after it is the picture's key, drawn as the same numbered discs as the
 *   markers in the picture.
 * - "> **Tip:**" and "> **Note:**" become coloured boxes.
 * - Diagrams are plain HTML blocks with the classes styled below.
 * - "## Heading {#some-id}" fixes a heading's anchor. The app's ? buttons
 *   link to these (apps/client/src/lib/help.ts), so never rename one.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Marked } from "marked";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const guideDir = join(root, "docs", "user-guide");
const outDir = join(root, "docs", "dist");
const baseName = "SIMS-User-Guide";

const webAt = process.argv.indexOf("--web");
const web = webAt !== -1;
const webDir = web
  ? resolve(
      process.argv[webAt + 1] ??
        join(root, "apps", "client", "public", "guide"),
    )
  : null;
if (web) {
  // Start clean, so renamed or removed pictures do not linger.
  rmSync(webDir, { recursive: true, force: true });
  mkdirSync(join(webDir, "images"), { recursive: true });
}

/** Reading order. New chapters must be added here. */
const CHAPTERS = [
  "01-welcome.md",
  "02-getting-started.md",
  "03-command-centre.md",
  "04-strategy.md",
  "05-initiatives.md",
  "06-monthly-updates.md",
  "07-performance.md",
  "08-risks.md",
  "09-reports.md",
  "10-projects-and-meetings.md",
  "11-my-work-and-alerts.md",
  "12-administration.md",
  "13-how-do-i.md",
  "14-glossary.md",
];

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z#0-9]+;/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

function embed(src) {
  const path = join(guideDir, src);
  if (!existsSync(path)) {
    console.warn(`  missing picture: ${src}`);
    return src;
  }
  if (web) {
    copyFileSync(path, join(webDir, "images", basename(path)));
    return `images/${basename(path)}`;
  }
  const type = MIME[extname(path).toLowerCase()] ?? "application/octet-stream";
  return `data:${type};base64,${readFileSync(path).toString("base64")}`;
}

const toc = [];
const usedIds = new Set();
const chapterAnchor = {};

/** A fixed anchor ({#id}) must be unique: the app links to it. */
function fixedId(id) {
  if (usedIds.has(id)) throw new Error(`Anchor #${id} is used twice.`);
  usedIds.add(id);
  return id;
}

function uniqueId(base) {
  let id = base || "section";
  for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
  usedIds.add(id);
  return id;
}

function renderChapter(file) {
  const markdown = readFileSync(join(guideDir, file), "utf8");
  const marked = new Marked({ gfm: true });
  let first = true;
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        let text = this.parser.parseInline(tokens);
        const fixed = /\s*\{#([a-z0-9-]+)\}\s*$/.exec(text);
        if (fixed) text = text.slice(0, fixed.index);
        const id = fixed ? fixedId(fixed[1]) : uniqueId(slug(text));
        if (first) {
          chapterAnchor[file] = id;
          first = false;
        }
        if (depth <= 2) toc.push({ depth, text, id });
        return `<h${depth} id="${id}">${text}</h${depth}>\n`;
      },
      paragraph({ tokens }) {
        const only = tokens.filter(
          (t) => !(t.type === "text" && !t.text.trim()),
        );
        if (only.length === 1 && only[0].type === "image") {
          const img = only[0];
          const caption = img.title || img.text;
          return `<figure><img src="${embed(img.href)}" alt="${img.text}"${web ? ' loading="lazy"' : ""}><figcaption>${caption}</figcaption></figure>\n`;
        }
        return `<p>${this.parser.parseInline(tokens)}</p>\n`;
      },
      image({ href, text }) {
        return `<img class="inline" src="${embed(href)}" alt="${text}">`;
      },
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens);
        const kind =
          /^<p><strong>(Tip|Note|Remember|Important)/
            .exec(body)?.[1]
            ?.toLowerCase() ?? "note";
        return `<aside class="box ${kind}">${body}</aside>\n`;
      },
      link({ href, tokens }) {
        const text = this.parser.parseInline(tokens);
        const local = href.match(/^([\w-]+\.md)(#.*)?$/);
        if (local)
          return `<a href="#__chapter__${local[1]}${local[2] ?? ""}">${text}</a>`;
        return `<a href="${href}">${text}</a>`;
      },
    },
  });
  return `<section class="chapter">\n${marked.parse(markdown)}\n</section>`;
}

const body = CHAPTERS.map(renderChapter)
  .join("\n")
  .replace(
    /#__chapter__([\w-]+\.md)(#[\w-]+)?/g,
    (_, file, hash) => hash ?? `#${chapterAnchor[file] ?? ""}`,
  );

const tocHtml = toc
  .map(
    (e) => `<li class="toc-${e.depth}"><a href="#${e.id}">${e.text}</a></li>`,
  )
  .join("\n");

const built = new Date().toISOString().slice(0, 10);
const logo = `<svg viewBox="0 0 32 32" width="64" height="64" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#13284a"/><rect x="7" y="17" width="4.5" height="8" rx="1.5" fill="#d4a849" opacity=".55"/><rect x="13.75" y="12.5" width="4.5" height="12.5" rx="1.5" fill="#d4a849" opacity=".8"/><rect x="20.5" y="7" width="4.5" height="18" rx="1.5" fill="#e3bd63"/></svg>`;

const html = `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SIMS User Guide</title>
${web ? '<link rel="icon" type="image/svg+xml" href="/favicon.svg">\n' : ""}<style>
  @page { size: A4; margin: 16mm 15mm 18mm; @bottom-center { content: "SIMS User Guide · " counter(page); font: 8pt system-ui, sans-serif; color: #8a94a3; } }
  @page :first { @bottom-center { content: none; } }
  :root { --ink: #0f1b2d; --muted: #4f5d72; --line: #e2e7ee; --navy: #1b3a66; --deep: #0c1a2e; --gold: #d4a849; --gold-ink: #7d5a12; --soft: #f4f6f9; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font: 11pt/1.6 "Segoe UI", Inter, system-ui, sans-serif; color: var(--ink); background: #fff; }
  main { max-width: 860px; margin: 0 auto; padding: 0 24px 64px; }

  .cover { min-height: 260mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; padding: 0 8px; }
  .cover .band { background: var(--deep); color: #fff; border-radius: 18px; padding: 48px 44px; position: relative; overflow: hidden; }
  .cover .band::after { content: ""; position: absolute; right: -80px; top: -80px; width: 320px; height: 320px; border-radius: 50%; background: radial-gradient(circle, rgba(212,168,73,.35), transparent 70%); }
  .cover h1 { font-size: 34pt; line-height: 1.1; margin: 26px 0 10px; border: 0; color: #fff; padding: 0; }
  .cover .kicker { color: var(--gold); letter-spacing: .18em; font-size: 9pt; font-weight: 700; text-transform: uppercase; margin: 0; }
  .cover .subtitle { font-size: 14pt; color: #c9d3e1; margin: 0; max-width: 34em; }
  .cover .meta { margin-top: 36px; color: var(--muted); font-size: 10pt; }

  nav.toc { page-break-after: always; }
  nav.toc h2 { margin-top: 0; }
  nav.toc ol { list-style: none; padding: 0; margin: 0; columns: 2; column-gap: 32px; }
  nav.toc li { margin: 2px 0; break-inside: avoid; }
  nav.toc .toc-1 { font-weight: 700; margin-top: 12px; color: var(--navy); }
  nav.toc .toc-2 { padding-left: 14px; color: var(--muted); font-size: 9.5pt; }
  nav.toc a { color: inherit; text-decoration: none; }

  .chapter { page-break-before: always; }
  h1 { font-size: 24pt; color: var(--deep); margin: 0 0 6px; padding: 0 0 10px; border-bottom: 4px solid var(--gold); }
  h2 { font-size: 15pt; color: var(--navy); margin: 30px 0 8px; page-break-after: avoid; }
  h3 { font-size: 12pt; margin: 20px 0 6px; page-break-after: avoid; }
  p, ul, ol { margin: 0 0 10px; }
  a { color: var(--navy); }
  strong { color: var(--deep); }
  code { font: 9.5pt Consolas, monospace; background: var(--soft); padding: 1px 4px; border-radius: 4px; }

  figure { margin: 14px 0 10px; page-break-inside: avoid; }
  figure img { display: block; max-width: 100%; max-height: 205mm; margin: 0 auto; border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 2px 10px rgba(15,27,45,.10); }
  figcaption { text-align: center; font-size: 9pt; color: var(--muted); margin-top: 6px; }
  img.inline { height: 1.2em; vertical-align: -0.2em; }

  /* The key under a picture: the same discs as the markers. */
  figure + ol { list-style: none; counter-reset: key; padding: 0; margin: 4px 0 16px; }
  figure + ol > li { counter-increment: key; position: relative; padding: 6px 0 6px 42px; border-bottom: 1px solid var(--line); page-break-inside: avoid; }
  figure + ol > li:last-child { border-bottom: 0; }
  figure + ol > li::before { content: counter(key); position: absolute; left: 0; top: 5px; width: 28px; height: 28px; border-radius: 50%; background: var(--deep); color: #fff; border: 2.5px solid var(--gold); font: 700 12.5px/23px system-ui, sans-serif; text-align: center; }

  table { width: 100%; border-collapse: collapse; margin: 8px 0 16px; font-size: 10pt; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid var(--line); padding: 6px 9px; text-align: left; vertical-align: top; }
  th { background: var(--soft); color: var(--deep); }

  aside.box { border-radius: 10px; padding: 10px 14px 2px 46px; margin: 12px 0 16px; position: relative; page-break-inside: avoid; }
  aside.box::before { position: absolute; left: 14px; top: 9px; font-size: 16px; }
  aside.tip { background: #e3efe6; border-left: 4px solid #2f8a55; }
  aside.tip::before { content: "💡"; }
  aside.note, aside.remember { background: #e6edf7; border-left: 4px solid var(--navy); }
  aside.note::before, aside.remember::before { content: "ℹ️"; }
  aside.important { background: #fbefd4; border-left: 4px solid #d99a2b; }
  aside.important::before { content: "⚠️"; }

  /* Diagrams */
  .diagram { margin: 16px 0 18px; page-break-inside: avoid; }
  .diagram .title { font-size: 9pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--gold-ink); margin-bottom: 8px; }
  .flow { display: flex; align-items: stretch; gap: 0; }
  .flow .step { flex: 1; background: var(--soft); border: 1.5px solid var(--line); border-radius: 12px; padding: 10px 12px; font-size: 9.5pt; line-height: 1.4; }
  .flow .step b { display: block; color: var(--deep); font-size: 10.5pt; margin-bottom: 3px; }
  .flow .step .who { display: inline-block; margin-top: 6px; font-size: 8.5pt; color: var(--gold-ink); font-weight: 600; }
  .flow .step.dark { background: var(--deep); border-color: var(--deep); color: #c9d3e1; }
  .flow .step.dark b { color: #fff; }
  .flow .step.gold { background: #fbefd4; border-color: var(--gold); }
  .flow .arrow { flex: 0 0 26px; display: grid; place-items: center; color: var(--gold); font-size: 20px; font-weight: 700; }
  .stack { display: grid; gap: 6px; }
  .stack .level { display: grid; grid-template-columns: 170px 1fr; align-items: center; border-radius: 10px; overflow: hidden; border: 1.5px solid var(--line); }
  .stack .level b { background: var(--deep); color: #fff; padding: 9px 12px; font-size: 10pt; height: 100%; }
  .stack .level span { padding: 8px 12px; font-size: 9.5pt; }
  .stack .level:nth-child(2) b { background: #13284a; }
  .stack .level:nth-child(3) b { background: #1b3a66; }
  .stack .level:nth-child(4) b { background: #2c5189; }
  .stack .level:nth-child(5) b { background: #3d68a8; }
  .stack .level:nth-child(6) b { background: #5a84c0; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .cell { border-radius: 12px; padding: 12px 14px; font-size: 9.5pt; border: 1.5px solid var(--line); }
  .cell b { display: block; font-size: 10.5pt; margin-bottom: 3px; }
  .cell.green { background: #e3efe6; } .cell.amber { background: #fbefd4; border-color: var(--gold); } .cell.red { background: #f8e1de; } .cell.grey { background: var(--soft); }
  .rag { display: flex; border-radius: 10px; overflow: hidden; font-size: 9.5pt; font-weight: 600; }
  .rag div { padding: 10px 12px; }
  .rag .g { background: #2f8a55; color: #fff; flex: 5; } .rag .a { background: #d99a2b; color: #fff; flex: 10; } .rag .r { background: #c0392b; color: #fff; flex: 15; }
  .scale { display: flex; justify-content: space-between; font-size: 8.5pt; color: var(--muted); margin-top: 3px; }
  .ladder { display: grid; gap: 6px; }
  .ladder div { border-radius: 10px; padding: 8px 12px; font-size: 9.5pt; color: #fff; }
  .chips span { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 9pt; font-weight: 600; margin: 2px 4px 2px 0; }
  .chip-green { background: #e3efe6; color: #24663f; } .chip-amber { background: #fbefd4; color: #7a4f00; } .chip-red { background: #f8e1de; color: #9b2c25; } .chip-grey { background: #eceff3; color: #465163; } .chip-navy { background: #e6edf7; color: #1b3a66; }
  .roles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .roles div { border: 1.5px solid var(--line); border-radius: 12px; padding: 10px 12px; font-size: 9.5pt; background: #fff; page-break-inside: avoid; }
  .roles div b { display: block; color: var(--navy); font-size: 10.5pt; margin-bottom: 2px; }
  .roles div .icon { font-size: 18px; }

  .webbar { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px; padding: 10px 24px; background: var(--deep); color: #fff; font-size: 10.5pt; }
  .webbar a, .webbar button { color: #fff; background: transparent; border: 1px solid rgba(255,255,255,.25); border-radius: 8px; padding: 6px 12px; font: inherit; text-decoration: none; cursor: pointer; }
  .webbar a:hover, .webbar button:hover { background: rgba(255,255,255,.1); }
  .webbar .title { font-weight: 600; margin-right: auto; }
  h1[id], h2[id], h3[id] { scroll-margin-top: 64px; }
  @media print { .webbar { display: none; } }

  @media screen { .chapter { border-top: 1px solid var(--line); padding-top: 36px; margin-top: 56px; } }
</style>
</head>
<body>
${
  web
    ? `<header class="webbar"><span class="title">SIMS User Guide</span><button type="button" id="print">Print or save as PDF</button><a href="/">Back to SIMS</a></header>`
    : ""
}
<main>
  <section class="cover">
    <div class="band">
      ${logo}
      <h1>SIMS User Guide</h1>
      <p class="kicker">Strategic Initiative Management System</p>
      <p class="subtitle" style="margin-top:14px">What every page and card means, what it is for, and how to use it — in plain words, with pictures.</p>
    </div>
    <p class="meta">For everyone who uses SIMS. Pictures show a sample organisation, Meridian Financial Group; your own names, figures and wording will differ. Edition of ${built}.</p>
  </section>
  <nav class="toc">
    <h2>Contents</h2>
    <ol>${tocHtml}</ol>
  </nav>
${body}
</main>
${web ? '<script src="print.js"></script>' : ""}
</body>
</html>`;

if (web) {
  writeFileSync(join(webDir, "index.html"), html);
  // A file, not inline: the app's security policy blocks inline scripts.
  writeFileSync(
    join(webDir, "print.js"),
    'document.getElementById("print")?.addEventListener("click", () => window.print());\n',
  );
  console.log(`Guide ${join(webDir, "index.html")}`);
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
const htmlPath = join(outDir, `${baseName}.html`);
writeFileSync(htmlPath, html);
console.log(`HTML  ${htmlPath}`);

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  return candidates.find((path) => path && existsSync(path));
}

const browser = findBrowser();
if (!browser) {
  console.warn(
    "PDF   skipped: no Chrome/Edge found (set CHROME_PATH). The HTML file can be printed to PDF from any browser.",
  );
  process.exit(0);
}
const pdfPath = join(outDir, `${baseName}.pdf`);
execFileSync(
  browser,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-pdf-header-footer",
    `--print-to-pdf=${pdfPath}`,
    pathToFileURL(htmlPath).href,
  ],
  { stdio: "ignore", timeout: 180_000 },
);
if (!existsSync(pdfPath)) {
  console.error("PDF   failed: the browser did not produce a file.");
  process.exit(1);
}
console.log(`PDF   ${pdfPath}`);
