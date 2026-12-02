/**
 * units.js — one canonical unit per shelf, so the same ingredient merges.
 *
 * Recipes say "gram", "g" and "kg"; "ml", "cl" and "l"; "stuks" and "stuk".
 * Left alone, a week list carries "Ui 1 stuk" and "Ui 2 stuks" as two lines and
 * "Bloem 250 gram" next to "Bloem 0.5 kg". Everything that sums or compares
 * quantities (the week list, the pantry, put-away, "cooked it") converts into
 * the base unit here first:
 *
 *   mass   → g   (kg × 1000)
 *   volume → ml  (cl × 10, dl × 100, l × 1000)
 *   counts → a single spelling (stuks/st → stuk, tenen → teen, eetlepel → el …)
 *
 * LANGUAGE SPLIT: the aliases are Dutch (and a little English) because the
 * ingredient DATA is; nothing here is interface copy.
 */

// alias → [canonical unit, factor into that unit]
const UNITS = {};
function def(canon, factor, ...aliases) {
  for (const a of aliases) UNITS[a] = [canon, factor];
}
def("g", 1, "g", "gr", "gram", "grammen", "gramm", "grams", "gramme");
def("g", 1000, "kg", "kilo", "kilogram", "kilos", "kilogrammen");
def("ml", 1, "ml", "milliliter", "milliliters", "millilitre");
def("ml", 10, "cl", "centiliter");
def("ml", 100, "dl", "deciliter");
def("ml", 1000, "l", "lt", "liter", "liters", "litre", "litres");
def("el", 1, "el", "eetlepel", "eetlepels", "tbsp", "tablespoon", "tablespoons");
def("tl", 1, "tl", "theelepel", "theelepels", "tsp", "teaspoon", "teaspoons");
def("stuk", 1, "stuk", "stuks", "st", "stk", "piece", "pieces", "pc", "pcs");
def("teen", 1, "teen", "tenen", "teentje", "teentjes", "clove", "cloves");
def("zakje", 1, "zakje", "zakjes");
def("blik", 1, "blik", "blikje", "blikjes", "can", "cans");
def("pak", 1, "pak", "pakken", "pakje", "pakjes");
def("bos", 1, "bos", "bosje", "bosjes", "bunch");
def("krop", 1, "krop", "kropje");
def("bol", 1, "bol", "bollen", "head");
def("snuf", 1, "snuf", "snufje", "snuifje", "pinch");
def("plak", 1, "plak", "plakken", "plakje", "plakjes", "slice", "slices");
def("takje", 1, "takje", "takjes", "sprig", "sprigs");

/** { unit, factor } — unknown units keep their lowercased spelling, factor 1. */
export function canonUnit(u) {
  const s = String(u ?? "").toLowerCase().trim().replace(/\.$/, "");
  if (!s || s === "null") return { unit: "", factor: 1 };
  const hit = UNITS[s];
  return hit ? { unit: hit[0], factor: hit[1] } : { unit: s, factor: 1 };
}

/** Convert an amount into its canonical unit. qty null/blank stays null. */
export function toBase(qty, unit) {
  const { unit: u, factor } = canonUnit(unit);
  const n = qty == null || qty === "" ? NaN : Number(qty);
  return { qty: Number.isFinite(n) ? n * factor : null, unit: u };
}

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

// Count-like units read better as kitchen fractions than as decimals.
const FRACTIONS = [[0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"]];
function kitchenNumber(n) {
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (rest < 0.04) return String(whole);
  for (const [v, glyph] of FRACTIONS) {
    if (Math.abs(rest - v) < 0.04) return whole ? `${whole}${glyph}` : glyph;
  }
  return String(round(n, n >= 10 ? 1 : 2));
}

/**
 * Display a (base-unit) amount the way a person would write it on a list:
 * 1250 g → "1.25 kg", 30 ml → "30 ml", 1.5 stuk → "1½ stuk". Null → "".
 */
export function fmtAmount(qty, unit) {
  if (qty == null || !Number.isFinite(Number(qty))) return "";
  const n = Number(qty);
  const { unit: u } = canonUnit(unit);
  const label = unit == null || unit === "null" ? "" : String(unit).trim();
  if (u === "g") return n >= 1000 ? `${round(n / 1000, 2)} kg` : `${Math.round(n)} g`;
  if (u === "ml") return n >= 1000 ? `${round(n / 1000, 2)} l` : `${Math.round(n)} ml`;
  const num = kitchenNumber(n); // 10.5 stuk reads "10½ stuk", like ½ does
  return label ? `${num} ${label}` : num;
}
