# Ichikawa 市川 — Market Scout

A personal, single-user app that turns a **recipe library into a weekly shopping list**,
then plots the pickup route through the **Jumbo Gent** store. The UI is a soft, fluffy
**kawaii-bento** surface: a recipe grid (RECIPES), a weekly bento tray (PLAN), a
generated shopping list, a one-off **Quick list** (typed by hand or scanned from a photo),
and an in-store route map.

Recipes come from a personal **HelloFresh corpus** (scraped by the engine below); a
committed seed (`data/recipes.sample.json`) keeps the app rendering on a fresh checkout
with no personal data.

## Language

The **interface is English** — every label, button, filter, empty state, aisle name and
error message. **Recipe content is not**: titles, subtitles, cuisine, tags, ingredient
names, step text and parallel tips render verbatim from the corpus and stay in whatever
language the recipe was written in (mostly Dutch, from HelloFresh BE).

Two consequences worth knowing before editing:

- The store lexicon in `data/jumbo-gent-store.json` splits the same way — zone `label`s
  are English, but every `keywords` entry (and every zone `id`) stays Dutch, because the
  keywords have to match Dutch ingredient names. Translating a keyword breaks routing.
- `CUISINE` in `IchikawaSurface.jsx` is keyed on the corpus' own cuisine values
  (`"Italiaans"`, `"Vis"`, …). Those are lookup keys, not copy — only the drawn food icon is shown.

## Lineage

Forked out of the **kage-gumi** monorepo, where Ichikawa was one of the personal
"operatives." It keeps the family lineage: the repo is named `kage-gumi-ichikawa`, the
UI keeps its `kg-` CSS class prefixes and `data-kg-*` attributes, and the kawaii-bento
look is unchanged. It now stands alone — its own Express server, Vite shell, and PWA,
with no KG dashboard around it.

## Look and feel

Kawaii-bento stays (cream ground, rounded fonts, the mascots). Matcha green is the accent since 02DEC26 (buttons, active tabs, chips, headings); sakura pink is kept for the mascots, the basket mark, the meat tag, delete and errors. Since 02DEC26 it carries
the craft learned building Futari:

- **Own drawn icons, no emoji in the interface.** `src/icons.jsx` (renderers + the brand `Mark`) over
  `src/iconGlyphs.js` (the shape data, plain JS so tests and the floorplan's SVG string can use it).
  One 24 grid, 1.8 stroke, `currentColor`. Kanji tab/section glyphs went too — they need a CJK font.
  `test/icons.test.mjs` fails if an emoji or kanji lands back in the chrome. Recipe content is untouched.
- **Brand mark**: a sakura basket with a matcha sprig, drawn (`public/icon.svg`). After changing it run
  `node scripts/render-icons.mjs` (180 px iOS + 512 px maskable PNG) and bump the `?v=` on the icon URLs.
- **Tab bar**: icon + label per job, and "start a week plan" as the raised round button in the middle (Surprise me, or pick dishes yourself). Add a recipe lives in Recipes.
- **One toast** (`src/ui.jsx` `Toast`): light pills — failures blush with an alert icon, confirmations matcha, undo cream.
- **iPhone**: the app root follows the visual viewport, so sheets stay above the keyboard; pinch-zoom is
  allowed and every field is 16 px (iOS only auto-zooms smaller ones); nothing scrolls the page sideways.
- **No dark mode, on purpose**: the cream ground stays in every phone theme (a dark ground behind the cream cards looked wrong, 02DEC26).

## Layout

One repo, two clients of the same Express server:

```
server/  engine/  src/  public/   the web app — Express API + Vite/React PWA
android/                          the native Android client
data/                             the corpus (gitignored) + committed seed
```

Both talk to the API documented below; `android/` never reads `data/` directly. Inside the
server, `server/store.mjs` is the only code that reads or writes `data/` (recipes, photo inbox,
pantry, lists, plan, history), through `store.forUser(userId)` — today always the owner, whose
store is `data/` itself. The
box deploy only ever builds and serves the web app — `scripts/autodeploy.ps1` skips its
rebuild entirely when a push touched only `android/`, so Android work never bounces the
running web app.

## Develop

```bash
npm install
cp .env.example .env   # optional — see below
```

Both env vars are **optional**. With `LOCK_PASSPHRASE` unset the passphrase gate is a
no-op pass-through, which is the normal local-dev setup: no unlock page, straight into
the app. Only the exposed box needs them filled in. A fresh checkout also needs no data
step — with `data/recipes/` empty the loader falls back to the committed seed and the
app renders (the API reports `source: "seed"` instead of `"corpus"`).

Two ways to run:

- **Split (hot-reload UI):** `npm run start` (Express API on 5273) in one terminal, then
  `npm run dev` (Vite UI on 5173, proxying `/api` → 5273) in another.
- **One port (built app):** `npm run build`, then `npm run start` — the Express server
  serves the built UI **and** the API together on `http://localhost:5273`.

`ICHIKAWA_DATA_DIR` points the server at another data folder and `ICHIKAWA_PORT` at
another port (`0` = any free one) — how `npm test` runs a real server without touching
`data/`. Tests: `npm test`.

## Recipe engine (HelloFresh)

The `engine/` scripts build the personal corpus. HelloFresh Belgium sits behind Datadome,
so capture is a manual, headed step:

```bash
npm run capture   # headed browser — log in to HelloFresh by hand, saves data/.hf-session.json
npm run pull      # discover past-box recipe detail URLs -> data/box-history-urls.txt
npm run enrich    # normalize recipe pages -> data/recipes/<id>.json   (pass URLs or --file)
npm run clean     # one-off: re-clean titles/steps across the corpus in place
```

The same normalizer is exposed in-app: **RECIPES → ＋ Add a recipe** (phone and
desk) posts a link to `POST /api/recipes/add`, which pulls the page's schema.org
recipe into `data/recipes/<id>.json` and drops the dish straight into the library —
no command line needed for a one-off add.

Its data lives under `data/` and is **gitignored**: `data/recipes/` (the corpus),
`data/.hf-session.json` (saved login), `data/.hf-creds.json` (optional), the browser
profile, and `data/box-history-urls.txt`. Only the seed and the store map are committed.

## API

The Express server in `server/index.js` is the whole contract — the React shell is just
one client of it, and a second client (a native Android app, a script) needs nothing the
web UI doesn't already use. All payloads are JSON.

| Method | Path | Body / notes |
| --- | --- | --- |
| `GET` | `/api/recipes` | → `{ recipes, source, count }`; `source` is `corpus`, `seed` or `empty` |
| `POST` | `/api/recipes/add` | `{ url }` — fetches + normalizes a schema.org recipe page. Slow (up to 55 s), `422` when the page has no recipe markup, `504` on timeout. `400` for a link to a private / local address (loopback, LAN, tailnet, metadata) — SSRF guard in `engine/safe-fetch.mjs`, every redirect hop re-checked |
| `POST` | `/api/recipes/:id/remove` | soft-remove — sets `keep:false`, never deletes |
| `PUT` | `/api/recipes/:id` | partial patch of the editable fields; absent fields are left alone |
| `PUT` | `/api/recipes/:id/ingredients` | `{ ingredients: [{name, qty, unit}] }`, max 100 rows |
| `POST` | `/api/recipes/photo` | `{ dataUrl, note? }` — base64 JPG/PNG/WEBP/HEIC, max 15 MB. Stores only; no AI call happens here |
| `POST` | `/api/recipes/photo/recipe` | `{ ids: [photoId, …] }` — max 4 photos, read as pages of **one** dish → `{ ok, recipe }`. The only route that calls an LLM (and costs money). `503` without a key, `415` for HEIC, `422` when the pages aren't a recipe, `504` past 90 s |
| `GET` | `/api/recipes/photo-inbox` | → `{ items }`, pending photos, newest first |
| `GET` | `/api/recipes/photo/:id/image` | raw image bytes |
| `DELETE` | `/api/recipes/photo/:id` | hard delete — image + sidecar |
| `GET` | `/api/pantry` | → `{ items, count }` — the home stock, `[{name, unit, qty, added}]` |
| `PUT` | `/api/pantry` | `{ items: [...] }` — replaces the whole list, max 400 rows. `qty` is a number > 0 or `null` ("have some, amount unknown"); `added` is `YYYY-MM-DD` |
| `GET` | `/api/shopping` | → `{ items, count }` — manual list extras (toothpaste, coffee), `[{name, unit, qty}]` |
| `PUT` | `/api/shopping` | `{ items: [...] }` — replaces the whole list, max 400 rows. `qty` is a number > 0 or `null` ("just grab some"); a blank/bad amount degrades to `null`, never drops the line |
| `GET` | `/api/quicklist` | → `{ items, checked, count }` — the one-off "quick" list (`[{name, unit, qty}]` + ticked line keys), independent of the plan and pantry |
| `PUT` | `/api/quicklist` | `{ items: [...], checked: [...] }` — replaces the whole quick list, max 400 rows; `checked` is a bounded list of `lineKey()` strings |
| `POST` | `/api/quicklist/scan` | `{ dataUrl }` — base64 JPG/PNG/WEBP, max 15 MB. Reads one photographed list → `{ text }` (one item per line). Uses Claude vision when `ANTHROPIC_API_KEY` is set, else the free local tesseract.js (Dutch + English) — no API account needed. Nothing is stored. `415` for HEIC, `422` when it isn't a list; `ICHIKAWA_OCR=off` disables the free backend |
| `GET` | `/api/plan` | → the week plan document (see below) + `updated` |
| `PUT` | `/api/plan` | the whole plan document; sanitized through `src/lib/plan.js` `sanitizePlanDoc` (7 slots per week, servings 1–24, weeks older than 35 days dropped) |
| `GET` | `/api/history` | → `{ items }`, what was cooked, newest first: `[{id, recipeId, title, date, servings}]` |
| `POST` | `/api/history` | `{ recipeId, title, date: YYYY-MM-DD, servings }` → `{ ok, item }`; max 3000 entries kept |
| `DELETE` | `/api/history/:id` | removes one entry (the undo of "Cooked it"); `404` when gone |
| `GET` | `/api/health` | → `{ ok, service, version }` — answers **before** the lock, carries no data |

`PUT /api/recipes/:id` also takes `favorite: true|false` (★) and `keep: true` (the undo of
a library remove).

**The plan document** (`data/plan.json`, gitignored) is shared by every device, so the phone
and the laptop plan the same week:

```json
{ "v": 2, "servingsDefault": 2,
  "weeks":   { "2026-11-30": [ {"id": "…", "servings": 2}, null, {"id": "…", "servings": 3, "leftover": true}, … ] },
  "checked": { "2026-11-30": ["<line key>", …] },
  "forced":  { "2026-11-30": ["<line key>", …] },
  "cooked":  { "2026-11-30:0:<recipeId>": { "historyId": "…", "taken": [{name, unit, qty}] } } }
```

A week is always 7 slots (MON..SUN), `null` = nothing planned. `leftover: true` means that
day eats what the nearest earlier day with the same dish cooked: that day cooks for both, the
leftover day buys nothing. Line keys are `src/lib/shopping.js` `lineKey()` (= the pantry key).
`taken` is exactly what "Cooked it" removed from the pantry, so its undo puts back only that.

Two behaviours worth knowing before writing a second client:

- **Copy-on-write.** While the corpus is empty the app serves the committed seed. The
  first write to a seed-only recipe materializes the *entire* served set into
  `data/recipes/` — because the loader flips to corpus-only the moment any file exists.
  So one edit from the Android app converts the whole library from seed to corpus. That
  is intended, not a bug, but it means "edit one recipe" is a bigger write than it looks.
- **Ids are path-checked.** Every `:id` route rejects `/`, `\` and `..` with a `400`.
- **Ingredient lines are repaired on read.** A line like `{ name: "½ stuk(s) Ui", qty: null }`
  (the importer missed the amount) is served as `{ name: "Ui", qty: 0.5, unit: "stuk" }` —
  `src/lib/ingredients.js`, applied in the loader only when the line has no qty/unit of its
  own. Files on disk are not rewritten; an edit saved from the app stores the clean form.
- **The pantry is whole-list PUT, and matching is fuzzy on purpose.** It is one small
  single-user file, so replacing the array is simpler and race-free enough. A client must
  match a pantry line to a recipe ingredient the way `src/lib/pantry.js` does — the route
  engine's `normalize()` plus a unit-alias table — or `(s) Ui / stuk` and `Ui / stuks`
  will look like two different things and the same onion gets bought twice.
- **Photos cost money exactly once, on request.** Uploading a photo is dumb storage.
  `POST /api/recipes/photo/recipe` is the one route that sends the images to Claude
  (`claude-opus-5`, vision — see `engine/photo-to-recipe.mjs`) and writes the result to
  `data/recipes/<id>.json`. `POST /api/quicklist/scan` reads a shopping list the same
  way when `ANTHROPIC_API_KEY` is present, and otherwise falls back to the free local
  tesseract.js OCR (`engine/ocr-shopping-list.mjs`) — so scanning a list works with no
  API account at all. Converted photos stay on disk with `status:"done"` and `recipeId`
  on their sidecar, so they drop out of `/api/recipes/photo-inbox` but the recipe's
  `image` (which points at the first page) keeps working.
- **Input limits** (`server/guard.mjs`). Every `:id` must be a plain slug (`[A-Za-z0-9._-]`,
  no leading dot, no `..`, ≤ 200) or the route answers `400 { error: "invalid id" }`. Uploaded and
  scanned images are checked by their magic bytes; a file whose bytes are not the JPG / PNG /
  WEBP / HEIC its label claims is `400`. A malformed or oversized JSON body answers JSON
  (`400` / `413`), never an HTML page. Per client IP (behind the tunnel: `CF-Connecting-IP`):
  10 passphrase tries per 15 min, 300 writes per minute, 60 photo uploads and 20 heavy calls
  (add-by-link, photo → recipe, scan) per 10 min — over it is `429` with `Retry-After`.

### Auth for a non-browser client

`server/lock.mjs` fronts everything. When `LOCK_PASSPHRASE` is unset the gate is a
pass-through and no auth is needed at all — which is the simplest way to develop against
a local server. Against the tunnelled host, the flow is a cookie:

```
POST /__unlock   {"passphrase": "..."}   →  302 + Set-Cookie: ichikawa_lock=<token>
```

Send that cookie on every subsequent request. It is an `HttpOnly`, `SameSite=Lax`,
~30-day HMAC token — an Android client needs a cookie jar (OkHttp `CookieJar`, or read
the `Set-Cookie` header and store the value yourself). Notes:

- `/api/*` **always** answers JSON, including `401 {"error":"locked"}` when locked out —
  a non-browser client never has to parse the HTML lock page.
- A `GET` for a non-`/api` path answers the lock page as **`200` HTML**, not a `401`.
  Don't treat "got a 200" as "authenticated" when probing.
- `/icon.svg`, `/apple-touch-icon.png`, `/manifest.webmanifest`, `/favicon.ico` and
  `/sw.js` pass the gate unauthenticated by design.

## Box deploy

Runs under PM2 via `ecosystem.config.cjs` (one app on port 5273):

```bash
npm ci && npm run build
pm2 start ecosystem.config.cjs
```

Expose it with a Cloudflare Tunnel ingress: `ichikawa.kage-gumi.com → localhost:5273`.

### Auto-deploy (Windows box)

A bare `git pull` is **not** a deploy: the server serves the pre-built `dist/`, so
without a rebuild + PM2 reload new commits never reach the running app. The box is
a Windows / PowerShell host, so `scripts/autodeploy.ps1` closes that gap — it
fetches the deploy branch and, only when new commits arrived, runs `npm ci` (when
deps changed), `npm run build`, and `pm2 reload`. It is a cheap no-op when nothing
changed and guards against overlapping runs, so it is safe on a tight schedule.

Register it with Task Scheduler to run every 10 minutes (adjust the clone path):

```powershell
schtasks /Create /TN "ichikawa-autodeploy" /SC MINUTE /MO 10 /F `
  /TR "powershell -NoProfile -ExecutionPolicy Bypass -File C:\dev\kage-gumi-ichikawa\scripts\autodeploy.ps1"
```

Deploy branch and PM2 app name are overridable via `ICHIKAWA_DEPLOY_BRANCH`
(default `main`) and `ICHIKAWA_PM2_APP` (default `kage-gumi-ichikawa`).

One-time bootstrap on the box (PowerShell — note `&&` is **not** a valid separator
in Windows PowerShell 5.x, so run the steps on separate lines):

```powershell
git pull
npm ci
npm run build
pm2 reload kage-gumi-ichikawa
```

That lands the first build; then register the scheduled task above.
