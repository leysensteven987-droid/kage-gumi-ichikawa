// REL-04 — SSRF guard on add-by-link (engine/safe-fetch.mjs + the route's refusal).
// No test reaches the internet: names resolve through a stub, the "public site" is a
// local http server that the stub's widened isPublic admits on purpose.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import zlib from "node:zlib";
import { isPublicAddress, isLocalHostname, checkUrl, assertPublicUrl, safeFetchText } from "../engine/safe-fetch.mjs";
import { boot } from "./_boot.mjs";

test("address classes: private, loopback, link-local, CGNAT, mapped v6 are not public", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.10", "169.254.169.254",
    "100.64.0.1", "100.127.255.254", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1",
    "::ffff:10.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "[::1]", "fe80::1%eth0", "not-an-ip", ""]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "::ffff:8.8.8.8"]) {
    assert.equal(isPublicAddress(ip), true, ip);
  }
});

test("local-ish hostnames are refused", () => {
  for (const h of ["localhost", "LOCALHOST.", "box.local", "kg-honbu", "api.internal", "nas.lan", "x.home.arpa", "kg-honbu.tail1234.ts.net", "app.localhost"]) {
    assert.equal(isLocalHostname(h), true, h);
  }
  for (const h of ["www.hellofresh.nl", "example.com", "recepten.ah.nl"]) assert.equal(isLocalHostname(h), false, h);
});

test("checkUrl: scheme, credentials, port and IP-literal rules", () => {
  const blocked = (u) => assert.throws(() => checkUrl(u), (e) => e.code === "URL_BLOCKED", u);
  blocked("file:///etc/passwd");
  blocked("ftp://example.com/x");
  blocked("http://user:pw@example.com/");
  blocked("http://example.com:8080/");
  blocked("http://127.0.0.1/");
  blocked("http://2130706433/"); // decimal 127.0.0.1 — the URL parser normalises it
  blocked("http://0x7f.1/");
  blocked("http://[::1]/");
  blocked("http://[::ffff:169.254.169.254]/");
  blocked("http://localhost/");
  blocked("not a url");
  assert.equal(checkUrl("https://example.com/r/1").hostname, "example.com");
  assert.equal(checkUrl("https://93.184.216.34:443/").port, "");
});

test("assertPublicUrl: a name that resolves to ANY private address is refused", async () => {
  const resolveTo = (...ips) => async () => ips.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  await assert.rejects(assertPublicUrl("https://evil.example/", { resolve: resolveTo("10.0.0.5") }), { code: "URL_BLOCKED" });
  await assert.rejects(assertPublicUrl("https://evil.example/", { resolve: resolveTo("93.184.216.34", "127.0.0.1") }), { code: "URL_BLOCKED" });
  await assert.rejects(assertPublicUrl("https://nope.example/", { resolve: async () => { throw new Error("ENOTFOUND"); } }), /does not resolve/);
  await assert.rejects(assertPublicUrl("https://empty.example/", { resolve: async () => [] }), { code: "URL_BLOCKED" });
  const u = await assertPublicUrl("https://ok.example/x", { resolve: resolveTo("93.184.216.34") });
  assert.equal(u.hostname, "ok.example");
});

// ─── safeFetchText against a local server, admitted through widened rules ─────
let site, port;
const BIG = "x".repeat(64 * 1024);
before(async () => {
  site = http.createServer((req, res) => {
    if (req.url === "/page") return res.end("<html>recipe</html>");
    if (req.url === "/hop") { res.writeHead(302, { Location: "/page" }); return res.end(); }
    if (req.url === "/to-metadata") { res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" }); return res.end(); }
    if (req.url === "/to-private-name") { res.writeHead(301, { Location: "http://intranet.example/" }); return res.end(); }
    if (req.url === "/loop") { res.writeHead(302, { Location: "/loop" }); return res.end(); }
    if (req.url === "/big") return res.end(BIG);
    if (req.url === "/bomb") {
      res.writeHead(200, { "Content-Encoding": "gzip" });
      return res.end(zlib.gzipSync(Buffer.alloc(2 * 1024 * 1024)));
    }
    if (req.url === "/slow") { res.writeHead(200); res.write("a"); return; } // never ends
    if (req.url === "/404") { res.writeHead(404); return res.end("no"); }
    res.writeHead(500); res.end();
  });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  port = site.address().port;
});
after(() => site?.closeAllConnections?.() ?? null);
after(() => new Promise((r) => site.close(r)));

// "site.example" → 127.0.0.1, and only 127.0.0.1 is waved through on top of the real rule.
const opts = (extra = {}) => ({
  resolve: async (h) => [{ address: h === "site.example" ? "127.0.0.1" : "10.9.9.9", family: 4 }],
  isPublic: (ip) => ip === "127.0.0.1" || isPublicAddress(ip),
  allowPort: () => true,
  ...extra,
});
const at = (p) => `http://site.example:${port}${p}`;

test("safeFetchText reads a page and follows a same-site redirect", async () => {
  assert.equal((await safeFetchText(at("/page"), opts())).text, "<html>recipe</html>");
  const r = await safeFetchText(at("/hop"), opts());
  assert.equal(r.text, "<html>recipe</html>");
  assert.match(r.url, /\/page$/);
});

test("safeFetchText refuses a redirect into a private address or name", async () => {
  await assert.rejects(safeFetchText(at("/to-metadata"), opts()), { code: "URL_BLOCKED" });
  await assert.rejects(safeFetchText(at("/to-private-name"), opts()), { code: "URL_BLOCKED" });
});

test("safeFetchText bounds: redirects, size, decompressed size, time, status", async () => {
  await assert.rejects(safeFetchText(at("/loop"), opts()), /too many redirects/);
  await assert.rejects(safeFetchText(at("/big"), opts({ maxBytes: 1024 })), /too large/);
  await assert.rejects(safeFetchText(at("/bomb"), opts({ maxBytes: 64 * 1024 })), /too large/);
  await assert.rejects(safeFetchText(at("/slow"), opts({ timeoutMs: 300 })), /timeout/);
  await assert.rejects(safeFetchText(at("/404"), opts()), /HTTP 404/);
});

test("the socket is pinned: a name that later resolves private is refused at connect", async () => {
  let calls = 0;
  const rebinding = opts({
    // first answer (the check) is fine, the second (the socket's own lookup) is private
    resolve: async () => [{ address: ++calls === 1 ? "127.0.0.1" : "10.0.0.1", family: 4 }],
  });
  await assert.rejects(safeFetchText(at("/page"), rebinding), { code: "URL_BLOCKED" });
});

test("route: add-by-link refuses loopback, LAN and metadata links with a 400", async () => {
  const srv = await boot();
  try {
    for (const url of ["http://127.0.0.1/", "http://localhost:5273/api/recipes", "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://kg-honbu/"]) {
      const r = await srv.call("POST", "/api/recipes/add", { url });
      assert.equal(r.status, 400, url);
      assert.match(r.data.error, /private or local|unusual|could not be found/, url);
    }
  } finally {
    srv.stop();
  }
});
