// server/guard.mjs — input hardening shared by every route (REL-03).
//
//   isSafeId()      one id rule for every :id and body id (recipes, photos, history)
//   sniffImage()    the real image type from the first bytes, never the client's label
//   clientIp()      the caller's address; behind cloudflared (loopback) the tunnel's
//                   CF-Connecting-IP, never a header from a direct caller
//   rateLimit()     fixed-window per-IP limiter, in memory (a restart forgives)
//   jsonErrors()    body-parser failures answer JSON { error }, not Express' HTML page
//
// No dependencies.

// Every real id is a slug ([a-z0-9-]), a HelloFresh slug-plus-hash, or a photo/history
// id (<millis>-<base36>). Dots stay allowed for old ids, but never two in a row, and
// nothing may start with a dot. 200 chars is far past any real one.
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
export function isSafeId(id) {
  return typeof id === "string" && ID_RE.test(id) && !id.includes("..");
}

// Magic bytes for the image types the app accepts. HEIC/HEIF are ISO-BMFF: "ftyp" at
// offset 4, then a brand.
const HEIF_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1", "heif"]);
export function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (buf.toString("latin1", 4, 8) === "ftyp") {
    const brand = buf.toString("latin1", 8, 12).toLowerCase();
    if (HEIF_BRANDS.has(brand)) return brand.startsWith("hei") || brand.startsWith("hev") ? "image/heic" : "image/heif";
  }
  return null;
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
export function clientIp(req) {
  const sock = String(req.socket?.remoteAddress || "");
  // Only the local tunnel connector may speak for the real client; a direct caller
  // (tailnet, LAN) is its own address whatever headers it sends.
  if (LOOPBACK.has(sock)) {
    const cf = req.headers["cf-connecting-ip"];
    if (typeof cf === "string" && cf.trim() && cf.length <= 64) return cf.trim();
  }
  return sock || "unknown";
}

const MAX_KEYS = 10000; // memory bound: a flood of spoofed keys can't grow the map forever

/**
 * Fixed-window limiter. `max` requests per `windowMs` per client IP; over it answers
 * 429 JSON with Retry-After. Each limiter keeps its own buckets.
 */
export function rateLimit({ windowMs, max, message = "too many requests — please wait a moment and try again" }) {
  const hits = new Map(); // ip → { start, count }
  const limiter = (req, res, next) => {
    const now = Date.now();
    const ip = clientIp(req);
    let h = hits.get(ip);
    if (!h || now - h.start >= windowMs) {
      if (!h && hits.size >= MAX_KEYS) {
        for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
        if (hits.size >= MAX_KEYS) hits.clear();
      }
      h = { start: now, count: 0 };
      hits.set(ip, h);
    }
    h.count += 1;
    if (h.count > max) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((h.start + windowMs - now) / 1000))));
      return res.status(429).json({ error: message });
    }
    return next();
  };
  limiter.reset = () => hits.clear();
  return limiter;
}

// A positive integer from the environment, else the fallback (lets a test lower a limit).
export function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Error middleware: a bad / oversized / non-object JSON body on /api answers JSON. */
export function jsonErrors(err, req, res, next) {
  if (!req.path.startsWith("/api/") || res.headersSent) return next(err);
  if (err?.type === "entity.too.large" || err?.status === 413) {
    return res.status(413).json({ error: "that request is too large" });
  }
  if (err?.type === "entity.parse.failed" || err?.type === "encoding.unsupported" || err?.type === "charset.unsupported" || err?.status === 400) {
    return res.status(400).json({ error: "the request body is not valid JSON" });
  }
  console.error("[ichikawa] unhandled API error:", err?.message || err);
  return res.status(500).json({ error: "something went wrong on the server" });
}
