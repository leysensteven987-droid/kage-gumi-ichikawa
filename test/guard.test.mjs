// REL-03 — input hardening: id rule, magic-byte sniffing, JSON errors, rate limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSafeId, sniffImage, clientIp, rateLimit } from "../server/guard.mjs";
import { boot } from "./_boot.mjs";

const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const PNG = Buffer.from(PNG_B64, "base64");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 "), Buffer.alloc(8)]);
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(12)]);
const TEXT = Buffer.from("<html><script>alert(1)</script></html>");

test("isSafeId: real ids pass, path tricks and odd characters do not", () => {
  for (const id of ["10-min-burger-6639f9f86b5677e5d21ea815", "banh-mi-hot-dogs", "1734870000000-ab12cd", "pasta-2", "Old_id.v1"]) {
    assert.equal(isSafeId(id), true, id);
  }
  for (const id of ["", "..", "../x", "a/b", "a\\b", ".hidden", "a..b", "x y", "a%2Fb", "ü-pasta", "a".repeat(201), null, 42, "con:x"]) {
    assert.equal(isSafeId(id), false, String(id));
  }
});

test("sniffImage reads the bytes, not the label", () => {
  assert.equal(sniffImage(PNG), "image/png");
  assert.equal(sniffImage(JPG), "image/jpeg");
  assert.equal(sniffImage(WEBP), "image/webp");
  assert.equal(sniffImage(HEIC), "image/heic");
  assert.equal(sniffImage(TEXT), null);
  assert.equal(sniffImage(Buffer.alloc(3)), null);
  assert.equal(sniffImage("not a buffer"), null);
});

test("clientIp trusts CF-Connecting-IP only from the local tunnel connector", () => {
  const req = (remoteAddress, h = {}) => ({ socket: { remoteAddress }, headers: h });
  assert.equal(clientIp(req("127.0.0.1", { "cf-connecting-ip": "203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(req("::1", { "cf-connecting-ip": "203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(req("100.101.102.103", { "cf-connecting-ip": "1.2.3.4" })), "100.101.102.103");
  assert.equal(clientIp(req("127.0.0.1")), "127.0.0.1");
});

test("rateLimit: max per window per IP, then 429 JSON with Retry-After", () => {
  const lim = rateLimit({ windowMs: 60000, max: 2 });
  const out = [];
  const res = () => {
    const r = { headers: {}, code: 200, body: null };
    r.setHeader = (k, v) => { r.headers[k] = v; };
    r.status = (c) => { r.code = c; return r; };
    r.json = (b) => { r.body = b; out.push(r); return r; };
    return r;
  };
  const req = (ip) => ({ socket: { remoteAddress: ip }, headers: {} });
  let passed = 0;
  for (let i = 0; i < 3; i++) lim(req("10.0.0.1"), res(), () => passed++);
  lim(req("10.0.0.2"), res(), () => passed++); // another caller has its own bucket
  assert.equal(passed, 3);
  assert.equal(out.length, 1);
  assert.equal(out[0].code, 429);
  assert.match(out[0].body.error, /too many/);
  assert.ok(Number(out[0].headers["Retry-After"]) >= 1);
});

test("routes: refusals for bad ids, fake images, bad JSON and floods", async () => {
  const srv = await boot({ ICHIKAWA_RATE_WRITE: "40", ICHIKAWA_RATE_HEAVY: "4", ICHIKAWA_RATE_UPLOAD: "4", ICHIKAWA_RATE_UNLOCK: "3" });
  const j = srv.call;
  try {
    // id rule on every :id route
    for (const [m, u] of [["PUT", "/api/recipes/a%20b"], ["POST", "/api/recipes/.x/remove"], ["PUT", "/api/recipes/a..b/ingredients"],
      ["GET", "/api/recipes/photo/a%5Cb/image"], ["DELETE", "/api/recipes/photo/..%2F..%2Fpackage"], ["DELETE", "/api/history/a%2Fb"]]) {
      const r = await j(m, u, m === "GET" || m === "DELETE" ? undefined : { title: "x", ingredients: [] });
      assert.equal(r.status, 400, `${m} ${u}`);
      assert.deepEqual(r.data, { error: "invalid id" });
    }
    assert.equal((await j("POST", "/api/history", { recipeId: "../etc" })).status, 400);

    // photo upload: label says png, bytes are html → refused; a real png lands
    const fake = await j("POST", "/api/recipes/photo", { dataUrl: `data:image/png;base64,${TEXT.toString("base64")}` });
    assert.equal(fake.status, 400);
    assert.match(fake.data.error, /not a photo/);
    const lied = await j("POST", "/api/recipes/photo", { dataUrl: `data:image/jpeg;base64,${PNG_B64}` });
    assert.equal(lied.status, 400, "a png labelled jpeg would be stored as .jpg");
    const heic = await j("POST", "/api/recipes/photo", { dataUrl: `data:image/heif;base64,${HEIC.toString("base64")}` });
    assert.equal(heic.status, 200, "heic bytes under a heif label are the same family");
    const ok = await j("POST", "/api/recipes/photo", { dataUrl: `data:image/png;base64,${PNG_B64}` });
    assert.equal(ok.status, 200);

    // scan: same sniffing (refused before any OCR runs)
    const scan = await j("POST", "/api/quicklist/scan", { dataUrl: `data:image/webp;base64,${TEXT.toString("base64")}` });
    assert.equal(scan.status, 400);

    // an unknown API path answers JSON 404; a deep link still gets the app
    const nope = await j("GET", "/api/no-such-thing");
    assert.equal(nope.status, 404);
    assert.deepEqual(nope.data, { error: "not found" });
    assert.match((await fetch(`${srv.base}/recipes/some/deep/link`)).headers.get("content-type"), /text\/html/);

    // malformed / non-object JSON answers JSON, never an HTML error page
    const bad = await fetch(`${srv.base}/api/pantry`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: "{nope" });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bad.json(), { error: "the request body is not valid JSON" });
    const big = await fetch(`${srv.base}/api/pantry`, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ name: "x".repeat(200 * 1024) }] }) });
    assert.equal(big.status, 413);
    assert.match((await big.json()).error, /too large/);

    // upload bucket (4 per window; 3 used above + the refused ones count too) → 429
    const flood = await j("POST", "/api/recipes/photo", { dataUrl: `data:image/png;base64,${PNG_B64}` });
    assert.equal(flood.status, 429);
    assert.ok(flood.headers.get("retry-after"));

    // heavy bucket (4): the scan above + 3 add-by-link calls, the next is refused before any fetch
    for (let i = 0; i < 3; i++) assert.equal((await j("POST", "/api/recipes/add", { url: "http://127.0.0.1/" })).status, 400);
    assert.equal((await j("POST", "/api/recipes/add", { url: "http://127.0.0.1/" })).status, 429);

    // write bucket: eventually 429 on a plain write; reads still answer
    let last = 200;
    for (let i = 0; i < 45 && last !== 429; i++) last = (await j("PUT", "/api/shopping", { items: [] })).status;
    assert.equal(last, 429);
    assert.equal((await j("GET", "/api/shopping")).status, 200);
  } finally {
    srv.stop();
  }
});

test("passphrase guesses are limited before the lock sees them", async () => {
  const srv = await boot({ LOCK_PASSPHRASE: "right-one", LOCK_SESSION_SECRET: "s".repeat(32), ICHIKAWA_RATE_UNLOCK: "3" });
  try {
    const guess = () => fetch(`${srv.base}/__unlock`, { method: "POST", redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "passphrase=wrong" });
    for (let i = 0; i < 3; i++) assert.equal((await guess()).status, 401);
    const r = await guess();
    assert.equal(r.status, 429);
    assert.match((await r.json()).error, /too many attempts/);
  } finally {
    srv.stop();
  }
});
