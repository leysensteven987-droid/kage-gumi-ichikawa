/**
 * shopping.js — the week's groceries, merged the way a person would merge them.
 *
 *   buildWeekList(week, byId, extras) → lines in BASE units, one per ingredient
 *   buildDaysList(entries, byId, extras) → the same over any run of days (shop window)
 *   lineKey(name, unit)               → the identity a line keeps (= pantry key)
 *   displayName(raw)                  → "(s) Ui" → "Ui"
 *   shareText(stops, title)           → the list as plain text for a message
 *   parseBulkList(text)               → pasted/typed lines → [{name, unit, qty|null}]
 *
 * Per day, a recipe is scaled to the servings that day COOKS (its own plus any
 * leftover days it feeds — see plan.js cookServings). Lines merge on the
 * normalized name + canonical unit, so "250 gram bloem" and "0.5 kg Bloem" are
 * one 750 g line and "1 stuk ui" + "(s) Ui 2 stuks" is one "3 stuk" line.
 */
import { normalize } from "./jumboRoute.js";
import { canonUnit, toBase, fmtAmount } from "./units.js";
import { cookServings } from "./plan.js";
import { splitLeadingAmount } from "./ingredients.js";

export function lineKey(name, unit) {
  const raw = String(name ?? "").trim();
  return `${normalize(raw) || raw.toLowerCase()}__${canonUnit(unit).unit}`;
}

// HelloFresh's plural markers and bracket notes are noise on a shopping list.
export function displayName(raw) {
  const s = String(raw ?? "")
    .replace(/\((?:s|en|ken|len|tjes|nen|n)\)\s*/gi, "")
    .replace(/[[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * week:   7 slots (plan.js)            byId:  id → recipe
 * extras: [{name, unit, qty|null}]     hand-added lines (toothpaste, coffee)
 * Returns lines sorted by name: { key, name, unit, qty|null, days:[i], from, manual? }
 * qty null = nothing measurable asked ("naar smaak") — still a line to fetch.
 */
export function buildWeekList(week, byId, extras = []) {
  const cooks = cookServings(week);
  return buildDaysList((week || []).map((slot, day) => ({ slot, cook: cooks[day], day })), byId, extras);
}

/**
 * The same merge over any run of days — the Saturday shop window spans two plan
 * weeks (plan.js spanEntries). entries: [{ slot, cook, day }] with `cook` = the
 * servings that day cooks and `day` = what lands in the line's days[].
 */
export function buildDaysList(entries, byId, extras = []) {
  const acc = new Map();
  (entries || []).forEach(({ slot, cook, day } = {}) => {
    if (!slot || !cook) return;
    const r = byId(slot.id);
    if (!r) return;
    const scale = cook / (Number(r.servings) || cook || 1);
    for (const ing of r.ingredients || []) {
      const name = String(ing?.name ?? "").trim();
      if (!name) continue;
      const n = Number(ing.qty);
      const base = toBase(Number.isFinite(n) && n > 0 ? n * scale : null, ing.unit);
      const key = lineKey(name, base.unit);
      const cur = acc.get(key);
      if (cur) {
        if (base.qty != null) cur.qty = round2((cur.qty || 0) + base.qty);
        cur.from += 1;
        if (!cur.days.includes(day)) cur.days.push(day);
      } else {
        acc.set(key, { key, name: displayName(name), unit: base.unit,
          qty: base.qty == null ? null : round2(base.qty), from: 1, days: [day] });
      }
    }
  });
  for (const it of extras || []) {
    const name = String(it?.name ?? "").trim();
    if (!name) continue;
    const base = toBase(it?.qty, it?.unit);
    const key = lineKey(name, base.unit);
    const cur = acc.get(key);
    if (cur) {
      if (base.qty != null) cur.qty = round2((cur.qty || 0) + base.qty);
      cur.extra = true; // a recipe also needs it — the hand line rides along
    } else {
      acc.set(key, { key, name, unit: base.unit, qty: base.qty == null ? null : round2(base.qty),
        from: 0, days: [], manual: true, rawUnit: String(it?.unit ?? "").trim() });
    }
  }
  return [...acc.values()].sort((a, b) => a.name.localeCompare(b.name, "nl"));
}

/** Plain-text list for a message / notes app, grouped by the walk-order stops. */
export function shareText(stops, title, isChecked = () => false) {
  const lines = [title, ""];
  for (const s of stops || []) {
    const open = s.items.filter((it) => !isChecked(it));
    if (!open.length) continue;
    lines.push(s.zone.label.toUpperCase());
    for (const it of open) {
      const amt = fmtAmount(it.qty, it.unit);
      lines.push(`☐ ${it.name}${amt ? ` — ${amt}` : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim() + "\n";
}

// ─── Dictated speech → one item per line, ready for parseBulkList ──────────────
// Speech arrives with no punctuation ("dozen zakdoeken ontbijtgranen kaas salami melk"),
// so a run of words is segmented: amounts, units and qualifiers ("verse", "gerookte")
// lean on the next word, a known multi-word store name ("zure room", "rode ui") stays
// whole, "of"/"met" glue two words into one item, and every other word ends an item.
// Spoken joiners ("en", "and", "plus") and commas still split outright. The review box
// shows the result before anything is added, so a wrong split costs one edit (26DEC26).
const NUM_WORDS = {
  een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, twaalf: 12,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
  half: "½", halve: "½",
};
// Words that never stand alone: they belong to the word after them.
const LEAD_WORDS = new Set((
  "g gr gram grams kg kilo kilogram l liter ml cl stuk stuks stukken pak pakje pakjes pakken doos dozen doosje doosjes " +
  "fles flessen flesje flesjes zak zakje zakjes zakken blik blikje blikjes blikken bos bosje bosjes pot potje potjes bakje bakjes " +
  "net netje tros rol rollen plak plakjes plakken paar dozijn tube tubes krat beetje wat " +
  "verse vers gerookte gerookt zure zoete zoet rode witte groene gele paarse zwarte bruine grote kleine volle magere halfvolle " +
  "geraspte gemalen gedroogde gesneden gehakte gepelde gekookte gezouten ongezouten biologische bio extra italiaanse griekse " +
  "turkse thaise belegen jonge oude droge gemarineerde gekruide diepvries bevroren platte gewone light"
).split(" "));
const GLUE_WORDS = new Set(["of", "or", "met", "with", "zonder"]);
const isAmount = w => /^[\d½¼¾]+([.,]\d+)?$/.test(w) || NUM_WORDS[w] != null;

// Segment one separator-free run of words. phrases: lower-case multi-word names to keep whole.
function segmentWords(words, phrases) {
  const items = [];
  let cur = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i].toLowerCase();
    // longest known phrase starting here (up to 4 words)
    let took = 0;
    for (let n = Math.min(4, words.length - i); n >= 2; n--) {
      if (phrases.has(words.slice(i, i + n).join(" ").toLowerCase())) { took = n; break; }
    }
    if (took) { cur.push(...words.slice(i, i + took)); i += took; }
    else if (isAmount(w) || LEAD_WORDS.has(w)) { cur.push(words[i]); i++; continue; }
    else { cur.push(words[i]); i++; }
    // a noun (or phrase) closes the item unless "of"/"met" glues on the next one
    if (i < words.length && GLUE_WORDS.has(words[i].toLowerCase()) && i + 1 < words.length) { cur.push(words[i]); i++; continue; }
    items.push(cur.join(" "));
    cur = [];
  }
  if (cur.length) {
    // trailing lead words ("… melk twee") have nothing to lean on — fold them into the last item
    if (items.length) items[items.length - 1] += " " + cur.join(" ");
    else items.push(cur.join(" "));
  }
  return items;
}

export function spokenToList(text, phrases = []) {
  const known = phrases instanceof Set ? phrases : new Set([...phrases].map(p => String(p).toLowerCase()));
  return String(text ?? "")
    .split(/\r?\n|,|;|\s+(?:en|and|plus)\s+/i)
    .map(s => s.replace(/[.!?]+/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .flatMap(s => segmentWords(s.split(" "), known))
    .map(s => {
      const m = s.match(/^(\S+)\s+(.+)$/);
      const n = m && NUM_WORDS[m[1].toLowerCase()];
      return n != null ? `${n} ${m[2]}` : s;
    })
    .join("\n");
}

/**
 * Bulk add: one item per line (a pasted note, a WhatsApp list), or several on
 * one line split by "," / ";". A comma between digits is a decimal ("1,5 kg"),
 * never a split. List bullets and checkboxes are dropped. A leading amount and
 * unit are read the same way recipe lines are ("500 g kip", "2 ui", "½ l melk");
 * no amount = "grab some" (qty null). Duplicates are left in — addShoppingLine
 * merges them, the same as typing them one by one.
 */
export function parseBulkList(text) {
  const out = [];
  for (const piece of String(text ?? "").split(/\r?\n|;|,(?!\d)/)) {
    const s = piece
      .replace(/^\s*(?:[-*•☐☑✓✔]|\[\s?[xX]?\s?\])\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    if (!s) continue;
    const p = splitLeadingAmount(s);
    if (p && p.name) out.push({ name: p.name, unit: p.unit || "", qty: p.qty });
    else out.push({ name: s, unit: "", qty: null });
  }
  return out;
}
