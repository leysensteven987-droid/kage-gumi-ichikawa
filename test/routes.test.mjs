// The rest of the API: add-by-link refusals, ingredients, pantry, shopping, photos.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { boot } from "./_boot.mjs";

let srv, j;
before(async () => { srv = await boot(); j = srv.call; });
after(() => srv?.stop());

// 1×1 transparent PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

test("recipes list comes from the seed in an empty data folder", async () => {
  const { status, data } = await j("GET", "/api/recipes");
  assert.equal(status, 200);
  assert.equal(data.source, "seed");
  assert.ok(data.recipes.length > 0);
});

test("add-by-link refuses bad input without fetching anything", async () => {
  assert.equal((await j("POST", "/api/recipes/add", {})).status, 400);
  assert.equal((await j("POST", "/api/recipes/add", { url: "not a url" })).status, 400);
  assert.equal((await j("POST", "/api/recipes/add", { url: "file:///etc/passwd" })).status, 400);
});

test("ingredients PUT sanitizes, persists, and rejects bad ids", async () => {
  const id = (await j("GET", "/api/recipes")).data.recipes[0].id;
  const put = await j("PUT", `/api/recipes/${id}/ingredients`, { ingredients: [
    { name: "  Ui ", qty: "2", unit: "stuk" }, { name: "", qty: 1 }, { name: "Zout", qty: "abc", unit: "" }] });
  assert.equal(put.status, 200);
  assert.deepEqual(put.data.ingredients.map((i) => [i.name, i.qty]), [["Ui", 2], ["Zout", null]]);
  const r = (await j("GET", "/api/recipes")).data.recipes.find((x) => x.id === id);
  assert.equal(r.ingredients.length, 2);
  assert.equal((await j("PUT", `/api/recipes/${id}/ingredients`, { ingredients: "nope" })).status, 400);
  assert.equal((await j("PUT", "/api/recipes/..%2Fx/ingredients", { ingredients: [] })).status, 400);
  assert.equal((await j("PUT", "/api/recipes/no-such-recipe/ingredients", { ingredients: [] })).status, 404);
});

test("pantry round-trips; null = have some; junk refused", async () => {
  const items = [{ name: "Bloem", unit: "kg", qty: 1, added: "2026-12-01" }, { name: "Zout", unit: "", qty: null, added: "2026-12-01" }];
  assert.equal((await j("PUT", "/api/pantry", { items })).status, 200);
  const got = (await j("GET", "/api/pantry")).data;
  assert.equal(got.count, 2);
  assert.equal(got.items.find((i) => i.name === "Zout").qty, null);
  assert.equal((await j("PUT", "/api/pantry", { items: "x" })).status, 400);
  assert.ok(existsSync(path.join(srv.dir, "pantry.json")));
});

test("shopping extras round-trip; a bad amount degrades to null, never drops the line", async () => {
  assert.equal((await j("PUT", "/api/shopping", { items: [{ name: "Koffie", unit: "pak", qty: 1 }, { name: "Tandpasta", qty: "veel" }] })).status, 200);
  const got = (await j("GET", "/api/shopping")).data;
  assert.equal(got.count, 2);
  assert.equal(got.items.find((i) => i.name === "Tandpasta").qty, null);
  assert.equal((await j("PUT", "/api/shopping", {})).status, 400);
});

test("quick list round-trips; checked keys are bounded; scan refuses without a key", async () => {
  const put = await j("PUT", "/api/quicklist", {
    items: [{ name: "Kipfilet", unit: "stuk", qty: 2 }, { name: "Wijn", qty: "veel" }],
    checked: ["kipfilet__stuk", "   ", "a".repeat(200)],
  });
  assert.equal(put.status, 200);
  const got = (await j("GET", "/api/quicklist")).data;
  assert.equal(got.count, 2);
  assert.equal(got.items.find((i) => i.name === "Wijn").qty, null);
  assert.equal(got.checked.length, 1); // blank + over-long keys dropped
  assert.ok(existsSync(path.join(srv.dir, "quicklist.json")));
  assert.equal((await j("PUT", "/api/quicklist", {})).status, 400);
  assert.equal((await j("PUT", "/api/quicklist", { items: "x" })).status, 400);
  // scanning: no Claude key AND free OCR off (the boot sets ICHIKAWA_OCR=off so no
  // test reaches the network for traineddata) → 503; a malformed body → 400.
  assert.equal((await j("POST", "/api/quicklist/scan", { dataUrl: PNG })).status, 503);
  assert.equal((await j("POST", "/api/quicklist/scan", { dataUrl: "nope" })).status, 400);
});

test("photo inbox: store, list, read bytes, delete; refusals", async () => {
  const up = await j("POST", "/api/recipes/photo", { dataUrl: PNG, note: "test" });
  assert.equal(up.status, 200);
  const id = up.data.id || up.data.item?.id;
  assert.ok(id, JSON.stringify(up.data));
  const inbox = (await j("GET", "/api/recipes/photo-inbox")).data.items;
  assert.ok(inbox.some((p) => p.id === id));
  const img = await fetch(`${srv.base}/api/recipes/photo/${id}/image`);
  assert.equal(img.status, 200);
  assert.match(img.headers.get("content-type"), /image\/png/);
  // converting needs Claude — with no key it must refuse (and never call out)
  assert.equal((await j("POST", "/api/recipes/photo/recipe", { ids: [id] })).status, 503);
  assert.equal((await j("POST", "/api/recipes/photo/recipe", { ids: [] })).status, 400);
  assert.equal((await j("POST", "/api/recipes/photo/recipe", { ids: ["a", "b", "c", "d", "e"] })).status, 400);
  assert.equal((await j("POST", "/api/recipes/photo/recipe", { pending: "bogus" })).status, 410);
  assert.equal((await j("DELETE", `/api/recipes/photo/${id}`)).status, 200);
  assert.equal((await j("GET", `/api/recipes/photo/${id}/image`)).status, 404);
  assert.equal(readdirSync(path.join(srv.dir, "photo-inbox")).length, 0);
  assert.equal((await j("POST", "/api/recipes/photo", { dataUrl: "data:text/plain;base64,aGk=" })).status, 400);
  assert.equal((await j("POST", "/api/recipes/photo", { dataUrl: "nope" })).status, 400);
});
