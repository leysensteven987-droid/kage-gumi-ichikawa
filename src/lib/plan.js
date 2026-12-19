/**
 * plan.js — the week plan as DAYS, not as a pick list.
 *
 * A week is exactly 7 day slots (MON..SUN). Each slot is null (nothing planned —
 * eating out, leftovers from the freezer) or
 *
 *   { id, servings, leftover? }
 *
 *   id        the recipe
 *   servings  how many people eat it THAT day (defaults to the household number)
 *   leftover  true = this day eats what an EARLIER day cooked: the cook day makes
 *             these servings on top of its own, and this day buys nothing.
 *
 * The old model was a dense list where index = weekday, so removing Tuesday
 * slid Wednesday's dinner onto Tuesday, and a single servings number covered
 * the whole week. Both are gone here.
 *
 * The whole plan document (both weeks, the shop ticks, the cooked flags) is one
 * small server file, data/plan.json, so the phone and the laptop see the same
 * week. sanitizePlanDoc() is the single gate both the server and the client run
 * it through.
 */

import { sanitizeLayout } from "./storeLayout.js";
export const DAYS = 7;
export const MAX_SERVINGS = 24;
export const DEFAULT_SERVINGS = 2;
const MAX_ID = 200;
const MAX_KEYS = 400;
const MAX_AISLE_PINS = 600;
const MAX_ORDER_ZONES = 40;
const MAX_ORDER_PER_ZONE = 200;
const WEEK_KEY = /^\d{4}-\d{2}-\d{2}$/;
// Shop ticks / "need it anyway" are keyed per SHOPPING LIST, not only per plan
// week: a Monday key (one week), a Saturday key (the Sat→Fri shop window), or
// "<monday>~both" (this + next week merged). See shopListKey().
const LIST_KEY = /^\d{4}-\d{2}-\d{2}(?:~[a-z]{1,8})?$/;

const clampServings = (v, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(MAX_SERVINGS, n) : fallback;
};
const safeId = (id) => typeof id === "string" && id.length > 0 && id.length <= MAX_ID
  && !/[\\/]/.test(id) && !id.includes("..");

export function emptyWeek() {
  return Array.from({ length: DAYS }, () => null);
}

export function sanitizeSlot(s, servingsDefault = DEFAULT_SERVINGS) {
  if (!s) return null;
  if (typeof s === "string") return safeId(s) ? { id: s, servings: servingsDefault } : null; // legacy id
  if (typeof s !== "object" || !safeId(s.id)) return null;
  const out = { id: s.id, servings: clampServings(s.servings, servingsDefault) };
  if (s.leftover === true) out.leftover = true;
  return out;
}

export function sanitizeWeek(w, servingsDefault = DEFAULT_SERVINGS) {
  const arr = Array.isArray(w) ? w : [];
  return Array.from({ length: DAYS }, (_, i) => sanitizeSlot(arr[i], servingsDefault));
}

const strList = (v, max = MAX_KEYS) => (Array.isArray(v)
  ? [...new Set(v.filter((x) => typeof x === "string" && x.length <= 300))].slice(0, max)
  : []);

// Weeks older than this are dropped on every write — the plan is a two-week
// working surface, not an archive (the cooked history keeps the record).
const KEEP_DAYS = 35;

function mondayKeyCutoff(today) {
  const t = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(t)) return "";
  return new Date(t - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
}

/**
 * The plan document, cleaned. Unknown fields are dropped; every week becomes 7
 * slots; ticks and "need it anyway" keys are bounded string lists per week.
 * `today` (YYYY-MM-DD) prunes stale weeks; omit it to keep everything.
 */
export function sanitizePlanDoc(doc, today = "") {
  const d = doc && typeof doc === "object" ? doc : {};
  const servingsDefault = clampServings(d.servingsDefault, DEFAULT_SERVINGS);
  const cutoff = today ? mondayKeyCutoff(today) : "";
  const keep = (k) => WEEK_KEY.test(k) && (!cutoff || k >= cutoff);
  const keepList = (k) => LIST_KEY.test(k) && (!cutoff || k >= cutoff);
  const weeks = {}, checked = {}, forced = {}, hidden = {};
  for (const [k, w] of Object.entries(d.weeks && typeof d.weeks === "object" ? d.weeks : {})) {
    if (keep(k)) weeks[k] = sanitizeWeek(w, servingsDefault);
  }
  for (const [k, v] of Object.entries(d.checked && typeof d.checked === "object" ? d.checked : {})) {
    if (keepList(k)) { const l = strList(v); if (l.length) checked[k] = l; }
  }
  for (const [k, v] of Object.entries(d.forced && typeof d.forced === "object" ? d.forced : {})) {
    if (keepList(k)) { const l = strList(v); if (l.length) forced[k] = l; }
  }
  // swipe-deleted grocery lines, per shopping list (same key space as `forced`):
  // a line hidden here is left out of the list but the recipe/extra still stands.
  for (const [k, v] of Object.entries(d.hidden && typeof d.hidden === "object" ? d.hidden : {})) {
    if (keepList(k)) { const l = strList(v); if (l.length) hidden[k] = l; }
  }
  // cooked flags: "<weekKey>:<day>:<recipeId>" → { historyId, taken } — undo finds
  // the history entry it wrote and puts back exactly what came off the shelf
  // (never more: an ingredient the pantry didn't hold was bought fresh and eaten).
  // A bare string list is accepted for old clients.
  const cooked = {};
  const rawCooked = d.cooked;
  const entries = Array.isArray(rawCooked)
    ? rawCooked.map((k) => [k, {}])
    : Object.entries(rawCooked && typeof rawCooked === "object" ? rawCooked : {});
  for (const [k, v] of entries.slice(0, MAX_KEYS)) {
    if (typeof k !== "string" || k.length > 300) continue;
    if (!keep(k.slice(0, 10))) continue;
    const hid = v && typeof v.historyId === "string" && v.historyId.length <= 80 ? v.historyId : null;
    const entry = hid ? { historyId: hid } : {};
    const taken = Array.isArray(v?.taken) ? v.taken.slice(0, 80).map(cleanLine).filter(Boolean) : [];
    if (taken.length) entry.taken = taken;
    cooked[k] = entry;
  }
  // aisle pins: normalized item name → store zone id. Not per week — a line moved
  // to the right aisle once stays there. Shape-checked only; an unknown zone id
  // is ignored by the route engine, so a renamed zone can't break the list.
  const aisles = {};
  let nA = 0;
  for (const [k, v] of Object.entries(d.aisles && typeof d.aisles === "object" && !Array.isArray(d.aisles) ? d.aisles : {})) {
    if (nA >= MAX_AISLE_PINS) break;
    if (typeof k !== "string" || !k.trim() || k.length > 120) continue;
    if (typeof v !== "string" || !/^[a-z][a-z-]{0,39}$/.test(v)) continue;
    aisles[k] = v; nA += 1;
  }
  // in-aisle order: zone id → [normalized item names], the person's own sequence
  // (dragging a line up/down inside an aisle). Shape-checked + capped; names the
  // list no longer holds are harmless (the route engine only ranks what is there).
  const order = {};
  let nZ = 0;
  for (const [z, list] of Object.entries(d.order && typeof d.order === "object" && !Array.isArray(d.order) ? d.order : {})) {
    if (nZ >= MAX_ORDER_ZONES) break;
    if (typeof z !== "string" || !/^[a-z][a-z-]{0,39}$/.test(z) || !Array.isArray(list)) continue;
    const seen = new Set();
    const l = [];
    for (const k of list) {
      if (typeof k !== "string" || !k.trim() || k.length > 120 || seen.has(k)) continue;
      seen.add(k); l.push(k);
      if (l.length >= MAX_ORDER_PER_ZONE) break;
    }
    if (l.length) { order[z] = l; nZ += 1; }
  }
  // store fine-tuning (floorplan boxes, aisle names/icons, added/hidden aisles,
  // walk order) — see src/lib/storeLayout.js
  const layout = sanitizeLayout(d.layout);
  return { v: 2, servingsDefault, weeks, checked, forced, hidden, cooked, aisles, order, layout };
}

function cleanLine(l) {
  if (!l || typeof l !== "object") return null;
  const name = typeof l.name === "string" ? l.name.trim().slice(0, 200) : "";
  const qty = Number(l.qty);
  if (!name || !Number.isFinite(qty) || qty <= 0) return null;
  return { name, unit: typeof l.unit === "string" ? l.unit.slice(0, 30) : "", qty: Math.round(qty * 100) / 100 };
}

/**
 * Old localStorage shape { "<monday>": [id, id, …] } (dense; index = weekday) →
 * slot weeks. A dish repeating the previous day's dish was the randomizer's
 * "cook Tuesday, eat Wednesday" — it becomes an explicit leftover day.
 */
export function migrateLegacyPlans(raw, servingsDefault = DEFAULT_SERVINGS) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, list] of Object.entries(raw)) {
    if (!WEEK_KEY.test(k) || !Array.isArray(list)) continue;
    const w = emptyWeek();
    list.slice(0, DAYS).forEach((id, i) => {
      if (!safeId(id)) return;
      w[i] = { id, servings: servingsDefault };
      if (i > 0 && list[i - 1] === id && w[i - 1] && !w[i - 1].leftover) w[i].leftover = true;
    });
    if (w.some(Boolean)) out[k] = w;
  }
  return out;
}

/** For a leftover day, the earlier day that cooks for it (or -1: it cooks itself). */
export function leftoverSource(week, i) {
  const s = week?.[i];
  if (!s || !s.leftover) return -1;
  for (let j = i - 1; j >= 0; j--) {
    const t = week[j];
    if (t && t.id === s.id && !t.leftover) return j;
  }
  return -1;
}

/**
 * Servings each day actually COOKS: its own, plus every later leftover day it
 * feeds. A leftover day with a cook day before it cooks 0 (it eats); one with
 * no source (its cook day was removed) falls back to cooking for itself, so
 * nothing silently drops off the shopping list.
 */
export function cookServings(week) {
  const out = Array.from({ length: DAYS }, (_, i) => (week?.[i] ? week[i].servings : 0));
  for (let i = 0; i < DAYS; i++) {
    const src = leftoverSource(week, i);
    if (src >= 0) { out[src] += week[i].servings; out[i] = 0; }
  }
  return out;
}

/** Which later days a cook day feeds (indices), for the "+ WED" labels. */
export function feedsDays(week, i) {
  const out = [];
  for (let j = i + 1; j < DAYS; j++) if (leftoverSource(week, j) === i) out.push(j);
  return out;
}

// ─── week edits — pure, each returns a new week ─────────────────────────────
export function setDay(week, i, slot) {
  const w = sanitizeWeek(week);
  w[i] = slot;
  return w;
}
export function clearDay(week, i) {
  const w = setDay(week, i, null);
  // a leftover day whose cook day just went away cooks for itself again — it
  // keeps its dish rather than vanishing (the user removed one day, not two)
  for (let j = i + 1; j < DAYS; j++) {
    if (w[j]?.leftover && leftoverSource(w, j) < 0) w[j] = { id: w[j].id, servings: w[j].servings };
  }
  return w;
}
/** Swap two days (moving onto an empty day is a swap with null). */
export function swapDays(week, a, b) {
  const w = sanitizeWeek(week);
  [w[a], w[b]] = [w[b], w[a]];
  // a leftover moved before its cook day can't eat food that isn't cooked yet
  for (let j = 0; j < DAYS; j++) {
    if (w[j]?.leftover && leftoverSource(w, j) < 0) w[j] = { id: w[j].id, servings: w[j].servings };
  }
  return w;
}
export function firstEmptyDay(week, from = 0) {
  for (let i = from; i < DAYS; i++) if (!week?.[i]) return i;
  for (let i = 0; i < from; i++) if (!week?.[i]) return i;
  return -1;
}

// ─── Surprise me — fill the EMPTY days ──────────────────────────────────────
// Days you already planned stay put. Picks prefer favourites (3× weight), skip
// anything cooked in the last `recentDays` (unless the library is too small),
// never repeat a dish inside the week, and spread the proteins: a category that
// already has two dinners, or that yesterday had, is heavily down-weighted.
// When the whole week is empty, Tuesday cooks for Wednesday too (cook once,
// eat twice) — six recipes over seven dinners, as before. `exclude` names ids
// never to pick (the other plan week's dishes); `noLeftover` drops the TUE→WED
// leftover day so a fresh week fills with seven distinct meals.
export function surpriseWeek({ week, pool, favorites = new Set(), recentIds = new Set(), catOf = () => "",
  servings = DEFAULT_SERVINGS, rng = Math.random, exclude = new Set(), noLeftover = false } = {}) {
  const w = sanitizeWeek(week, servings);
  const wasEmpty = w.every((s) => !s);
  const used = new Set(w.filter(Boolean).map((s) => s.id));
  const ids = (pool || []).map((r) => (typeof r === "string" ? r : r.id)).filter(safeId);
  const fresh = ids.filter((id) => !used.has(id) && !recentIds.has(id) && !exclude.has(id));
  const fallback = ids.filter((id) => !used.has(id) && !exclude.has(id));
  const catCount = {};
  for (const s of w) if (s) catCount[catOf(s.id)] = (catCount[catOf(s.id)] || 0) + 1;

  function pick(dayIdx) {
    let cands = fresh.filter((id) => !used.has(id));
    if (!cands.length) cands = fallback.filter((id) => !used.has(id));
    if (!cands.length) return null;
    const prevCat = dayIdx > 0 && w[dayIdx - 1] ? catOf(w[dayIdx - 1].id) : null;
    const weights = cands.map((id) => {
      const c = catOf(id);
      let wt = favorites.has(id) ? 3 : 1;
      if ((catCount[c] || 0) >= 2) wt *= 0.2;
      if (prevCat && c === prevCat) wt *= 0.4;
      return wt;
    });
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = rng() * sum;
    for (let k = 0; k < cands.length; k++) {
      r -= weights[k];
      if (r <= 0) return cands[k];
    }
    return cands[cands.length - 1];
  }

  for (let i = 0; i < DAYS; i++) {
    if (w[i]) continue;
    if (wasEmpty && !noLeftover && i === 2 && w[1] && !w[1].leftover) {
      w[2] = { id: w[1].id, servings, leftover: true }; // WED eats TUE's dish
      continue;
    }
    const id = pick(i);
    if (!id) break;
    used.add(id);
    catCount[catOf(id)] = (catCount[catOf(id)] || 0) + 1;
    w[i] = { id, servings };
  }
  return w;
}

// ─── Shop spans — which planned days one shopping list covers ───────────────
// Shopping day is SATURDAY: the default list ("window") buys Saturday through
// Friday — this week's SAT + SUN, then next week's MON..FRI — so it always sits
// inside the two plannable weeks (on Sunday it is the window that started
// yesterday; from Monday the next one). "this" / "next" are one whole Mon–Sun
// week; "both" merges the two weeks into one list.
export const SHOP_SPANS = ["window", "this", "next", "both"];
const run = (week, from, to) => Array.from({ length: to - from + 1 }, (_, k) => ({ week, day: from + k }));
export function shopSpanDays(span) {
  switch (span) {
    case "this": return run(0, 0, 6);
    case "next": return run(1, 0, 6);
    case "both": return [...run(0, 0, 6), ...run(1, 0, 6)];
    default:     return [...run(0, 5, 6), ...run(1, 0, 4)];
  }
}
/**
 * The span's days as shopping entries { slot, cook, day }: `cook` is what that
 * day COOKS inside its own Mon–Sun week (leftovers never cross weeks), `day` is
 * the index into shopSpanDays(span) — the "needed on" chip reads it. A leftover
 * day whose cook day falls before the window buys nothing: the previous shop
 * bought it.
 */
export function spanEntries(weeks, span) {
  const cooks = [cookServings(weeks?.[0]), cookServings(weeks?.[1])];
  return shopSpanDays(span).map(({ week, day }, i) => ({ slot: weeks?.[week]?.[day] || null, cook: cooks[week][day], day: i }));
}
/** The key a span's ticks / "need it anyway" marks are stored under (LIST_KEY). */
export function shopListKey(span, thisKey, nextKey, saturdayKey) {
  if (span === "this") return thisKey;
  if (span === "next") return nextKey;
  if (span === "both") return `${thisKey}~both`;
  return saturdayKey;
}
