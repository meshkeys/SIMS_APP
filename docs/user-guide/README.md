# SIMS User Guide: how it is made

The User Guide is the plain-language manual for **all staff**. It is separate from the
technical documentation in `docs/`. It explains every page and card in everyday words and
leads with pictures. It stays **generic**: the pictures show the sample organisation
(Meridian Financial Group), but the text never assumes any one organisation's settings.

- **Chapters:** `01-welcome.md` … `14-glossary.md` in this folder. The order is set in
  `scripts/build-user-guide.mjs` (`CHAPTERS`).
- **Pictures:** `images/*.jpg`, made by `scripts/guide/capture-screens.mjs`. Never edit them
  by hand; retake them.
- **Output:** `docs/dist/SIMS-User-Guide.pdf` and `.html` (`npm run guide:build`).
- **In the app:** the web app's build also writes a web edition to
  `apps/client/public/guide/` (not committed), served at `/guide/index.html`. The **?**
  beside the bell opens it at the part about the current page.

## Writing conventions

- Write for someone who has never used SIMS: short sentences, everyday words, no
  technical terms. Explain what each card **means**, **why** it is there, and **what to
  do** with it.
- Show before telling. Put the picture first, then a numbered list whose numbers match the
  **gold markers** drawn on the picture. The markers are set in `capture-screens.mjs`, so
  if you change one, change the list too.
- A paragraph holding only an image becomes a captioned figure. A numbered list straight
  after it is styled as the key (navy discs).
- Boxes: start a blockquote with **Tip:**, **Note:**, **Remember:** or **Important:**.
- Diagrams are small HTML blocks with the classes in the builder's stylesheet: `flow`
  (steps and arrows), `stack` (levels), `ladder`, `grid2` (cells coloured green, amber,
  red or grey), `rag`, `chips` and `roles`.
- Use button and heading names **exactly** as the app shows them, in bold.
- Give the rules as **samples** ("sample limits; your organisation sets its own").
- Headings the app links to end in a **fixed anchor**, `## Heading {#id}`. Never rename
  or remove one without changing `apps/client/src/lib/help.ts`; the client tests check
  them. A new page in the app needs an entry there.

## Retaking the pictures

Use a **test** database and test ports, never the live system or your own dev servers.

1. Seed the test database with the demo organisation. The seed connects with
   `DATABASE_ADMIN_URL`, so point it at the test database:
   `DATABASE_ADMIN_URL=<TEST_DATABASE_ADMIN_URL> DATABASE_URL=<TEST_DATABASE_URL> npx tsx prisma/seed/run.ts`
   (from `apps/server`).
2. Build the server, then start it on port 3100 against the test database, with the email
   sent to a dummy host and high rate limits (the pictures sign in many times):
   `RATE_LIMIT_AUTH_PER_MINUTE=2000 RATE_LIMIT_PER_MINUTE=20000 PORT=3100 DATABASE_URL=<TEST_DATABASE_URL> APP_URL=http://localhost:4174 CORS_ORIGINS=http://localhost:4174 SMTP_HOST=localhost SMTP_PORT=1025 JOBS_DRIVER=inline node dist/main.js`
   Add `SIMS_LICENCE_FILE=<a licence file>` (issued with `npm run licence:issue`, chapter 31
   of the technical docs) so the pictures show a licensed SIMS. Without it the test copy
   runs its trial and system administrators see the trial notice at the top of every
   picture. Take the **admin-licence** picture without it: it shows the trial and the
   install card.
3. Build the client and serve it on port 4174:
   `npx vite build && SIMS_API_URL=http://localhost:3100 npx vite preview --port 4174 --strictPort`
   (from `apps/client`).
4. Add the sample project, meetings and two subsidiaries with group roles once:
   `npm run guide:sample`.
5. Take all the pictures (about four minutes): `npm run guide:screens`, or only some by
   name, for example `npm run guide:screens -- register request-change`. It warns when a
   marker is not found.
6. Look at the changed pictures, then `npm run guide:build`.

Settings: `GUIDE_URL` (default `http://localhost:4174`), `GUIDE_API` (default
`http://localhost:3100/api/v1`), `GUIDE_PASSWORD` (the demo password) and `CHROME_PATH`.

## Keep it current

Every slice that changes what people see updates the guide in the same change: the text,
the markers and the pictures.
