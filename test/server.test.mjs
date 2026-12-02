// API tests: a real server on a free port against a throwaway data folder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let proc, base, dir;

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "ichikawa-test-"));
  proc = spawn(process.execPath, [path.join(ROOT, "server", "index.js")], {
    env: { ...process.env, ICHIKAWA_DATA_DIR: dir, ICHIKAWA_PORT: "0", LOCK_PASSPHRASE: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  base = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server did not start")), 15000);
    let buf = "";
    proc.stdout.on("data", (d) => {
      buf += d;
      const m = buf.match(/:(\d{2,5})\b/);
      if (m && /listen|running|http/i.test(buf)) { clearTimeout(t); resolve(`http://127.0.0.1:${m[1]}`); }
    });
    proc.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
});
after(() => { proc?.kill(); try { rmSync(dir, { recursive: true, force: true }); } catch {} });

const j = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => null) };
};

test("health answers", async () => {
  const { status, data } = await j("GET", "/api/health");
  assert.equal(status, 200);
  assert.equal(data.service, "ichikawa");
});

test("plan round-trips sanitized and lands in the temp folder only", async () => {
  const empty = await j("GET", "/api/plan");
  assert.deepEqual(empty.data.weeks, {});
  const wk = "2026-11-30";
  const put = await j("PUT", "/api/plan", { servingsDefault: 3, weeks: { [wk]: [{ id: "x", servings: 4 }, null, "y"] } });
  assert.equal(put.status, 200);
  const got = await j("GET", "/api/plan");
  assert.equal(got.data.servingsDefault, 3);
  assert.deepEqual(got.data.weeks[wk].slice(0, 3), [{ id: "x", servings: 4 }, null, { id: "y", servings: 3 }]);
  assert.ok(existsSync(path.join(dir, "plan.json")));
  assert.equal((await j("PUT", "/api/plan", [1, 2])).status, 400);
});

test("history: add, list newest first, delete", async () => {
  const recipes = (await j("GET", "/api/recipes")).data.recipes;
  const id = recipes[0].id;
  const a = await j("POST", "/api/history", { recipeId: id, title: "A", date: "2026-11-01", servings: 2 });
  const b = await j("POST", "/api/history", { recipeId: id, title: "B", date: "2026-12-01", servings: 4 });
  assert.equal(a.status, 200);
  const list = (await j("GET", "/api/history")).data;
  const items = list.items || list;
  assert.equal(items[0].id, b.data.item.id);
  assert.equal((await j("DELETE", `/api/history/${a.data.item.id}`)).status, 200);
  assert.equal((await j("DELETE", `/api/history/${a.data.item.id}`)).status, 404);
  assert.equal((await j("POST", "/api/history", { recipeId: "../etc", date: "2026-12-01" })).status, 400);
});

test("favorite and keep (undo remove) persist on a recipe", async () => {
  const id = (await j("GET", "/api/recipes")).data.recipes[0].id;
  assert.equal((await j("PUT", `/api/recipes/${id}`, { favorite: true })).status, 200);
  let r = (await j("GET", "/api/recipes")).data.recipes.find((x) => x.id === id);
  assert.equal(r.favorite, true);
  assert.equal((await j("POST", `/api/recipes/${id}/remove`)).status, 200);
  assert.ok(!(await j("GET", "/api/recipes")).data.recipes.some((x) => x.id === id));
  assert.equal((await j("PUT", `/api/recipes/${id}`, { keep: true })).status, 200);
  r = (await j("GET", "/api/recipes")).data.recipes.find((x) => x.id === id);
  assert.ok(r, "recipe is back after keep:true");
  // the repo's own data folder was never touched
  const file = path.join(dir, "recipes", `${id}.json`);
  assert.ok(existsSync(file));
  assert.equal(JSON.parse(readFileSync(file, "utf8")).favorite, true);
});
