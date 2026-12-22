// REL-02 — server/store.mjs: the one place user data is read and written.
// The owner's store must be the data folder itself (the layout every install has).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "../server/store.mjs";
import { boot } from "./_boot.mjs";

const fresh = () => mkdtempSync(path.join(tmpdir(), "ichikawa-store-"));

test("documents: round-trip at <dataDir>/<name>.json, atomic, missing/corrupt read as null", () => {
  const dir = fresh();
  try {
    const st = openStore(dir).forUser("owner");
    assert.equal(st.readDoc("pantry"), null);
    st.writeDoc("pantry", { items: [{ name: "ui" }] });
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, "pantry.json"), "utf8")), { items: [{ name: "ui" }] });
    assert.deepEqual(st.readDoc("pantry"), { items: [{ name: "ui" }] });
    assert.deepEqual(readdirSync(dir).filter((n) => n.endsWith(".tmp")), [], "no temp file left behind");
    writeFileSync(path.join(dir, "plan.json"), "{half a docu");
    assert.equal(st.readDoc("plan"), null);
    assert.throws(() => st.readDoc("../secrets"), /unknown document/);
    assert.throws(() => st.writeDoc("config", {}), /unknown document/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("recipes: write/read/has, bundles and junk in the corpus, unsafe ids", () => {
  const dir = fresh();
  try {
    const st = openStore(dir).forUser();
    assert.deepEqual(st.readCorpusFiles(), [], "no recipes folder yet");
    st.writeRecipe("soep", { id: "soep", title: "Soep" });
    assert.ok(existsSync(path.join(dir, "recipes", "soep.json")));
    assert.equal(st.hasRecipe("soep"), true);
    assert.equal(st.readRecipe("soep").title, "Soep");
    writeFileSync(path.join(dir, "recipes", "bundle.json"), JSON.stringify({ recipes: [{ id: "a" }] }));
    writeFileSync(path.join(dir, "recipes", "broken.json"), "{");
    writeFileSync(path.join(dir, "recipes", "notes.txt"), "x");
    assert.equal(st.readCorpusFiles().length, 2, "broken json and non-json skipped");
    assert.equal(st.hasRecipe("../x"), false);
    assert.equal(st.readRecipe("a/b"), null);
    assert.throws(() => st.writeRecipe("..\\evil", {}), /unsafe/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("snapshot + restore puts the corpus back exactly", () => {
  const dir = fresh();
  try {
    const st = openStore(dir).forUser();
    st.writeRecipe("keep", { id: "keep", v: 1 });
    const snap = st.snapshotRecipes();
    st.writeRecipe("keep", { id: "keep", v: 2 });
    st.writeRecipe("new", { id: "new" });
    st.restoreRecipes(snap);
    assert.equal(st.readRecipe("keep").v, 1);
    assert.equal(st.hasRecipe("new"), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("photos: store, list, path, update, delete; unsafe names refused", () => {
  const dir = fresh();
  try {
    const st = openStore(dir).forUser();
    const item = { id: "1-ab", file: "1-ab.png", mime: "image/png", status: "pending" };
    st.writePhoto(item, Buffer.from([1, 2, 3]));
    assert.ok(existsSync(path.join(dir, "photo-inbox", "1-ab.png")));
    assert.deepEqual(st.listPhotos().map((p) => p.id), ["1-ab"]);
    assert.equal(st.photoPath(st.readPhoto("1-ab")), path.join(dir, "photo-inbox", "1-ab.png"));
    assert.equal(st.photoPath({ file: "../../package.json" }), null);
    st.updatePhoto("1-ab", { ...item, status: "done" });
    assert.equal(st.readPhoto("1-ab").status, "done");
    assert.throws(() => st.writePhoto({ id: "x", file: "../x.png" }, Buffer.alloc(1)), /unsafe/);
    assert.equal(st.deletePhoto("1-ab"), true);
    assert.equal(st.deletePhoto("1-ab"), false);
    assert.deepEqual(readdirSync(path.join(dir, "photo-inbox")), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("only the owner has data until accounts exist; same store object per user", () => {
  const dir = fresh();
  try {
    const s = openStore(dir);
    assert.equal(s.forUser("owner"), s.forUser());
    assert.equal(s.forUser().dir, path.resolve(dir));
    assert.throws(() => s.forUser("mallory"), /only the owner/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("through the API, the owner's data lands in the data folder root, unchanged layout", async () => {
  const srv = await boot();
  try {
    await srv.call("PUT", "/api/regulars", { items: [{ name: "Melk" }] });
    await srv.call("POST", "/api/history", { recipeId: "soep", title: "Soep" });
    assert.ok(existsSync(path.join(srv.dir, "regulars.json")));
    assert.ok(existsSync(path.join(srv.dir, "history.json")));
    assert.ok(!existsSync(path.join(srv.dir, "users")), "no per-user folder in passphrase mode");
    mkdirSync(path.join(srv.dir, "recipes"), { recursive: true });
    writeFileSync(path.join(srv.dir, "recipes", "eigen.json"), JSON.stringify({ id: "eigen", title: "Eigen recept" }));
    const r = await srv.call("GET", "/api/recipes");
    assert.equal(r.data.source, "corpus");
    assert.deepEqual(r.data.recipes.map((x) => x.id), ["eigen"]);
  } finally { srv.stop(); }
});
