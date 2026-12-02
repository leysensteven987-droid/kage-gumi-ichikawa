// The passphrase gate: locked → JSON 401 on the API, health and app icons stay public,
// the right passphrase issues a cookie that opens everything, a wrong one does not.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./_boot.mjs";

let srv, j;
before(async () => { srv = await boot({ LOCK_PASSPHRASE: "open-sesame", LOCK_SESSION_SECRET: "test-secret-0123456789" }); j = srv.call; });
after(() => srv?.stop());

test("locked: API answers 401 JSON, health and icons stay public", async () => {
  const r = await j("GET", "/api/recipes");
  assert.equal(r.status, 401);
  assert.deepEqual(r.data, { error: "locked" });
  assert.equal((await j("PUT", "/api/plan", {})).status, 401);
  assert.equal((await j("GET", "/api/health")).status, 200);
  assert.equal((await fetch(`${srv.base}/manifest.webmanifest`)).status, 200);
});

test("a document navigation gets the lock page, a script fetch never gets HTML", async () => {
  const nav = await fetch(`${srv.base}/`, { headers: { Accept: "text/html", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" } });
  assert.equal(nav.status, 200);
  assert.match(await nav.text(), /Passphrase/);
  const asset = await fetch(`${srv.base}/assets/whatever.js`);
  assert.equal(asset.status, 401);
});

test("wrong passphrase stays locked; right one issues a working cookie", async () => {
  const bad = await j("POST", "/__unlock", { passphrase: "nope" });
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get("set-cookie"), null);
  const ok = await j("POST", "/__unlock", { passphrase: "open-sesame" });
  assert.equal(ok.status, 302);
  const cookie = (ok.headers.get("set-cookie") || "").split(";")[0];
  assert.match(cookie, /^ichikawa_lock=/);
  const r = await j("GET", "/api/recipes", undefined, { Cookie: cookie });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.recipes));
  const forged = await j("GET", "/api/recipes", undefined, { Cookie: cookie.slice(0, -3) + "AAA" });
  assert.equal(forged.status, 401);
});
