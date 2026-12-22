// engine/safe-fetch.mjs — SSRF guard for fetching a user-given recipe link (REL-04).
//
// "Add a recipe by link" makes the SERVER fetch a URL somebody typed. Without a guard
// that link can point the box at itself (127.0.0.1, the other apps on loopback), the
// home LAN (192.168.x), the tailnet (100.64/10, *.ts.net) or a cloud metadata address
// (169.254.169.254), and the server would happily read it.
//
// What this module does:
//   - checkUrl(): http(s) only, no user:pass@, default/80/443 ports only, no local-ish
//     hostnames (localhost, *.local, *.internal, *.lan, *.home.arpa, *.ts.net, single
//     label), and an IP-literal host must be public.
//   - assertPublicUrl(): checkUrl + resolve the name and refuse when ANY address is not
//     public (private, loopback, link-local, CGNAT/tailnet, multicast, reserved, ...).
//   - safeFetchText(): GET with the resolved address PINNED at connect time (the socket's
//     own lookup runs the same check, so a DNS answer cannot change between check and
//     connect), manual redirects (each hop re-checked, at most 4), a timeout, and a cap
//     on the DECOMPRESSED body size (a gzip bomb stops at the cap).
//
// Every refusal is an Error with code "URL_BLOCKED" — callers must not fall back to
// another fetch path on that code. No dependencies: node:net BlockList, node:dns, zlib.

import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import zlib from "node:zlib";

export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // a heavy recipe page is ~1–2 MB
export const DEFAULT_TIMEOUT_MS = 15000;
export const DEFAULT_MAX_REDIRECTS = 4;

// ─── address classification ─────────────────────────────────────────────────
const blocked = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
]) blocked.addSubnet(ip, bits, "ipv6");

// IPv4 embedded in an IPv4-mapped (::ffff:a.b.c.d / ::ffff:7f00:1) or IPv4-compatible
// (::a.b.c.d) IPv6 address, or null.
function embeddedV4(ip) {
  const m = /^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (m) return m[1];
  const h = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (h) {
    const a = parseInt(h[1], 16), b = parseInt(h[2], 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return null;
}

/** True only for a globally routable unicast address. Anything unparseable is not public. */
export function isPublicAddress(ip) {
  const s = String(ip || "").replace(/^\[|\]$/g, "").split("%")[0]; // strip [..] and a zone id
  const fam = net.isIP(s);
  if (fam === 4) return !blocked.check(s, "ipv4");
  if (fam === 6) {
    const v4 = embeddedV4(s.toLowerCase());
    if (v4) return net.isIP(v4) === 4 && !blocked.check(v4, "ipv4");
    return !blocked.check(s, "ipv6");
  }
  return false;
}

const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".home.arpa", ".corp", ".intranet", ".ts.net", ".test", ".invalid"];

/** Hostnames that only make sense on a private network. */
export function isLocalHostname(host) {
  const h = String(host || "").toLowerCase().replace(/\.$/, "");
  if (!h) return true;
  if (h === "localhost") return true;
  if (!h.includes(".")) return true; // single label: an intranet / search-domain name
  return LOCAL_SUFFIXES.some((s) => h.endsWith(s));
}

function blockedError(reason) {
  const e = new Error(`blocked: ${reason}`);
  e.code = "URL_BLOCKED";
  return e;
}

/**
 * Synchronous shape check. Returns the parsed URL or throws URL_BLOCKED.
 * opts.isPublic / opts.allowPort let a test widen the rules; production never passes them.
 */
const defaultPort = (p) => !p || p === "80" || p === "443";

export function checkUrl(raw, { isPublic = isPublicAddress, allowPort = defaultPort } = {}) {
  let u;
  try { u = raw instanceof URL ? raw : new URL(String(raw)); } catch { throw blockedError("not a valid URL"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw blockedError("only http(s) links");
  if (u.username || u.password) throw blockedError("credentials in the link");
  if (!allowPort(u.port)) throw blockedError("unusual port");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (!isPublic(host)) throw blockedError("private or local address");
  } else if (isLocalHostname(host)) {
    throw blockedError("local hostname");
  }
  return u;
}

const systemResolve = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true });

/** checkUrl + DNS: every address the name resolves to must be public. Returns the URL. */
export async function assertPublicUrl(raw, { resolve = systemResolve, isPublic = isPublicAddress, allowPort = defaultPort } = {}) {
  const u = checkUrl(raw, { isPublic, allowPort });
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return u;
  let addrs;
  try { addrs = await resolve(host); } catch { throw blockedError("name does not resolve"); }
  if (!Array.isArray(addrs) || !addrs.length) throw blockedError("name does not resolve");
  if (addrs.some((a) => !isPublic(a.address))) throw blockedError("name resolves to a private or local address");
  return u;
}

// A socket-level lookup that applies the same rule — the address the socket connects to
// is the one that was checked, so DNS rebinding between "check" and "connect" can't win.
function guardedLookup(resolve, isPublic) {
  return (hostname, options, cb) => {
    if (typeof options === "function") { cb = options; options = {}; }
    Promise.resolve()
      .then(() => resolve(hostname))
      .then((addrs) => {
        if (!Array.isArray(addrs) || !addrs.length) throw blockedError("name does not resolve");
        if (addrs.some((a) => !isPublic(a.address))) throw blockedError("name resolves to a private or local address");
        const fam = options?.family === 4 || options?.family === 6 ? options.family : 0;
        const list = fam ? addrs.filter((a) => a.family === fam) : addrs;
        if (!list.length) throw blockedError("no usable address");
        if (options?.all) cb(null, list.map((a) => ({ address: a.address, family: a.family })));
        else cb(null, list[0].address, list[0].family);
      })
      .catch((err) => cb(err.code === "URL_BLOCKED" ? err : blockedError("name does not resolve")));
  };
}

function decoderFor(encoding) {
  const enc = String(encoding || "").toLowerCase().trim();
  if (enc === "gzip" || enc === "x-gzip") return zlib.createGunzip();
  if (enc === "deflate") return zlib.createInflate();
  if (enc === "br") return zlib.createBrotliDecompress();
  return null;
}

// One GET, no redirect following. Resolves { status, location, text }.
function getOnce(u, { headers, lookup, maxBytes, deadline }) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === "https:" ? https : http;
    const remaining = Math.max(1, deadline - Date.now());
    const req = lib.request(u, {
      method: "GET",
      headers: { "Accept-Encoding": "gzip, deflate, br", ...headers },
      lookup,
      agent: false, // a fresh socket per hop: every connect runs the guarded lookup (no pooled reuse)
      timeout: remaining,
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ status, location: String(res.headers.location), text: "" });
      }
      const declared = Number(res.headers["content-length"]);
      if (Number.isFinite(declared) && declared > maxBytes) {
        res.destroy();
        return reject(new Error("response too large"));
      }
      const dec = decoderFor(res.headers["content-encoding"]);
      const body = dec ? res.pipe(dec) : res;
      const chunks = [];
      let size = 0;
      body.on("data", (c) => {
        size += c.length;
        if (size > maxBytes) {
          res.destroy();
          if (dec) dec.destroy();
          return reject(new Error("response too large"));
        }
        chunks.push(c);
      });
      body.on("end", () => resolve({ status, location: "", text: Buffer.concat(chunks).toString("utf8") }));
      body.on("error", (err) => reject(err));
      res.on("error", (err) => reject(err));
    });
    // Overall deadline, not just socket idle time: a trickling server can't hold us.
    const timer = setTimeout(() => req.destroy(new Error("timeout")), remaining);
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", (err) => { clearTimeout(timer); reject(err); });
    req.on("close", () => clearTimeout(timer));
    req.end();
  });
}

/**
 * GET a public page as text. Throws URL_BLOCKED for any unsafe hop, Error("HTTP <n>")
 * for a non-2xx answer, Error("timeout") / Error("response too large") on the bounds.
 * Resolves { url, status, text } with the FINAL url after redirects.
 */
export async function safeFetchText(raw, {
  headers = {},
  maxBytes = DEFAULT_MAX_BYTES,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxRedirects = DEFAULT_MAX_REDIRECTS,
  resolve = systemResolve,
  isPublic = isPublicAddress,
  allowPort = defaultPort,
} = {}) {
  const lookup = guardedLookup(resolve, isPublic);
  const deadline = Date.now() + timeoutMs;
  const opts = { resolve, isPublic, allowPort };
  let u = await assertPublicUrl(raw, opts);
  for (let hop = 0; ; hop++) {
    if (Date.now() >= deadline) throw new Error("timeout");
    const r = await getOnce(u, { headers, lookup, maxBytes, deadline });
    if (r.location) {
      if (hop >= maxRedirects) throw new Error("too many redirects");
      let next;
      try { next = new URL(r.location, u); } catch { throw blockedError("bad redirect"); }
      u = await assertPublicUrl(next, opts);
      continue;
    }
    if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
    return { url: u.href, status: r.status, text: r.text };
  }
}
