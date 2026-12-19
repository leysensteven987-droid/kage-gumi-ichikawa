/**
 * regulars.js — the standing list: things bought most weeks whatever is cooked
 * (milk, coffee, toothpaste). One list, edited by hand, never emptied by a shop.
 * The shopping screen's "Regulars" button opens it as a tick list; the ticked
 * lines go onto the week's extras through the same merge as a hand-typed line.
 *
 *   sanitizeRegulars(input)        → [{name, unit, qty|null}] | null  (server + client gate)
 *   upsertRegular(list, line)      → list with the line added, or its amount replaced
 *   removeRegular(list, key)       → list without that line
 *   regularKey(it)                 → identity (= shopping/pantry line key)
 *   preTicked(regulars, ctx)       → Set of keys with no reason to skip (drives the "why" labels)
 *
 * Unlike the shopping extras, re-adding a regular REPLACES its amount: this is
 * a template you tune ("2 l milk, not 1"), not a pile that sums.
 */
import { lineKey, buildWeekList } from "./shopping.js";
import { planShopping } from "./pantry.js";

export const MAX_REGULARS = 300;
const MAX_FIELD = 200;

export const regularKey = (it) => lineKey(it?.name, it?.unit);

function cleanQty(q) {
  if (q === "" || q == null) return null;
  const n = Number(q);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

export function sanitizeRegulars(input) {
  if (!Array.isArray(input)) return null;
  const out = [];
  const seen = new Set();
  for (const it of input.slice(0, MAX_REGULARS)) {
    if (!it || typeof it !== "object") continue;
    const name = String(it.name ?? "").trim().slice(0, MAX_FIELD);
    if (!name) continue;
    const unit = String(it.unit ?? "").trim().slice(0, MAX_FIELD);
    const key = lineKey(name, unit);
    if (seen.has(key)) continue; // first wins — same rule as the extras
    seen.add(key);
    out.push({ name, unit, qty: cleanQty(it.qty) });
  }
  return out;
}

export function upsertRegular(list, line) {
  const name = String(line?.name ?? "").trim();
  if (!name) return list || [];
  const unit = String(line?.unit ?? "").trim();
  const next = { name, unit, qty: cleanQty(line?.qty) };
  const key = lineKey(name, unit);
  const out = [...(list || [])];
  const i = out.findIndex((it) => regularKey(it) === key);
  if (i < 0) out.push(next);
  else out[i] = next;
  return out;
}

export function removeRegular(list, key) {
  return (list || []).filter((it) => regularKey(it) !== key);
}

/**
 * The regulars with no reason to stay unticked — i.e. not already on this week's
 * list to buy and not covered by the kitchen (same shortfall rule as the week
 * list). The sheet now opens EMPTY (nothing is auto-ticked); `openRegulars`
 * reads this only to decide whether a line gets an "ON THE LIST" / "IN THE
 * KITCHEN" badge. `onList` is a Set of line keys in base units.
 */
export function preTicked(regulars, { pantry = [], onList = new Set() } = {}) {
  const ticked = new Set();
  for (const r of regulars || []) {
    // one-line week list = the regular in base units, the shape planShopping reads
    const [line] = buildWeekList([], () => null, [r]);
    if (!line) continue;
    if (onList.has(line.key)) continue;
    if (planShopping([line], pantry).covered.length) continue;
    ticked.add(regularKey(r));
  }
  return ticked;
}
