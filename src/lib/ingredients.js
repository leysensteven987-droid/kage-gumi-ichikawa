/**
 * ingredients.js — repair ingredient lines whose amount got stuck in the name.
 *
 * Some importers missed HelloFresh's fraction amounts and English recipe sites'
 * "½ tsp sugar" lines, so the record reads
 *
 *   { name: "½ stuk(s) Ui", qty: null, unit: null }
 *
 * which shows "to taste" on the card and never merges on the shopping list.
 * splitLeadingAmount() pulls the amount and unit back out of the name; fixLine()
 * applies it only when the record has no usable amount/unit of its own, so a
 * clean line is never touched. Applied when recipes are READ (server loader), so
 * the files on disk stay as they were captured.
 *
 * LANGUAGE SPLIT: the unit words are Dutch + English because the data is.
 */
import { canonUnit } from "./units.js";

const FRAC = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };
const FRAC_CH = Object.keys(FRAC).join("");

// one amount: "2", "1.5", "1,5", "½", "1½", "1 ½", "1/2", "1 1/2"
// (longest forms first — "1 1/2" must not stop at "1")
const NUM = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?\\s*[${FRAC_CH}]?|[${FRAC_CH}])`;
// optional range: "½ - 1", "2-3", "1 tot 2"
const AMOUNT_RE = new RegExp(`^(${NUM})(?:\\s*(?:-|–|tot|to)\\s*(${NUM}))?\\s*`, "i");

// unit words that may follow the amount; "(s)" / "(en)" plural markers allowed
const UNIT_WORDS = [
  "stuks?", "st", "zakjes?", "bosjes?", "bos", "teentjes?", "tenen", "teen", "blikjes?", "blik",
  "pakjes?", "pak", "plakjes?", "plakken", "takjes?", "krop", "kropje", "snufje", "snuf",
  "el", "tl", "eetlepels?", "theelepels?", "tbsp", "tsp", "tablespoons?", "teaspoons?",
  "cups?", "heads?", "cloves?", "slices?", "pieces?", "cans?", "bunch(?:es)?", "pinch(?:es)?",
  "kg", "g", "gr", "gram", "grams", "ml", "cl", "dl", "l", "liter",
];
const UNIT_RE = new RegExp(`^(${UNIT_WORDS.join("|")})(?:\\((?:s|en|n|ken|jes)\\))?(?=[\\s.]|$)\\.?\\s*`, "i");

function parseNum(s) {
  const t = String(s).trim().replace(",", ".");
  let m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = t.match(/^(\d+)\/(\d+)$/);
  if (m) return Number(m[1]) / Number(m[2]);
  m = t.match(new RegExp(`^(\\d+(?:\\.\\d+)?)?\\s*([${FRAC_CH}])?$`));
  if (m && (m[1] || m[2])) return (m[1] ? Number(m[1]) : 0) + (m[2] ? FRAC[m[2]] : 0);
  return NaN;
}

// Unit token → the spelling the rest of the app uses ("stuk(s)" → "stuk",
// "tsp" → "tl"). Unknown English measures ("cup") keep their own word.
function cleanUnit(raw) {
  const w = String(raw).toLowerCase().replace(/\((?:s|en|n|ken|jes)\)$/, "").replace(/\.$/, "");
  const c = canonUnit(w);
  if (c.unit !== w || ["stuk", "zakje", "teen", "el", "tl", "g", "ml", "bos", "blik", "pak", "plak", "takje", "krop", "snuf", "bol"].includes(c.unit)) {
    // keep mass/volume in the written unit (kg stays kg; units.js converts later)
    return ["g", "ml"].includes(c.unit) ? w : c.unit;
  }
  return w.replace(/s$/, ""); // cups → cup
}

/**
 * "½ stuk(s) Ui" → { qty: 0.5, unit: "stuk", name: "Ui" }
 * "2 Eggs"       → { qty: 2, unit: "stuk", name: "Eggs" }
 * "stuk(s) Komkommer" → { qty: null, unit: "stuk", name: "Komkommer" }
 * A range takes the upper bound (buy enough). Returns null when nothing parses
 * or nothing would be left as the name.
 */
export function splitLeadingAmount(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let qty = null, rest = s;
  const m = s.match(AMOUNT_RE);
  if (m && m[0].trim()) {
    const a = parseNum(m[1]);
    const b = m[2] != null ? parseNum(m[2]) : NaN;
    const v = Number.isFinite(b) ? Math.max(a, b) : a;
    if (Number.isFinite(v) && v > 0) { qty = Math.round(v * 1000) / 1000; rest = s.slice(m[0].length); }
  }
  let unit = "";
  const u = rest.match(UNIT_RE);
  if (u) { unit = cleanUnit(u[1]); rest = rest.slice(u[0].length); }
  rest = rest.replace(/^(?:of|van)\s+/i, "").trim();
  if (qty == null && !unit) return null;
  // "2 Ei", "1 ui": a bare count is pieces — "stuk", so it merges with "Ei 2 stuk"
  if (qty != null && !unit) unit = "stuk";
  if (!rest || /^[\d\s.,/-]+$/.test(rest)) return null;
  return { qty, unit, name: rest };
}

const hasQty = (q) => q != null && q !== "" && Number.isFinite(Number(q)) && Number(q) > 0;
const hasUnit = (u) => u != null && String(u).trim() !== "" && String(u).trim() !== "null";

/** One line, repaired only when its own qty/unit are missing. */
export function fixLine(ing) {
  if (!ing || typeof ing !== "object") return ing;
  if (hasQty(ing.qty) && hasUnit(ing.unit)) return ing;   // already clean
  const p = splitLeadingAmount(ing.name);
  if (!p) return ing;
  // "½ tsp Sugar" with qty 1 and no unit: the scraper's 1 is a placeholder, the
  // name is the truth. A line with its own unit but no qty keeps that unit.
  const unitOk = hasUnit(ing.unit);
  if (unitOk && p.unit && canonUnit(p.unit).unit !== canonUnit(ing.unit).unit) return ing;
  return {
    ...ing,
    name: p.name,
    qty: p.qty != null ? p.qty : (hasQty(ing.qty) ? Number(ing.qty) : null),
    unit: p.unit || (unitOk ? ing.unit : ""),
  };
}

/** A recipe with every ingredient line repaired (same object when nothing changed). */
export function fixRecipe(r) {
  if (!r || !Array.isArray(r.ingredients)) return r;
  let changed = false;
  const ingredients = r.ingredients.map((i) => { const f = fixLine(i); if (f !== i) changed = true; return f; });
  return changed ? { ...r, ingredients } : r;
}
