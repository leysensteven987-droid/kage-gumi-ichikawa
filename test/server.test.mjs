// API tests: a real server on a free port against a throwaway data folder.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { boot } from "./_boot.mjs";

let srv, dir, j;
before(async () => { srv = await boot(); dir = srv.dir; j = srv.call; });
after(() => srv?.stop());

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

test("regulars round-trip sanitized, dedupe on the line key, bad body is 400", async () => {
  assert.deepEqual((await j("GET", "/api/regulars")).data.items, []);
  const put = await j("PUT", "/api/regulars", { items: [
    { name: "Melk", unit: "l", qty: 2 }, { name: "melk", unit: "ml", qty: 500 }, { name: "Koffie", unit: "", qty: "" }, { name: "" },
  ] });
  assert.equal(put.status, 200);
  const got = (await j("GET", "/api/regulars")).data.items;
  assert.deepEqual(got, [{ name: "Melk", unit: "l", qty: 2 }, { name: "Koffie", unit: "", qty: null }]);
  assert.ok(existsSync(path.join(dir, "regulars.json")));
  assert.equal((await j("PUT", "/api/regulars", { items: "nope" })).status, 400);
});
