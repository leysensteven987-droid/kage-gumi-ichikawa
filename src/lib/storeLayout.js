/**
 * storeLayout.js — the person's own fine-tuning of the store, on top of the
 * shipped Jumbo Gent file (data/jumbo-gent-store.json).
 *
 * Kept in the synced plan doc as `layout`:
 *   zones:     { [zoneId]: { label?, icon?, x?, y?, w?, h?, hidden? } }  edits to shipped aisles
 *   custom:    [{ id, label, icon, x, y, w, h }]                         aisles the person added
 *   walk:      [zoneId, …]                                               the order they walk the store
 *   endpoints: { ingang?: {x,y,w,h}, kassa?: {x,y,w,h} }                 entrance / checkouts moved
 *
 * applyLayout(base, layout) → an effective store with the same shape as the
 * shipped file, so classify / buildRoute / the floorplan need no changes.
 * A hidden aisle leaves `zones`, so its items fall to "Other" (its keywords and
 * pins stop matching); "overig" (Other) can't be hidden and always walks last.
 */

const ZONE_ID = /^[a-z][a-z-]{0,39}$/;
const ICON = /^[a-z][a-z-]{0,19}$/;
const MAX_CUSTOM = 20;
const MAX_WALK = 80;
export const MIN_W = 36;
export const MIN_H = 28;

const num = (v, lo, hi) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null);
const text = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

// x/y/w/h kept only when all four are sane numbers; clamped to a generous canvas.
function cleanBox(o) {
  if (!o || typeof o !== "object") return null;
  const x = num(o.x, -50, 3000), y = num(o.y, -50, 3000), w = num(o.w, MIN_W, 3000), h = num(o.h, MIN_H, 3000);
  return x == null || y == null || w == null || h == null ? null : { x, y, w, h };
}

export function sanitizeLayout(raw) {
  const L = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const zones = {};
  for (const [id, o] of Object.entries(L.zones && typeof L.zones === "object" && !Array.isArray(L.zones) ? L.zones : {})) {
    if (!ZONE_ID.test(id) || !o || typeof o !== "object") continue;
    const z = { ...(cleanBox(o) || {}) };
    const label = text(o.label, 40); if (label) z.label = label;
    if (typeof o.icon === "string" && ICON.test(o.icon)) z.icon = o.icon;
    if (o.hidden === true && id !== "overig") z.hidden = true;
    if (Object.keys(z).length) zones[id] = z;
    if (Object.keys(zones).length >= 60) break;
  }
  const custom = [];
  const seen = new Set();
  for (const c of Array.isArray(L.custom) ? L.custom : []) {
    if (custom.length >= MAX_CUSTOM) break;
    const box = cleanBox(c);
    if (!box || typeof c.id !== "string" || !/^eigen-[a-z]{4,20}$/.test(c.id) || seen.has(c.id)) continue;
    seen.add(c.id);
    custom.push({ id: c.id, label: text(c.label, 40) || "My aisle", icon: typeof c.icon === "string" && ICON.test(c.icon) ? c.icon : "basket", ...box });
  }
  const walk = [...new Set((Array.isArray(L.walk) ? L.walk : []).filter((id) => typeof id === "string" && ZONE_ID.test(id)))].slice(0, MAX_WALK);
  const endpoints = {};
  for (const k of ["ingang", "kassa"]) {
    const b = cleanBox(L.endpoints?.[k]);
    if (b) endpoints[k] = b;
  }
  const out = {};
  if (Object.keys(zones).length) out.zones = zones;
  if (custom.length) out.custom = custom;
  if (walk.length) out.walk = walk;
  if (Object.keys(endpoints).length) out.endpoints = endpoints;
  return out;
}

// a box with its centre recomputed (the route path runs through cx/cy)
function withBox(z, b) {
  const n = { ...z };
  if (b) { n.x = b.x; n.y = b.y; n.w = b.w; n.h = b.h; }
  n.cx = Math.round(n.x + n.w / 2);
  n.cy = Math.round(n.y + n.h / 2);
  return n;
}

export function applyLayout(base, layout) {
  const L = layout && typeof layout === "object" ? layout : {};
  if (!Object.keys(L).length) return base;
  const edits = L.zones || {};
  const zones = [];
  for (const z of base.zones) {
    const e = edits[z.id];
    if (e && e.hidden && z.id !== "overig") continue;
    const n = withBox(z, e && e.x != null ? e : null);
    if (e?.label) n.label = e.label;
    if (e?.icon) n.icon = e.icon;
    zones.push(n);
  }
  for (const c of L.custom || []) {
    if (edits[c.id]?.hidden) continue;
    zones.push(withBox({ id: c.id, label: c.label, icon: c.icon, emoji: "", accent: "#8FC7A0", priority: 999, keywords: [] }, c));
  }
  // walk order: the person's list first, then any aisle they never placed (new
  // custom ones, aisles shipped later) in shipped order; Other always last
  const ids = new Set(zones.map((z) => z.id));
  const walk = [];
  const take = (id) => { if (ids.has(id) && id !== "overig" && !walk.includes(id)) walk.push(id); };
  (L.walk || []).forEach(take);
  base.walkOrder.forEach(take);
  zones.forEach((z) => take(z.id));
  if (ids.has("overig")) walk.push("overig");
  const endpoints = { ...base.endpoints };
  for (const k of ["ingang", "kassa"]) if (L.endpoints?.[k]) endpoints[k] = withBox(base.endpoints[k], L.endpoints[k]);
  return { ...base, zones, walkOrder: walk, endpoints };
}

// A fresh custom-aisle id: letters only, so it passes the zone-id checks the
// pins and in-aisle order already use.
export function newCustomId(taken = new Set()) {
  for (;;) {
    let s = "";
    for (let i = 0; i < 8; i++) s += String.fromCharCode(97 + Math.floor(Math.random() * 26));
    const id = `eigen-${s}`;
    if (!taken.has(id)) return id;
  }
}
