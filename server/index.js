// Ichikawa — standalone Express server.
//
// Serves the built kawaii-bento UI (dist/) and the recipe API. Forked out of
// kage-gumi's frontend/server/index.js (the loadIchikawaRecipes loader + the two
// recipe routes), rebuilt to stand on its own with no KG runtime around it.
//
// Data layout (repo-root relative, resolved from import.meta.url so cwd doesn't matter):
//   data/recipes/            — personal corpus, one JSON per recipe OR a {recipes:[...]} bundle (gitignored)
//   data/recipes.sample.json — committed seed fallback ({recipes:[...]} or a bare array)
//
// Never a 500 on missing data: a missing corpus dir/file degrades to the seed, a
// missing seed degrades to an empty list.

import express from "express";
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { processUrl } from "../engine/enrich-recipes.mjs";
import { assertPublicUrl } from "../engine/safe-fetch.mjs";
import { photosToRecipe, hasCredentials } from "../engine/photo-to-recipe.mjs";
import { scanShoppingList } from "../engine/scan-shopping-list.mjs";
import { ocrShoppingList } from "../engine/ocr-shopping-list.mjs";
import lock from "./lock.mjs";
import httpsOnly from "./https-only.mjs";
import { isSafeId, sniffImage, rateLimit, envInt, jsonErrors } from "./guard.mjs";
import { sanitizePlanDoc } from "../src/lib/plan.js";
import { fixRecipe } from "../src/lib/ingredients.js";
import { sanitizeRegulars } from "../src/lib/regulars.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

// ─── manual .env loader (no `dotenv` dependency) ─────────────────────────────
// Reads .env from the repo root, once, before anything below reads
// process.env (LOCK_PASSPHRASE / LOCK_SESSION_SECRET in particular). Only sets
// a var that isn't already in the environment, so real process env (PM2
// ecosystem config, shell export) always wins over the file. Comments (#) and
// blank lines are skipped; values may be wrapped in single or double quotes.
(function loadDotEnv() {
  try {
    const envPath = path.join(REPO_ROOT, ".env");
    if (!existsSync(envPath)) return;
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const eq = t.indexOf("=");
      if (eq <= 0) continue;
      const key = t.slice(0, eq).trim();
      let val = t.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  } catch (e) {
    console.warn("[env] failed to load .env:", e?.message || e);
  }
})();

// ICHIKAWA_DATA_DIR points the whole server at another data folder — the test
// suite runs against a throwaway copy, never the real corpus. The committed seed
// always comes from the repo.
const DATA_DIR = process.env.ICHIKAWA_DATA_DIR ? path.resolve(process.env.ICHIKAWA_DATA_DIR) : path.join(REPO_ROOT, "data");
const PKG_VERSION = (() => {
  try { return JSON.parse(readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")).version || ""; } catch { return ""; }
})();
const RECIPES_DIR = path.join(DATA_DIR, "recipes");
// Photo inbox: a phone snapshot of a cookbook page / recipe card parks here as
// <id>.<ext> + a <id>.json sidecar until it is turned into a real recipe under
// data/recipes/. Uploading stays DUMB storage — no AI, no key, no cost. The one
// place that reads a photo with an LLM is the explicit
// POST /api/recipes/photo/recipe below, which the user has to ask for.
// Gitignored: these are personal photos.
const PHOTO_DIR = path.join(DATA_DIR, "photo-inbox");
const SEED_FILE = path.join(REPO_ROOT, "data", "recipes.sample.json");

// Write-then-rename: a crash or a full disk mid-write leaves the old file, never
// half a JSON document (the plan is rewritten on every tap).
function writeJsonAtomic(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, file);
}

// Local calendar day (the kitchen's, not UTC) as YYYY-MM-DD.
function todayLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const DIST_DIR = path.join(REPO_ROOT, "dist");

// Load the recipe corpus, falling back to the committed seed, then to empty.
// Reports which source answered so the UI/logs can tell live corpus from seed.
function loadIchikawaRecipes() {
  const recipes = [];
  // 1) personal corpus (gitignored) — one JSON per recipe (or a {recipes:[...]} bundle)
  try {
    for (const e of readdirSync(RECIPES_DIR, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.toLowerCase().endsWith(".json")) continue;
      try {
        const r = JSON.parse(readFileSync(path.join(RECIPES_DIR, e.name), "utf8"));
        if (Array.isArray(r?.recipes)) recipes.push(...r.recipes);
        else if (r && r.id) recipes.push(r);
      } catch {}
    }
  } catch {}
  // Soft-removed recipes (keep:false, set via POST .../remove) stay excluded so a cull
  // persists across reloads. Seed recipes / anything without a keep field are kept.
  // fixRecipe: lines like "½ stuk(s) Ui" with no qty get their amount back out of
  // the name (src/lib/ingredients.js) — at read time, the files stay as captured.
  if (recipes.length) return { recipes: recipes.filter((r) => r.keep !== false).map(fixRecipe), source: "corpus" };
  // 2) committed seed fallback (may be {recipes:[...]} or a bare array)
  try {
    const seed = JSON.parse(readFileSync(SEED_FILE, "utf8"));
    const arr = Array.isArray(seed?.recipes) ? seed.recipes : Array.isArray(seed) ? seed : [];
    return { recipes: arr.filter((r) => r.keep !== false).map(fixRecipe), source: "seed" };
  } catch {}
  return { recipes: [], source: "empty" };
}

// Coerce a client-supplied ingredient list into clean, safe records before it
// touches disk. Blank-name rows are dropped, qty becomes a finite number or null,
// name/unit are trimmed strings. Returns null when the payload isn't an array, or
// an array (possibly empty) of {name, qty, unit}. Bounded so a bad/huge payload
// can't bloat a corpus file.
const MAX_INGREDIENTS = 100;
const MAX_FIELD = 120;
function sanitizeIngredients(input) {
  if (!Array.isArray(input)) return null;
  const out = [];
  for (const it of input.slice(0, MAX_INGREDIENTS)) {
    if (!it || typeof it !== "object") continue;
    const name = String(it.name ?? "").trim().slice(0, MAX_FIELD);
    if (!name) continue; // an ingredient with no name is meaningless — skip it
    const unit = String(it.unit ?? "").trim().slice(0, MAX_FIELD);
    let qty = it.qty;
    if (qty === "" || qty == null) qty = null;
    else { qty = Number(qty); if (!Number.isFinite(qty)) qty = null; }
    out.push({ name, qty, unit });
  }
  return out;
}

// Coerce a client-supplied step list into clean records. Each step becomes
// {text, minutes, mode}: text trimmed (rows with empty text are dropped), minutes
// a finite non-negative number or null, mode "active" | "passive" (defaults active).
const MAX_STEPS = 60;
const MAX_STEP_TEXT = 1200;
function sanitizeSteps(input) {
  if (!Array.isArray(input)) return null;
  const out = [];
  for (const s of input.slice(0, MAX_STEPS)) {
    if (!s || typeof s !== "object") continue;
    const text = String(s.text ?? "").trim().slice(0, MAX_STEP_TEXT);
    if (!text) continue; // a step with no text is meaningless — skip it
    let minutes = s.minutes;
    if (minutes === "" || minutes == null) minutes = null;
    else { minutes = Number(minutes); minutes = Number.isFinite(minutes) && minutes >= 0 ? minutes : null; }
    const mode = s.mode === "passive" ? "passive" : "active";
    out.push({ text, minutes, mode });
  }
  return out;
}

// A trimmed string, or undefined when the value isn't a string (so the caller can
// tell "absent / skip" from "set to empty").
function sanitizeStr(v) { return typeof v === "string" ? v.trim().slice(0, MAX_FIELD) : undefined; }
// A finite non-negative number, or undefined (blank / bad → skip, never wipe).
function sanitizeNum(v) {
  if (v === "" || v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
// An array of trimmed non-empty tag strings, or undefined when not an array.
const MAX_TAGS = 40;
function sanitizeTags(v) {
  if (!Array.isArray(v)) return undefined;
  return v.map((t) => String(t ?? "").trim().slice(0, MAX_FIELD)).filter(Boolean).slice(0, MAX_TAGS);
}

// Build a partial patch from a PUT body: ONLY the editable fields actually present
// (and valid) end up in the returned object, so a merge never wipes a field the
// client didn't send.
function buildRecipePatch(body) {
  if (!body || typeof body !== "object") return {};
  const patch = {};
  for (const k of ["title", "subtitle", "cuisine", "parallelTip"]) {
    if (k in body) { const s = sanitizeStr(body[k]); if (s !== undefined) patch[k] = s; }
  }
  for (const k of ["servings", "totalTime", "prepTime", "activeTime"]) {
    if (k in body) { const n = sanitizeNum(body[k]); if (n !== undefined) patch[k] = n; }
  }
  if ("tags" in body) { const t = sanitizeTags(body.tags); if (t !== undefined) patch.tags = t; }
  if ("favorite" in body && typeof body.favorite === "boolean") patch.favorite = body.favorite;
  // keep:true is the undo of a library remove (POST …/remove sets keep:false)
  if (body.keep === true) patch.keep = true;
  if ("ingredients" in body) { const ing = sanitizeIngredients(body.ingredients); if (ing) patch.ingredients = ing; }
  if ("steps" in body) { const st = sanitizeSteps(body.steps); if (st) patch.steps = st; }
  return patch;
}

// ─── Photo inbox helpers ────────────────────────────────────────────────────
// Only real camera-roll image types are accepted; the extension is DERIVED from
// the allow-listed mime, never from anything the client names, so a payload can
// never choose its own file extension.
const PHOTO_MIME_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};
// HEIC and HEIF share one container and phones label them either way.
const sameImageType = (sniffed, declared) => !!sniffed && (sniffed === declared ||
  (/^image\/hei[cf]$/.test(sniffed) && /^image\/hei[cf]$/.test(declared)));
const MAX_PHOTO_BYTES = 15 * 1024 * 1024; // ~15 MB decoded — a phone photo, not a scan dump
const MAX_NOTE = 200;

// A short, single-line note ("kookboek p. 42"). Control characters stripped so a
// pasted note can't smuggle newlines/escapes into the sidecar.
function sanitizeNote(v) {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_NOTE);
}

// Sortable + filesystem-safe: millis prefix keeps newest-first trivial, the
// random suffix defuses same-millisecond collisions. No `/`, `\` or `..` by
// construction (both halves are [0-9a-z] plus the single separating dash).
function newPhotoId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Read every sidecar in the inbox, newest first. A missing dir is not an error —
// it just means nothing has been photographed yet.
function readPhotoInbox() {
  const items = [];
  try {
    for (const e of readdirSync(PHOTO_DIR, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.toLowerCase().endsWith(".json")) continue;
      try {
        const it = JSON.parse(readFileSync(path.join(PHOTO_DIR, e.name), "utf8"));
        if (it && it.id && it.file) items.push(it);
      } catch {}
    }
  } catch {}
  return items.sort((a, b) => String(b.addedDate || "").localeCompare(String(a.addedDate || "")));
}

// ─── duplicate guard ─────────────────────────────────────────────────────────
// Adding the same dish twice is the mistake this app makes easiest: the link
// route is a paste (the same link goes in twice), the photo route is a snapshot
// of a page that may already be in the library. Both write a NEW corpus file, so
// the duplicate becomes a second card that can also land twice in the week and
// double its own ingredients on the shopping list.
//
// Two recipes are the same dish when their source URL OR their title matches
// after normalization. Soft-removed recipes (keep:false) never count — re-adding
// one is how you bring it back, and loadIchikawaRecipes drops them already.

// The same page reached two ways must collapse to one key: scheme and host case,
// a leading www., a trailing slash, tracking params and the #hash are all noise.
const TRACKING_PARAM = /^(utm_|fbclid|gclid|mc_(cid|eid)|ref|source|igshid$)/i;
function canonicalUrl(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  try {
    const u = new URL(s);
    for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAM.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = u.pathname.replace(/\/+$/, "");
    return `${host}${pathname}${u.search}`;
  } catch {
    return s.toLowerCase();
  }
}

// "Kip-curry  met RIJST!" and "kip curry met rijst" are one dish.
function normalizeTitle(raw) {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// First existing recipe that is the same dish as {sourceUrl, title}, or null.
// exceptId skips the recipe being refreshed — re-enriching the same page is an
// update, not a duplicate.
function findDuplicate(recipes, { sourceUrl = "", title = "", exceptId = "" } = {}) {
  const url = canonicalUrl(sourceUrl);
  const name = normalizeTitle(title);
  if (!url && !name) return null;
  for (const r of recipes) {
    if (!r || r.keep === false || (exceptId && r.id === exceptId)) continue;
    if (url && canonicalUrl(r.sourceUrl) === url) return r;
    if (name && normalizeTitle(r.title) === name) return r;
  }
  return null;
}

// 409 + the card it collides with, so the UI can name it and offer "add anyway".
function duplicateResponse(res, dup, extra = {}) {
  return res.status(409).json({
    error: `“${dup.title || dup.id}” is already in your library`,
    duplicate: { id: dup.id, title: dup.title || dup.id },
    ...extra,
  });
}

// processUrl writes data/recipes/<derived-id>.json itself, merging into that file
// when it already exists. Right for a re-enrich of the SAME page, wrong when two
// different pages derive the same id (two sites' "pasta") — the second add would
// silently eat the first. So snapshot the corpus before the call and put it back
// whenever the result must not stand: a blocked duplicate, or an id collision
// that has to be re-saved under a free id instead.
function snapshotCorpus() {
  const files = new Map();
  try {
    for (const e of readdirSync(RECIPES_DIR, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.toLowerCase().endsWith(".json")) continue;
      files.set(e.name, readFileSync(path.join(RECIPES_DIR, e.name), "utf8"));
    }
  } catch {} // no corpus dir yet — an empty snapshot just deletes whatever appeared
  return files;
}

function restoreCorpus(snap) {
  if (!snap) return;
  try {
    for (const e of readdirSync(RECIPES_DIR, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.toLowerCase().endsWith(".json")) continue;
      const full = path.join(RECIPES_DIR, e.name);
      const was = snap.get(e.name);
      if (was === undefined) unlinkSync(full);
      else if (was !== readFileSync(full, "utf8")) writeFileSync(full, was);
    }
  } catch (err) {
    console.error("[ichikawa] corpus restore failed:", err?.message || err);
  }
}

const app = express();
app.use(httpsOnly); // before lock — the passphrase page must never render over http
// Liveness probe for the deploy smoke test — answered BEFORE the lock, and it
// carries nothing but the service name and version.
app.get("/api/health", (_req, res) => res.json({ ok: true, service: "ichikawa", version: PKG_VERSION }));
// ─── Abuse limits (REL-03) — per client IP, in memory ───────────────────────
// Passphrase guesses: a handful per quarter hour, counted BEFORE the lock sees them.
// Writes: generous (a fast tapper on the plan stays far under). Heavy: the routes
// that fetch the web, read photos with Claude or OCR — slow and/or billed. Uploads:
// 15 MB each, so a separate, tighter bucket than plain writes. ICHIKAWA_RATE_* let
// the test suite lower a limit; production uses the defaults.
const unlockLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: envInt("ICHIKAWA_RATE_UNLOCK", 10),
  message: "too many attempts — please wait 15 minutes and try again" });
const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: envInt("ICHIKAWA_RATE_WRITE", 300) });
const heavyLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: envInt("ICHIKAWA_RATE_HEAVY", 20),
  message: "that is a lot of reading in a short time — please wait a few minutes" });
const uploadLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: envInt("ICHIKAWA_RATE_UPLOAD", 60),
  message: "too many photos in a short time — please wait a few minutes" });
app.post("/__unlock", unlockLimiter);
app.use(lock); // FIRST gate — everything below is behind it, including static + /api
// Every route keeps the SMALL default body limit (~100kb) — except the photo
// upload, which brings its own 25mb parser. The global parser has to step aside
// for that one path, or it would 413 a phone photo before the route ever runs.
const PHOTO_UPLOAD_PATH = "/api/recipes/photo";
const SCAN_PATH = "/api/quicklist/scan"; // one-shot OCR of a list screenshot (25mb parser, no storage)
const jsonSmall = express.json();
app.use((req, res, next) => ((req.path === PHOTO_UPLOAD_PATH || req.path === SCAN_PATH) ? next() : jsonSmall(req, res, next)));
app.use("/api", (req, res, next) => (req.method === "GET" || req.method === "HEAD" ? next() : writeLimiter(req, res, next)));
// One id rule for every :id route (recipes, photos, history): no path tricks, no
// odd characters, bounded. Runs before any handler touches the disk.
app.param("id", (req, res, next, id) => (isSafeId(id) ? next() : res.status(400).json({ error: "invalid id" })));

app.get("/api/recipes", (_req, res) => {
  const { recipes, source } = loadIchikawaRecipes();
  res.json({ recipes, source, count: recipes.length });
});

// Add from URL: fetch a public recipe page (schema.org JSON-LD), normalize it into
// the corpus shape, and write data/recipes/<id>.json — the same pipeline the
// `npm run enrich` engine uses, exposed so the app (phone included) can add a recipe
// without the command line. Returns the normalized recipe so the UI can show it at once.
const BLOCKED_LINK_MSG = "that link points to a private or local address — only public recipe pages can be added";
app.post("/api/recipes/add", heavyLimiter, async (req, res) => {
  const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
  if (!url) return res.status(400).json({ error: "please provide a recipe URL" });
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return res.status(400).json({ error: "that does not look like a valid URL" });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return res.status(400).json({ error: "only http(s) links can be added" });
  }
  // SSRF guard (REL-04): a link to the box itself, the LAN, the tailnet or a metadata
  // address is refused before anything is fetched or written. processUrl checks again
  // and pins every hop (engine/safe-fetch.mjs); this early check just answers fast.
  try {
    await assertPublicUrl(parsed);
  } catch (err) {
    // Every refusal there is URL_BLOCKED; a name that doesn't resolve is most likely a typo.
    const unknownSite = /does not resolve/.test(String(err?.message));
    return res.status(400).json({ error: unknownSite ? "that site could not be found — please check the link" : BLOCKED_LINK_MSG });
  }
  // "Add it anyway" — the user has seen the collision and wants both cards.
  const force = req.body?.force === true;

  // The link alone already catches the common case (same page pasted twice), and
  // it catches it before a single byte is fetched.
  const { recipes: before, source } = loadIchikawaRecipes();
  if (!force) {
    const dup = findDuplicate(before, { sourceUrl: url });
    if (dup) return duplicateResponse(res, dup);
  }
  // processUrl writes straight into RECIPES_DIR, and the loader flips to
  // corpus-only the moment any file is there — so on a seed install the first
  // add would hide the seed and, with it, everything the guard compares against.
  if (source === "seed") materializeSeedIfEmpty();
  const snapshot = snapshotCorpus();

  try {
    // Bound the whole fetch+render so a slow/blocking site fails with a message
    // instead of hanging the request until the browser/tunnel drops it ("Load failed").
    let recipe = await Promise.race([
      processUrl(url),
      new Promise((_, reject) => setTimeout(() => reject(new Error("__timeout__")), 55000)),
    ]);
    // The title only exists once the page is read, so the second half of the
    // check runs here — and rolls the write back when it fails.
    if (!force) {
      const dup = findDuplicate(before, { title: recipe.title, sourceUrl: recipe.sourceUrl, exceptId: recipe.id });
      if (dup) {
        restoreCorpus(snapshot);
        return duplicateResponse(res, dup);
      }
    }
    // Re-adding is the way back for a culled dish — and, now that the guard
    // sends people there, it has to actually stick. processUrl carries the old
    // keep flag over (right for a plain refresh), but deliberately pasting the
    // link of a soft-removed recipe means "I want this one in the library again".
    const unculled = recipe.keep === false;
    if (unculled) recipe = { ...recipe, keep: true };
    // Not a duplicate, but its derived id belongs to a different recipe that
    // processUrl just merged over. Undo that and give this one a free id.
    const collided = before.find((r) => r.id === recipe.id && canonicalUrl(r.sourceUrl) !== canonicalUrl(recipe.sourceUrl));
    if (collided) {
      restoreCorpus(snapshot);
      recipe = { ...recipe, id: freeRecipeId(recipe.id) };
    }
    if (collided || unculled) {
      writeFileSync(path.join(RECIPES_DIR, `${recipe.id}.json`), JSON.stringify(recipe, null, 2));
    }
    return res.json({ ok: true, recipe });
  } catch (err) {
    const msg = err?.message || String(err);
    console.error(`[ichikawa] add-from-URL failed for ${url}:`, msg);
    if (msg === "__timeout__") {
      return res.status(504).json({ error: "the page took too long to load — please try again" });
    }
    // A redirect hop into a private address, caught mid-fetch.
    if (err?.code === "URL_BLOCKED") return res.status(400).json({ error: BLOCKED_LINK_MSG });
    // No recipe markup, network/Datadome block, etc. — gentle human message; the
    // technical reason stays in the server log above.
    return res.status(422).json({ error: "no recipe found on that page" });
  }
});

// Soft-remove: sets keep:false on the recipe's own corpus file (never deletes it, never
// touches the seed) so the cull is reversible — just edit the file back to keep:true.
app.post("/api/recipes/:id/remove", (req, res) => {
  const id = req.params.id;
  if (!id || /[\\/]/.test(id) || id.includes("..")) return res.status(400).json({ error: "invalid id" });
  const file = path.join(RECIPES_DIR, `${id}.json`);
  if (!existsSync(file)) return res.status(404).json({ error: "recipe not found" });
  try {
    const r = JSON.parse(readFileSync(file, "utf8"));
    r.keep = false;
    writeFileSync(file, JSON.stringify(r, null, 2));
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: "failed to remove recipe" });
  }
});

// Edit a recipe's ingredient list (swap one out, change a quantity, add a new
// line). Writes to the recipe's OWN corpus file, never the seed.
//
// Seed recipes have no corpus file yet, so the first edit is copy-on-write: the
// whole currently-served set is materialized into data/recipes/ (the loader flips
// to corpus-only the moment any file exists, so writing just one would hide the
// rest of the seed). After that, every recipe is a normal editable corpus file.
app.put("/api/recipes/:id/ingredients", (req, res) => {
  const id = req.params.id;
  if (!id || /[\\/]/.test(id) || id.includes("..")) return res.status(400).json({ error: "invalid id" });
  const ingredients = sanitizeIngredients(req.body?.ingredients);
  if (!ingredients) return res.status(400).json({ error: "invalid ingredients" });

  const safeId = (rid) => rid && !/[\\/]/.test(rid) && !rid.includes("..");
  const file = path.join(RECIPES_DIR, `${id}.json`);
  try {
    if (existsSync(file)) {
      const r = JSON.parse(readFileSync(file, "utf8"));
      r.ingredients = ingredients;
      writeFileSync(file, JSON.stringify(r, null, 2));
      return res.json({ ok: true, ingredients });
    }
    // No corpus file — the recipe lives only in the seed. Materialize the served
    // set (excludes soft-removed recipes already) so nothing disappears, applying
    // the edit to the target on the way out.
    const { recipes } = loadIchikawaRecipes();
    if (!recipes.some((r) => r.id === id)) return res.status(404).json({ error: "recipe not found" });
    mkdirSync(RECIPES_DIR, { recursive: true });
    for (const r of recipes) {
      if (!r || !safeId(r.id)) continue;
      const f = path.join(RECIPES_DIR, `${r.id}.json`);
      if (existsSync(f)) continue; // don't clobber a real corpus file
      writeFileSync(f, JSON.stringify(r.id === id ? { ...r, ingredients } : r, null, 2));
    }
    return res.json({ ok: true, ingredients });
  } catch {
    return res.status(500).json({ error: "failed to save ingredients" });
  }
});

// Full recipe edit: a partial patch of the editable fields (title, subtitle,
// cuisine, servings, totalTime, prepTime, activeTime, tags, parallelTip, steps,
// ingredients). Only the fields actually present in the body are overwritten —
// never wipes what the client didn't send. Same copy-on-write as /ingredients:
// a seed-only recipe first materializes the whole served set into RECIPES_DIR so
// the rest of the seed doesn't vanish when the loader flips to corpus-only.
app.put("/api/recipes/:id", (req, res) => {
  const id = req.params.id;
  if (!id || /[\\/]/.test(id) || id.includes("..")) return res.status(400).json({ error: "invalid id" });
  const patch = buildRecipePatch(req.body);
  if (!Object.keys(patch).length) return res.status(400).json({ error: "no editable fields" });

  const safeId = (rid) => rid && !/[\\/]/.test(rid) && !rid.includes("..");
  const file = path.join(RECIPES_DIR, `${id}.json`);
  try {
    if (existsSync(file)) {
      const r = JSON.parse(readFileSync(file, "utf8"));
      const merged = { ...r, ...patch };
      writeFileSync(file, JSON.stringify(merged, null, 2));
      return res.json({ ok: true, recipe: merged });
    }
    // No corpus file — the recipe lives only in the seed. Materialize the served
    // set (excludes soft-removed recipes already) so nothing disappears, applying
    // the patch to the target on the way out.
    const { recipes } = loadIchikawaRecipes();
    const target = recipes.find((r) => r.id === id);
    if (!target) return res.status(404).json({ error: "recipe not found" });
    const mergedTarget = { ...target, ...patch };
    mkdirSync(RECIPES_DIR, { recursive: true });
    for (const r of recipes) {
      if (!r || !safeId(r.id)) continue;
      const f = path.join(RECIPES_DIR, `${r.id}.json`);
      if (existsSync(f)) continue; // don't clobber a real corpus file
      writeFileSync(f, JSON.stringify(r.id === id ? mergedTarget : r, null, 2));
    }
    return res.json({ ok: true, recipe: mergedTarget });
  } catch {
    return res.status(500).json({ error: "failed to save recipe" });
  }
});

// ─── Pantry — what is already in the kitchen ─────────────────────────────────
// One small file, data/pantry.json ({ items, updated }), because the pantry is
// DURABLE data, not UI state: it has to survive a cache clear, and the phone in
// the aisle must see what the laptop put away on Sunday. The whole list is
// small (a few dozen lines), single-user and rewritten as a unit, so a plain
// GET/PUT of the full array is both simplest and race-free enough.
//
// Missing/corrupt file degrades to an empty pantry — never a 500, same contract
// as the recipe loader above.
const PANTRY_FILE = path.join(DATA_DIR, "pantry.json");
const MAX_PANTRY = 400;
// Manual shopping-list extras — things no recipe covers (toothpaste, coffee,
// washing-up liquid). Durable for the same reason as the pantry: what you add
// at the laptop has to show up on the phone in the aisle.
const SHOPPING_FILE = path.join(DATA_DIR, "shopping.json");

// qty is a finite number ≥ 0, or null meaning "have some, amount unknown"
// (the spice-rack case — see src/lib/pantry.js for the rule).
function sanitizePantry(input) {
  if (!Array.isArray(input)) return null;
  const out = [];
  const seen = new Set();
  for (const it of input.slice(0, MAX_PANTRY)) {
    if (!it || typeof it !== "object") continue;
    const name = String(it.name ?? "").trim().slice(0, MAX_FIELD);
    if (!name) continue;
    const unit = String(it.unit ?? "").trim().slice(0, MAX_FIELD);
    const dedupe = `${name.toLowerCase()}__${unit.toLowerCase()}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    let qty = it.qty;
    if (qty === "" || qty == null) qty = null; // "have some, amount unknown"
    else {
      // A number that isn't a real positive amount is dropped rather than
      // promoted to null — null means "always in stock", and garbage input must
      // never quietly take something off the shopping list forever.
      qty = Number(qty);
      if (!Number.isFinite(qty) || qty <= 0) continue;
    }
    const added = /^\d{4}-\d{2}-\d{2}$/.test(String(it.added ?? "")) ? String(it.added) : null;
    out.push({ name, unit, qty, added });
  }
  return out;
}

function readPantry() {
  try {
    const raw = JSON.parse(readFileSync(PANTRY_FILE, "utf8"));
    return sanitizePantry(Array.isArray(raw) ? raw : raw?.items) || [];
  } catch {
    return [];
  }
}

app.get("/api/pantry", (_req, res) => {
  const items = readPantry();
  res.json({ items, count: items.length });
});

app.put("/api/pantry", (req, res) => {
  const items = sanitizePantry(req.body?.items);
  if (!items) return res.status(400).json({ error: "invalid pantry" });
  try {
    writeJsonAtomic(PANTRY_FILE, { items, updated: new Date().toISOString() });
    return res.json({ ok: true, items });
  } catch {
    return res.status(500).json({ error: "failed to save pantry" });
  }
});

// ─── Shopping-list extras — things the recipes don't cover ───────────────────
// Same shape and contract as the pantry, but the qty rule differs: an amount-less
// line is the NORMAL case here ("just grab some"), never a prompt to drop the row.
// So a blank/bad amount degrades to null instead of discarding the line.
function sanitizeShopping(input) {
  if (!Array.isArray(input)) return null;
  const out = [];
  const seen = new Set();
  for (const it of input.slice(0, MAX_PANTRY)) {
    if (!it || typeof it !== "object") continue;
    const name = String(it.name ?? "").trim().slice(0, MAX_FIELD);
    if (!name) continue;
    const unit = String(it.unit ?? "").trim().slice(0, MAX_FIELD);
    const dedupe = `${name.toLowerCase()}__${unit.toLowerCase()}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    let qty = it.qty;
    if (qty === "" || qty == null) qty = null;
    else { qty = Number(qty); if (!Number.isFinite(qty) || qty <= 0) qty = null; }
    out.push({ name, unit, qty });
  }
  return out;
}

function readShopping() {
  try {
    const raw = JSON.parse(readFileSync(SHOPPING_FILE, "utf8"));
    return sanitizeShopping(Array.isArray(raw) ? raw : raw?.items) || [];
  } catch {
    return [];
  }
}

app.get("/api/shopping", (_req, res) => {
  const items = readShopping();
  res.json({ items, count: items.length });
});

app.put("/api/shopping", (req, res) => {
  const items = sanitizeShopping(req.body?.items);
  if (!items) return res.status(400).json({ error: "invalid shopping list" });
  try {
    writeJsonAtomic(SHOPPING_FILE, { items, updated: new Date().toISOString() });
    return res.json({ ok: true, items });
  } catch {
    return res.status(500).json({ error: "failed to save shopping list" });
  }
});

// ─── Quick list — the one-off, not-from-the-plan shopping list ───────────────
// One active list at a time: data/quicklist.json = { items, checked }. `items`
// reuse the shopping-extras shape/sanitizer (an amount-less line is "just grab
// some"), `checked` is a bounded list of line keys the client computes (src/lib/
// shopping.js lineKey) so ticks survive across devices the same way they do for
// the week list. Nothing here talks to the pantry or the plan — a quick list is
// a standalone trip.
const QUICKLIST_FILE = path.join(DATA_DIR, "quicklist.json");
const MAX_QUICK = 400;

function sanitizeQuicklist(input) {
  const d = input && typeof input === "object" && !Array.isArray(input) ? input : null;
  if (!d) return null;
  const items = sanitizeShopping(d.items);
  if (!items) return null;
  const checked = [];
  if (Array.isArray(d.checked)) {
    for (const k of d.checked) {
      if (typeof k === "string" && k.trim() && k.length <= 120 && !checked.includes(k)) checked.push(k.trim());
      if (checked.length >= MAX_QUICK) break;
    }
  }
  return { items, checked };
}

function readQuicklist() {
  try {
    const raw = JSON.parse(readFileSync(QUICKLIST_FILE, "utf8"));
    return sanitizeQuicklist(raw) || { items: [], checked: [] };
  } catch {
    return { items: [], checked: [] };
  }
}

app.get("/api/quicklist", (_req, res) => {
  const { items, checked } = readQuicklist();
  res.json({ items, checked, count: items.length });
});

app.put("/api/quicklist", (req, res) => {
  const doc = sanitizeQuicklist(req.body);
  if (!doc) return res.status(400).json({ error: "invalid quick list" });
  try {
    writeJsonAtomic(QUICKLIST_FILE, { ...doc, updated: new Date().toISOString() });
    return res.json({ ok: true, ...doc });
  } catch {
    return res.status(500).json({ error: "failed to save the quick list" });
  }
});

// Scan a list screenshot → reviewable text. One OCR route, two backends: Claude
// (vision, structured) when a key is configured, else the free local tesseract.js
// (engine/ocr-shopping-list.mjs) so scanning works with no API account at all.
// Returns { text } (one item per line); the client shows it for review and PUTs
// what the user keeps. ICHIKAWA_OCR=off disables the free backend (the test suite
// sets it, so no test ever reaches the network for traineddata).
const SCAN_ERRORS = {
  __no_key__: [503, "no OCR is configured on this server — set ANTHROPIC_API_KEY in .env"],
  __unreadable__: [415, "I cannot read HEIC photos — please retake or save the image as JPG/PNG"],
  __not_list__: [422, "I could not find a shopping list on that image"],
  __refused__: [422, "I could not read that image"],
  __truncated__: [422, "that list is too long to read in one go"],
  __empty__: [422, "I could not find a shopping list on that image"],
  __ocr_down__: [503, "the OCR engine could not start — please try again"],
  __timeout__: [504, "reading the image took too long — please try again"],
};
const FREE_OCR_OFF = process.env.ICHIKAWA_OCR === "off";

// Structured Claude items → one text line each, so both backends feed the same
// review step (the client re-parses the lines with the same parser as bulk add).
function itemsToText(items) {
  return (items || [])
    .map((it) => [it.qty != null ? String(it.qty) : "", it.unit || "", it.name].filter(Boolean).join(" ").trim())
    .filter(Boolean)
    .join("\n");
}

app.post(SCAN_PATH, heavyLimiter, express.json({ limit: "25mb" }), async (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === "string" ? req.body.dataUrl : "";
  const m = /^data:([a-z0-9.+/-]+);base64,(.*)$/is.exec(dataUrl.trim());
  if (!m) return res.status(400).json({ error: "no valid photo received" });
  const mime = m[1].toLowerCase();
  const ext = PHOTO_MIME_EXT[mime];
  if (!ext) return res.status(400).json({ error: "I cannot read that file type — use a photo (JPG, PNG or WEBP)" });

  let buf;
  try {
    buf = Buffer.from(m[2], "base64");
  } catch {
    return res.status(400).json({ error: "no valid photo received" });
  }
  if (!buf.length) return res.status(400).json({ error: "no valid photo received" });
  if (buf.length > MAX_PHOTO_BYTES) {
    return res.status(413).json({ error: "that photo is too large (max 15 MB) — please shrink it" });
  }
  // The bytes must BE the image the label claims (REL-03) — a renamed file is refused.
  if (!sameImageType(sniffImage(buf), mime)) {
    return res.status(400).json({ error: "that file is not a photo (JPG, PNG or WEBP)" });
  }

  try {
    let text;
    if (hasCredentials()) {
      const items = await Promise.race([
        scanShoppingList({ base64: buf.toString("base64"), mime }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("__timeout__")), 60000)),
      ]);
      text = itemsToText(items);
    } else if (FREE_OCR_OFF) {
      return res.status(503).json({ error: SCAN_ERRORS.__no_key__[1] });
    } else {
      text = await ocrShoppingList(buf, mime);
    }
    if (!text.trim()) throw new Error("__empty__");
    return res.json({ ok: true, text });
  } catch (err) {
    const known = SCAN_ERRORS[err?.message];
    if (known) return res.status(known[0]).json({ error: known[1] });
    console.error("[ichikawa] scan→list failed:", err?.message || err);
    return res.status(502).json({ error: "reading the image did not work — please try again" });
  }
});

// ─── Regulars — the standing list (milk, coffee, toothpaste) ─────────────────
// Edited by hand, never emptied by a shop; the shopping screen copies ticked
// lines onto the extras above. Same whole-array GET/PUT contract, one shared
// gate (src/lib/regulars.js) for server and client.
const REGULARS_FILE = path.join(DATA_DIR, "regulars.json");

function readRegulars() {
  try {
    const raw = JSON.parse(readFileSync(REGULARS_FILE, "utf8"));
    return sanitizeRegulars(Array.isArray(raw) ? raw : raw?.items) || [];
  } catch {
    return [];
  }
}

app.get("/api/regulars", (_req, res) => {
  const items = readRegulars();
  res.json({ items, count: items.length });
});

app.put("/api/regulars", (req, res) => {
  const items = sanitizeRegulars(req.body?.items);
  if (!items) return res.status(400).json({ error: "invalid regulars" });
  try {
    writeJsonAtomic(REGULARS_FILE, { items, updated: new Date().toISOString() });
    return res.json({ ok: true, items });
  } catch {
    return res.status(500).json({ error: "failed to save regulars" });
  }
});

// ─── Week plan — the same week on every device ───────────────────────────────
// data/plan.json: both plannable weeks as 7 day slots ({id, servings,
// leftover?} | null), the household servings default, the shop ticks and the
// "need it anyway" keys per week, and the cooked flags. One small document,
// whole-doc GET/PUT like the pantry; src/lib/plan.js sanitizePlanDoc() is the
// one gate the server and the client both run it through. `updated` lets a
// client see that another device wrote after it.
const PLAN_FILE = path.join(DATA_DIR, "plan.json");

function readPlan() {
  try {
    const raw = JSON.parse(readFileSync(PLAN_FILE, "utf8"));
    return { ...sanitizePlanDoc(raw, todayLocal()), updated: typeof raw?.updated === "string" ? raw.updated : null };
  } catch {
    return { ...sanitizePlanDoc({}, todayLocal()), updated: null };
  }
}

app.get("/api/plan", (_req, res) => res.json(readPlan()));

app.put("/api/plan", (req, res) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ error: "invalid plan" });
  }
  const doc = { ...sanitizePlanDoc(req.body, todayLocal()), updated: new Date().toISOString() };
  try {
    writeJsonAtomic(PLAN_FILE, doc);
    return res.json({ ok: true, ...doc });
  } catch {
    return res.status(500).json({ error: "failed to save the plan" });
  }
});

// ─── Cooked history — what was actually made, and when ───────────────────────
// Append-only log written by "Cooked it" (and removed by its undo). Feeds the
// "last cooked" line on a recipe, the recently-cooked strip, and Surprise me,
// which skips what was eaten in the last two weeks.
const HISTORY_FILE = path.join(DATA_DIR, "history.json");
const MAX_HISTORY = 3000;

function readHistory() {
  try {
    const raw = JSON.parse(readFileSync(HISTORY_FILE, "utf8"));
    const items = Array.isArray(raw) ? raw : raw?.items;
    return Array.isArray(items) ? items.filter((it) => it && typeof it.id === "string" && typeof it.recipeId === "string") : [];
  } catch {
    return [];
  }
}

app.get("/api/history", (_req, res) => {
  const items = readHistory().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  res.json({ items, count: items.length });
});

app.post("/api/history", (req, res) => {
  const b = req.body || {};
  const recipeId = typeof b.recipeId === "string" ? b.recipeId.trim() : "";
  if (!isSafeId(recipeId)) {
    return res.status(400).json({ error: "invalid recipe" });
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date ?? "")) ? String(b.date) : todayLocal();
  const servings = Number.isFinite(Number(b.servings)) && Number(b.servings) > 0 ? Math.min(99, Math.round(Number(b.servings))) : null;
  const item = { id: newPhotoId(), recipeId, title: sanitizeStr(b.title) || recipeId, date, servings };
  try {
    const items = [item, ...readHistory()].slice(0, MAX_HISTORY);
    writeJsonAtomic(HISTORY_FILE, { items, updated: new Date().toISOString() });
    return res.json({ ok: true, item });
  } catch {
    return res.status(500).json({ error: "failed to save the history" });
  }
});

app.delete("/api/history/:id", (req, res) => {
  const id = req.params.id;
  const items = readHistory();
  const next = items.filter((it) => it.id !== id);
  if (next.length === items.length) return res.status(404).json({ error: "not found" });
  try {
    writeJsonAtomic(HISTORY_FILE, { items: next, updated: new Date().toISOString() });
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: "failed to save the history" });
  }
});

// ─── Photo inbox ─────────────────────────────────────────────────────────────
// Snap a cookbook page / recipe card on the phone; it is STORED, nothing more.
// No AI call happens here (no key, no cost) — a Claude Code session reads the
// pending photos later and writes real recipes into data/recipes/.
//
// The 25 MB body parser is mounted on THIS ROUTE ONLY; the global express.json()
// keeps its small default limit so a normal API route can't be flooded.
app.post(PHOTO_UPLOAD_PATH, uploadLimiter, express.json({ limit: "25mb" }), (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === "string" ? req.body.dataUrl : "";
  const m = /^data:([a-z0-9.+/-]+);base64,(.*)$/is.exec(dataUrl.trim());
  if (!m) return res.status(400).json({ error: "no valid photo received" });
  const mime = m[1].toLowerCase();
  const ext = PHOTO_MIME_EXT[mime];
  if (!ext) return res.status(400).json({ error: "I cannot store that file type — use a photo (JPG, PNG, WEBP or HEIC)" });

  let buf;
  try {
    buf = Buffer.from(m[2], "base64");
  } catch {
    return res.status(400).json({ error: "no valid photo received" });
  }
  if (!buf.length) return res.status(400).json({ error: "no valid photo received" });
  if (buf.length > MAX_PHOTO_BYTES) {
    return res.status(413).json({ error: "that photo is too large (max 15 MB) — please shrink it" });
  }
  // Stored bytes must BE the image type their extension says (REL-03): sniffed from
  // the magic bytes, never trusted from the data-URL label.
  if (!sameImageType(sniffImage(buf), mime)) {
    return res.status(400).json({ error: "that file is not a photo (JPG, PNG, WEBP or HEIC)" });
  }

  try {
    const id = newPhotoId();
    const item = {
      id,
      file: `${id}.${ext}`,
      mime,
      note: sanitizeNote(req.body?.note),
      addedDate: new Date().toISOString(),
      status: "pending",
    };
    mkdirSync(PHOTO_DIR, { recursive: true });
    writeFileSync(path.join(PHOTO_DIR, item.file), buf);
    writeFileSync(path.join(PHOTO_DIR, `${id}.json`), JSON.stringify(item, null, 2));
    return res.json({ ok: true, item });
  } catch (err) {
    console.error("[ichikawa] photo save failed:", err?.message || err);
    return res.status(500).json({ error: "the photo could not be saved" });
  }
});

// A body that blows past the 25mb parser limit never reaches the handler above, so
// it would fall through to Express' raw HTML error page. Catch that one case and
// answer with the same friendly Dutch line the handler's own size check uses.
app.use((err, req, res, next) => {
  if ((req.path === PHOTO_UPLOAD_PATH || req.path === SCAN_PATH) && (err?.type === "entity.too.large" || err?.status === 413)) {
    return res.status(413).json({ error: "that photo is too large (max 15 MB) — please shrink it" });
  }
  return next(err);
});
// Any other bad / oversized JSON body on /api answers JSON { error }, not an HTML page.
app.use(jsonErrors);

// The still-to-process queue — newest first. A missing dir just means an empty inbox.
app.get("/api/recipes/photo-inbox", (_req, res) => {
  try {
    return res.json({ items: readPhotoInbox().filter((it) => it.status === "pending") });
  } catch {
    return res.status(500).json({ error: "failed to read photo inbox" });
  }
});

// The image bytes themselves (thumbnails in the UI). The real filename comes from
// the sidecar, never from the URL, so the id alone can't reach another file.
app.get("/api/recipes/photo/:id/image", (req, res) => {
  const id = req.params.id;
  if (!id || /[\\/]/.test(id) || id.includes("..")) return res.status(400).json({ error: "invalid id" });
  const sidecar = path.join(PHOTO_DIR, `${id}.json`);
  if (!existsSync(sidecar)) return res.status(404).json({ error: "photo not found" });
  try {
    const item = JSON.parse(readFileSync(sidecar, "utf8"));
    const name = String(item?.file || "");
    if (!name || /[\\/]/.test(name) || name.includes("..")) return res.status(404).json({ error: "photo not found" });
    const file = path.join(PHOTO_DIR, name);
    if (!existsSync(file)) return res.status(404).json({ error: "photo not found" });
    res.type(item.mime || "application/octet-stream");
    return res.sendFile(file);
  } catch {
    return res.status(500).json({ error: "failed to read photo" });
  }
});

// Drop a photo from the inbox — image + sidecar both go. A real delete (not a soft
// keep:false like recipes): an unwanted snapshot has nothing worth keeping.
app.delete("/api/recipes/photo/:id", (req, res) => {
  const id = req.params.id;
  if (!id || /[\\/]/.test(id) || id.includes("..")) return res.status(400).json({ error: "invalid id" });
  const sidecar = path.join(PHOTO_DIR, `${id}.json`);
  if (!existsSync(sidecar)) return res.status(404).json({ error: "photo not found" });
  try {
    let name = "";
    try { name = String(JSON.parse(readFileSync(sidecar, "utf8"))?.file || ""); } catch {}
    if (name && !/[\\/]/.test(name) && !name.includes("..")) {
      const file = path.join(PHOTO_DIR, name);
      if (existsSync(file)) unlinkSync(file);
    }
    unlinkSync(sidecar);
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: "failed to delete photo" });
  }
});

// Photos → one recipe. THE one route in this server that spends money: it reads
// the chosen pages with Claude (vision) and writes data/recipes/<id>.json, so a
// cookbook page becomes a real, editable, shoppable recipe like any scraped one.
//
// Several ids = several pages of the SAME dish (ingredients page + method page),
// not several recipes. Bounded, because each page is a billed image.
const MAX_PHOTOS_PER_RECIPE = 4;
const CONVERT_TIMEOUT_MS = 90000; // under the tunnel/browser patience limit

// Human sentences for the extractor's sentinels. Anything unlisted is a genuine
// surprise and gets the generic line plus a server-side log.
const CONVERT_ERRORS = {
  __no_key__: [503, "no Claude key is configured on this server — set ANTHROPIC_API_KEY in .env"],
  __unreadable__: [415, "I cannot read HEIC photos — please retake or save the page as JPG"],
  __not_recipe__: [422, "I could not find a recipe on that photo"],
  __refused__: [422, "I could not read that photo"],
  __truncated__: [422, "that page is too long to read in one go — try one page at a time"],
  __empty__: [422, "I could not find a recipe on that photo"],
  __timeout__: [504, "reading the photo took too long — please try again"],
};

// The corpus loader flips to corpus-only the moment ANY file exists in
// RECIPES_DIR, so writing the first file while the app is still on the seed
// would hide the entire seed. Same copy-on-write the edit routes do: materialize
// the served set first, then the new recipe is simply one more file.
function materializeSeedIfEmpty() {
  const { recipes, source } = loadIchikawaRecipes();
  if (source !== "seed") return;
  mkdirSync(RECIPES_DIR, { recursive: true });
  for (const r of recipes) {
    if (!r || !r.id || /[\\/]/.test(r.id) || r.id.includes("..")) continue;
    const f = path.join(RECIPES_DIR, `${r.id}.json`);
    if (!existsSync(f)) writeFileSync(f, JSON.stringify(r, null, 2));
  }
}

// Never overwrite an existing recipe: two photos of two different "Pasta" pages
// both slugify to `pasta`, so the second one becomes `pasta-2`.
function freeRecipeId(base) {
  const safe = base && !/[\\/]/.test(base) && !base.includes("..") ? base : "recipe";
  if (!existsSync(path.join(RECIPES_DIR, `${safe}.json`))) return safe;
  for (let n = 2; n < 100; n++) {
    if (!existsSync(path.join(RECIPES_DIR, `${safe}-${n}.json`))) return `${safe}-${n}`;
  }
  return `${safe}-${Date.now()}`;
}

// Write a finished photo→recipe into the corpus and clear its pages from the
// queue. Shared by a fresh read and by the redeemed "save it anyway".
function savePhotoRecipe(res, recipe, ids) {
  try {
    materializeSeedIfEmpty();
    mkdirSync(RECIPES_DIR, { recursive: true });
    recipe.id = freeRecipeId(recipe.id);
    writeFileSync(path.join(RECIPES_DIR, `${recipe.id}.json`), JSON.stringify(recipe, null, 2));
  } catch (err) {
    console.error("[ichikawa] photo→recipe save failed:", err?.message || err);
    return res.status(500).json({ error: "the recipe could not be saved" });
  }

  // The pages leave the queue but keep their bytes, so the recipe's photo (and a
  // re-read after a bad transcription) still works. A failure here is cosmetic —
  // the recipe is already saved, so don't fail the request over it.
  for (const raw of ids) {
    const sidecar = path.join(PHOTO_DIR, `${String(raw)}.json`);
    try {
      const item = JSON.parse(readFileSync(sidecar, "utf8"));
      writeFileSync(sidecar, JSON.stringify({ ...item, status: "done", recipeId: recipe.id,
        processedDate: new Date().toISOString() }, null, 2));
    } catch {}
  }

  return res.json({ ok: true, recipe });
}

// A photo read that turns out to be a duplicate has ALREADY been paid for (the
// pages went to Claude). Throwing it away would mean billing a second read just
// to say "yes, both". So park it here and hand back a token: "Save it anyway"
// redeems the token and writes the recipe as-is. In memory on purpose — a
// restart losing it costs nothing but a re-read.
const PENDING_TTL_MS = 15 * 60 * 1000;
const pendingPhotoRecipes = new Map(); // token → { recipe, ids, at }

function holdPendingRecipe(recipe, ids) {
  const now = Date.now();
  for (const [t, held] of pendingPhotoRecipes) if (now - held.at > PENDING_TTL_MS) pendingPhotoRecipes.delete(t);
  const token = randomUUID();
  pendingPhotoRecipes.set(token, { recipe, ids, at: now });
  return token;
}

function takePendingRecipe(token) {
  const held = pendingPhotoRecipes.get(token);
  if (!held) return null;
  pendingPhotoRecipes.delete(token);
  return Date.now() - held.at > PENDING_TTL_MS ? null : held;
}

app.post("/api/recipes/photo/recipe", heavyLimiter, async (req, res) => {
  // "Save it anyway" after a duplicate — redeem the read we already paid for.
  const pending = typeof req.body?.pending === "string" ? req.body.pending : "";
  if (pending) {
    const held = takePendingRecipe(pending);
    if (!held) return res.status(410).json({ error: "that reading expired — please read the pages again" });
    return savePhotoRecipe(res, held.recipe, held.ids);
  }

  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  if (!ids.length) return res.status(400).json({ error: "please choose at least one photo" });
  if (ids.length > MAX_PHOTOS_PER_RECIPE) {
    return res.status(400).json({ error: `at most ${MAX_PHOTOS_PER_RECIPE} photos make one recipe` });
  }
  if (!hasCredentials()) return res.status(503).json({ error: CONVERT_ERRORS.__no_key__[1] });

  // Load every page first — a missing/bad id must fail before anything is billed.
  const images = [];
  const notes = [];
  for (const raw of ids) {
    const id = String(raw ?? "");
    if (!isSafeId(id)) return res.status(400).json({ error: "invalid id" });
    const sidecar = path.join(PHOTO_DIR, `${id}.json`);
    if (!existsSync(sidecar)) return res.status(404).json({ error: "photo not found" });
    try {
      const item = JSON.parse(readFileSync(sidecar, "utf8"));
      const name = String(item?.file || "");
      if (!name || /[\\/]/.test(name) || name.includes("..")) return res.status(404).json({ error: "photo not found" });
      const file = path.join(PHOTO_DIR, name);
      if (!existsSync(file)) return res.status(404).json({ error: "photo not found" });
      images.push({ base64: readFileSync(file).toString("base64"), mime: String(item.mime || "") });
      if (item.note) notes.push(String(item.note));
    } catch {
      return res.status(500).json({ error: "failed to read photo" });
    }
  }

  let recipe;
  try {
    recipe = await Promise.race([
      photosToRecipe(images, { note: notes.join(" · "), photoIds: ids.map(String) }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("__timeout__")), CONVERT_TIMEOUT_MS)),
    ]);
  } catch (err) {
    const known = CONVERT_ERRORS[err?.message];
    if (known) return res.status(known[0]).json({ error: known[1] });
    console.error("[ichikawa] photo→recipe failed:", err?.message || err);
    return res.status(502).json({ error: "reading the photo did not work — please try again" });
  }

  // Nothing is written yet, so a duplicate simply doesn't land — the pages stay
  // in the queue, and the finished read waits under a token in case the answer
  // is "both of them are mine".
  if (req.body?.force !== true) {
    const { recipes: existing } = loadIchikawaRecipes();
    const dup = findDuplicate(existing, { title: recipe.title, sourceUrl: recipe.sourceUrl });
    if (dup) return duplicateResponse(res, dup, { pending: holdPendingRecipe(recipe, ids.map(String)) });
  }

  return savePhotoRecipe(res, recipe, ids);
});

// Serve the built UI. Static assets first, then SPA fallback to index.html for any
// non-/api route so client-side routing / deep links resolve.
app.use(express.static(DIST_DIR));
app.get(/^\/(?!api\/).*/, (_req, res) => {
  const indexFile = path.join(DIST_DIR, "index.html");
  if (existsSync(indexFile)) return res.sendFile(indexFile);
  res.status(404).send("UI not built yet — run `npm run build`.");
});

const PORT = process.env.ICHIKAWA_PORT ?? 5273; // 0 = any free port (the test suite)
const server = app.listen(Number(PORT), () => {
  console.log(`Ichikawa 市川 — Market Scout listening on http://localhost:${server.address().port}`);
});
