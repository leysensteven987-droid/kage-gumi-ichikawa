// server/store.mjs — the ONE place the server reads or writes user data (REL-02).
//
// Every route asks for a user's store (`store.forUser(userId)`) and goes through it;
// nothing else in server/ touches data/ on disk. Today every caller is the owner and
// the owner's store IS the data folder, byte-for-byte the layout it always had:
//
//   <dataDir>/recipes/<id>.json        one recipe per file (or a {recipes:[...]} bundle)
//   <dataDir>/photo-inbox/<id>.<ext>   a photographed page + <id>.json sidecar
//   <dataDir>/<doc>.json               pantry, shopping, quicklist, regulars, plan, history
//
// Per-user data (REL-08, behind AUTH_MODE=accounts) becomes a change to dirFor() alone:
// another user resolves to <dataDir>/users/<id>/ with the same layout inside.
//
// Contracts kept from the routes this was lifted out of: a missing or corrupt file
// reads as "nothing" (null / empty list), never a throw; JSON documents are written
// atomically (temp file + rename); a recipe or photo id is used as a file name only
// after the caller's id check (server/guard.mjs isSafeId) — this module re-checks.

import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, renameSync } from "node:fs";
import path from "node:path";

const DOCS = new Set(["pantry", "shopping", "quicklist", "regulars", "plan", "history"]);
const OWNER = "owner";
const plainName = (n) => typeof n === "string" && n !== "" && !/[\\/]/.test(n) && !n.includes("..");

// Write-then-rename: a crash or a full disk mid-write leaves the old file, never
// half a JSON document (the plan is rewritten on every tap).
function writeJsonAtomic(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, file);
}

function readJson(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; }
}

function jsonFiles(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".json"))
      .map((e) => e.name);
  } catch {
    return []; // no folder yet = nothing stored yet
  }
}

function userStore(dir, userId) {
  const recipesDir = path.join(dir, "recipes");
  const photoDir = path.join(dir, "photo-inbox");
  const recipeFile = (id) => {
    if (!plainName(id)) throw new Error("unsafe recipe id");
    return path.join(recipesDir, `${id}.json`);
  };
  const sidecarFile = (id) => {
    if (!plainName(id)) throw new Error("unsafe photo id");
    return path.join(photoDir, `${id}.json`);
  };

  return {
    userId,
    dir,
    recipesDir, // handed to the link importer (engine/enrich-recipes.mjs), which writes the recipe itself

    // ─── small JSON documents ──────────────────────────────────────────────
    readDoc(name) {
      if (!DOCS.has(name)) throw new Error(`unknown document ${name}`);
      return readJson(path.join(dir, `${name}.json`));
    },
    writeDoc(name, value) {
      if (!DOCS.has(name)) throw new Error(`unknown document ${name}`);
      writeJsonAtomic(path.join(dir, `${name}.json`), value);
    },

    // ─── recipe corpus ─────────────────────────────────────────────────────
    /** Every parsed corpus file (a recipe object or a {recipes:[...]} bundle); unreadable files are skipped. */
    readCorpusFiles() {
      const out = [];
      for (const name of jsonFiles(recipesDir)) {
        const v = readJson(path.join(recipesDir, name));
        if (v) out.push(v);
      }
      return out;
    },
    hasRecipe(id) { return plainName(id) && existsSync(recipeFile(id)); },
    readRecipe(id) { return plainName(id) ? readJson(recipeFile(id)) : null; },
    /** Throws on a disk error, like the inline writes it replaces (routes answer 500). */
    writeRecipe(id, recipe) {
      mkdirSync(recipesDir, { recursive: true });
      writeFileSync(recipeFile(id), JSON.stringify(recipe, null, 2));
    },
    /** Raw text of every corpus file — a rollback point around the link importer. */
    snapshotRecipes() {
      const files = new Map();
      for (const name of jsonFiles(recipesDir)) {
        try { files.set(name, readFileSync(path.join(recipesDir, name), "utf8")); } catch {}
      }
      return files;
    },
    /** Put the corpus back as snapshotted: new files go, changed files get their old text. */
    restoreRecipes(snap) {
      if (!snap) return;
      for (const name of jsonFiles(recipesDir)) {
        const full = path.join(recipesDir, name);
        const was = snap.get(name);
        if (was === undefined) unlinkSync(full);
        else if (was !== readFileSync(full, "utf8")) writeFileSync(full, was);
      }
    },

    // ─── photo inbox ───────────────────────────────────────────────────────
    /** Every readable sidecar ({ id, file, ... }), unsorted. */
    listPhotos() {
      const items = [];
      for (const name of jsonFiles(photoDir)) {
        const it = readJson(path.join(photoDir, name));
        if (it && it.id && it.file) items.push(it);
      }
      return items;
    },
    hasPhoto(id) { return plainName(id) && existsSync(sidecarFile(id)); },
    readPhoto(id) { return plainName(id) ? readJson(sidecarFile(id)) : null; },
    writePhoto(item, bytes) {
      if (!plainName(item?.file)) throw new Error("unsafe photo file name");
      mkdirSync(photoDir, { recursive: true });
      writeFileSync(path.join(photoDir, item.file), bytes);
      writeFileSync(sidecarFile(item.id), JSON.stringify(item, null, 2));
    },
    updatePhoto(id, item) { writeFileSync(sidecarFile(id), JSON.stringify(item, null, 2)); },
    /** Absolute path of a sidecar's image when it exists and its name is plain, else null. */
    photoPath(item) {
      const name = String(item?.file || "");
      if (!plainName(name)) return null;
      const file = path.join(photoDir, name);
      return existsSync(file) ? file : null;
    },
    /** Image + sidecar both go. False when there was no such photo. */
    deletePhoto(id) {
      if (!this.hasPhoto(id)) return false;
      const file = this.photoPath(this.readPhoto(id));
      if (file) unlinkSync(file);
      unlinkSync(sidecarFile(id));
      return true;
    },
  };
}

/** One store per data folder; forUser() is the only way in. */
export function openStore(dataDir) {
  const root = path.resolve(dataDir);
  const cache = new Map();
  // Today: the owner's data IS the data folder (the layout every install already has).
  // REL-08 adds the per-user folder here, behind AUTH_MODE=accounts, and nowhere else.
  const dirFor = (userId) => {
    if (userId !== OWNER) throw new Error("only the owner has data until accounts exist");
    return root;
  };
  return {
    root,
    forUser(userId = OWNER) {
      if (!cache.has(userId)) cache.set(userId, userStore(dirFor(userId), userId));
      return cache.get(userId);
    },
  };
}
