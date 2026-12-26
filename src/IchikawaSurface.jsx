/**
 * @vibe-author STLE @version 16 @date 06DEC26 @comment Zoomen uit voor de hele app (knijpen en dubbeltikken) — alleen het grondplan zoomt nog, met twee vingers knijpen, slepen om te verschuiven en dubbeltikken om te wisselen
 * @vibe-author STLE @version 15 @date 06DEC26 @comment Boodschappenlijst — lijst in bulk toevoegen (plakken, één per regel), dag-chips tonen de echte datum (7/12), items naar een andere gang slepen (onthouden per item, gesynchroniseerd), lijst opgebouwd als gangkaarten zoals het grondplan met een + per gang
 * @vibe-author STLE @version 14 @date 02DEC26 @comment Futari-lessen overgenomen — eigen getekende iconen i.p.v. emoji en kanji (icons.jsx), nieuw merk (mandje met blad) + PNG-iconen, tabbalk met iconen en een ronde + in het midden, één toast-vorm met ongedaan maken, sheets blijven boven het iPhone-toetsenbord, zoomen mag weer (velden 16 px), donkere modus voor de achtergrond
 * @vibe-author STLE @version 13 @date 02DEC26 @comment Revisie — weekplan per dag (dag kiezen, lege dagen, verplaatsen, restjes-dag) en gesynchroniseerd tussen gsm en laptop; porties per dag + recept-editor die herschaalt en dezelfde hoeveelheden toont als de kaart; boodschappenlijst voegt g/kg en ml/l samen, "toch nodig", lijst delen; kookmodus met dagkeuze, staptimers en scherm-aan; favorieten + kookgeschiedenis (Verras me kiest favorieten en slaat recent gegeten over)
 * @vibe-author STLE @version 12 @date 09AUG26 @comment Voorraadkast (貯) — wat al in huis is gaat van de boodschappenlijst af; afvinken in de winkel zet het in de kast, "gekookt" haalt het er weer uit, en per zone een houdbaarheidsvlag
 * @vibe-author STLE @version 11 @date 02AUG26 @comment Foto → recept — kies één of meer gefotografeerde pagina's van hetzelfde gerecht en laat de server ze met Claude uitlezen tot een echt, bewerkbaar recept
 * @vibe-author STLE @version 10 @date 30JUL26 @comment Interface is nu Engels — alle UI-copy, dag/maand-labels, filters, winkelzones en servermeldingen vertaald; recepten (titels, stappen, ingrediënten, keuken) blijven in hun eigen taal
 * @vibe-author STLE @version 9 @date 23JUL26 @comment Foto-inbox — recept fotograferen en bewaren; Ichikawa zet hem later om in een recept
 * @vibe-author STLE @version 8 @date 23JUL26 @comment Tijden volgen nu automatisch de stappen; handmatig ingevulde tijden blijven behouden
 * @vibe-author STLE @version 7 @date 23JUL26 @comment Herbereken-knop in de editor — totale + actieve tijd opnieuw berekend uit de stappen
 * @vibe-author STLE @version 6 @date 22JUL26 @comment Recepten krijgt een eigen tab (皿) op mobiel; recept-editor uitgebreid van alleen ingredienten naar volledig (titel/ondertitel/keuken/tags/porties/tijden/parallel-tip/stappen/ingredienten) via PUT /api/recipes/:id
 * @vibe-author STLE @version 5 @date 21JUL26 @comment Weekrandomizer — "Verras me" vult de hele week (MA–ZO) met 6 willekeurige recepten; het gerecht van dinsdag draait door naar woensdag (1× koken, 2× eten). Weekplan opent van 5 werkdagen naar een volledige 7-daagse week.
 */
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import BASE_STORE from "../data/jumbo-gent-store.json";
import { applyLayout, newCustomId, MIN_W, MIN_H } from "./lib/storeLayout.js";
import { buildRoute, classify, normalize } from "./lib/jumboRoute.js";
import {
  planShopping, addStock, takeStock, setStock, removeStock,
  recipeLines, stockTaken, stockKey, pantryIndex, ageOf, todayISO, daysBetween,
} from "./lib/pantry.js";
import { fmtAmount, toBase } from "./lib/units.js";
import {
  DAYS, DEFAULT_SERVINGS, MAX_SERVINGS, emptyWeek, sanitizeWeek, sanitizePlanDoc, migrateLegacyPlans,
  cookServings, leftoverSource, feedsDays, setDay, clearDay, swapDays, firstEmptyDay, surpriseWeek,
  SHOP_SPANS, shopSpanDays, spanEntries, shopListKey,
} from "./lib/plan.js";
import { buildWeekList, buildDaysList, lineKey, displayName, shareText, parseBulkList, spokenToList } from "./lib/shopping.js";
import { Icon, Mark, zoneIcon } from "./icons.jsx";
import { iconMarkup } from "./iconGlyphs.js";
import { Toast, CloseButton, useViewportPin } from "./ui.jsx";
import RegularsSheet from "./RegularsSheet.jsx";
import { upsertRegular, removeRegular, preTicked } from "./lib/regulars.js";

/* ──────────────────────────────────────────────────────────────────────────
   ICHIKAWA · 市川 · MARKET SCOUT   (kage-gumi personal operative)

   "THE DAILY ROUND" — a phone-first, one-thumb kitchen companion. The surface
   is organised around the three real jobs, each its own MODE (persisted):

     • 献 PLAN — couch job. Week bento rail (7 days, snap-scroll), servings +
                 protein-balance summary, and the recipe library as big tap rows
                 (search / protein / starch / time filters; per-day dice).
     • 買 SHOP — standing-in-the-aisle job. The walk-ordered checklist with
                 52px whole-row taps, and the SIGNATURE paw-print trail: the
                 cat scout's route ENTRANCE → aisles → CHECKOUT. A completed
                 aisle earns a paw stamp. Floorplan modal kept.
     • 火 COOK — at-the-stove job. Tonight's dish: act/wait split, mise en
                 place, and the per-phase step timeline inline.

   貯 PANTRY runs THROUGH those jobs rather than beside them, because a stock
   list nobody updates is worse than none. The week list is the recipe totals
   MINUS what is already home (src/lib/pantry.js) — so SHOP only ever asks for
   the shortfall, and the "Already yours" card names what it left off. Ticking
   in the aisle then "Put away" stocks the shelf; "Cooked it" in 火 draws it
   back down (once per week slot, undoable). The sheet itself is grouped by the
   same store walk order, with a per-zone shelf-life flag. It lives server-side
   (data/pantry.json, GET/PUT /api/pantry) with a localStorage mirror: durable
   across devices, still readable when the tunnel drops mid-shop.

   INTERFACE LANGUAGE: English. Recipe CONTENT (titles, subtitles, cuisine,
   tags, ingredient names, step text, parallel tips) is rendered verbatim from
   the corpus and stays in its own language — it is data, never chrome. The same
   split holds in the store lexicon: zone LABELS are English, the ingredient
   KEYWORDS that classify them stay Dutch because the ingredients are.

   The weekly plan, servings, checklist ticks and mode PERSIST in localStorage
   (kg-ich-*) — a grocery tool must survive a reload in the aisle.

   ≥1100px — the "MANAGEMENT DESK" (desktop is for PLANNING the daily round,
   the phone for executing it). ONE JS breakpoint (WIDE_MQ) flips the shell: the
   SAME section renderers rearrange into three columns — 献 PLAN (week board +
   servings + stats) | 皿 LIBRARY (curation, card grid, '/' focuses search)
   | a 買 SHOP / 火 COOK side panel (S / K keys). Nothing is duplicated: below
   the breakpoint the phone composition renders exactly as before, and all
   state/persistence/API wiring is shared. Sheets become centered modals on
   the desk; hover lifts are gated behind @media(hover:hover).

   Mount: this surface IS the standalone app — main.jsx renders it bare, so
   `embedded` defaults false → position:fixed full-viewport takeover. Passing
   `embedded` switches the root to position:absolute for hosting inside a
   visualViewport-sized shell (avoids the iOS fixed/large-viewport trap).
   Sheets/toasts are position:absolute children of the root for the same reason.

   The page GROUND + text directly on it read the --kg-* veil tokens when a
   host theme defines them; standalone (no host vars) they fall back to the
   kawaii cream ground. The cream cards are fixed, self-consistent pastel
   islands (cream bg + plum ink) either way. NB hard rule: never `var(--x)55`
   hex-alpha on a var — alpha only via color-mix. Data comes from
   GET /api/recipes (the standalone Express server); the tiny inline fallback
   set keeps the shell rendering when the API is unreachable.

   KG-authored: root carries data-kg-* attribution; children use kg-ich-*.
   Fonts: M PLUS Rounded 1c + Baloo 2, self-hosted from /fonts (offline PWA).
   ────────────────────────────────────────────────────────────────────────── */

// ─── Kawaii bento palette (from the approved style tile — used exactly) ──────
const RICE      = "#FFF6EA";  // warm rice-cream ground
const RICE2     = "#FDEEDC";
const CARD      = "#FFFDF9";
const INK       = "#5B4750";  // warm plum-brown — never pure black
const INK_SOFT  = "#9A8189";
const SAKURA    = "#FF9DB2";  // primary
const SAKURA_DP = "#F26D8B";
const MATCHA    = "#93CFA0";  // secondary
const MATCHA_DP = "#5FAE77";
// The accent is matcha since 02DEC26 (Steven: "too much pink"). Sakura/azuki stay for the mascots,
// the meat tag, delete buttons and errors — a touch of pink, not the whole interface.
const QUICK_MIN   = 30;         // the library's "≤ 30′" quick-dish filter (minutes, stated totalTime)
const ACCENT      = "#74BE89";  // fills: buttons, active tabs, chips
const ACCENT_DP   = "#3F8F5A";  // text + icons on cream
const ACCENT_DEEP = "#4E9E68";  // gradient end
const TAMAGO    = "#FFCE63";
const RAMUNE    = "#8FD3DE";  // passive / cool
const RAMUNE_DP = "#3F9AA6";
const AZUKI     = "#D65B78";  // deep pop
const LINE      = "#F0DFCD";
const BLUSH     = "#FFC2CE";
const LACQUER   = "#4B3B42";  // bento tray

const SHADOW_SOFT = "0 6px 18px rgba(206,150,116,.20), 0 2px 6px rgba(206,150,116,.12)";
const SHADOW_LIFT = "0 14px 34px rgba(206,150,116,.26)";
const R_LG = 26, R_MD = 18, R_SM = 12, R_PILL = 999;

const F_ROUND   = "'M PLUS Rounded 1c','Baloo 2',ui-rounded,'Segoe UI',system-ui,sans-serif";
const F_DISPLAY = "'Baloo 2','M PLUS Rounded 1c',ui-rounded,system-ui,sans-serif";

// The week is 7 DAY SLOTS (MON–SUN), each empty or one dish with its own
// servings — see src/lib/plan.js. A day can also eat an earlier day's
// leftovers ("cook once, eat twice"); Surprise me does that TUE → WED.
const MAX_DINNERS = DAYS;

// "Not cooked lately" — Surprise me skips what was eaten in this many days.
const RECENT_DAYS = 14;

// ONE JS breakpoint — the single place a width lives. Desktop CSS keys off the
// .kg-ich-desk / .kg-ich--wide classes this sets, never off a second number.
const WIDE_MQ = "(min-width: 1100px)";

// Fresh zones — the lines you buy for a specific day (veg, meat, fish, chicken).
// The Checking view shows the "needed on" dates only here; pantry lines don't
// care which evening they are for.
const FRESH_ZONES = new Set(["groente-fruit", "charcuterie", "beenhouwerij", "vis"]);

// Cuisine → food-tile glyph + PASTEL gradient. Self-contained (no external
// images) so the surface renders identically offline on the box. The KEYS match
// the corpus' own `cuisine` values (recipe data, so Dutch) — they are lookup
// keys, not interface copy; the tile shows only its drawn icon (src/icons.jsx).
const CUISINE = {
  "Midden-Oosters": { icon: "wrap",  a: "#FFE7C2", b: "#FFD3DE" },
  "Italiaans":      { icon: "pasta",  a: "#FFE1CC", b: "#FFC7D0" },
  "Vis":            { icon: "fish",  a: "#D9F0F6", b: "#C7E7F2" },
  "Amerikaans":     { icon: "burger",  a: "#FFE9C4", b: "#FFD9AE" },
  "Indiaas":        { icon: "curry",  a: "#FFE6B0", b: "#FFCE8A" },
  "Vegetarisch":    { icon: "salad",  a: "#E4F3D9", b: "#CBEBD2" },
};
const cuisineOf = c => CUISINE[c] || { icon: "plate", a: "#FFE7C2", b: "#FFD3DE" };

// ─── Main-ingredient category ───────────────────────────────────────────────
// The HelloFresh-scraped corpus has no reliable protein field (cuisine is often
// "0", tags are generic "Hoofdgerecht"), so the category is DERIVED from the
// title + ingredient names by keyword. One recipe → exactly one bucket.
//
// The trap: "Plantaardige kip" / "veggie gehakt" contain meat words but are veg.
// Guard 1 — a plant marker in the TITLE forces veg regardless of protein words
// (HelloFresh always names the veggie variant in the title). Guard 2 — a plant-
// based INGREDIENT name is dropped before the meat/fish scan.
const PLANT_RE = /(plantaardig\w*|vegg?ie|vegetarisch\w*|vegan|\bvega\b)/;

// NB: no bare 3-letter English tokens like "cod"/"hake" — they collide as
// substrings ("balsamicodressing" → "cod"). Dutch names (kabeljauw/heek) cover them.
const FISH_KW = [
  "vis", "zalm", "salmon", "tonijn", "tuna", "garnaal", "garnalen", "shrimp", "prawn",
  "scampi", "kabeljauw", "pangasius", "bream", "brasem", "dorade", "forel", "trout",
  "makreel", "mackerel", "haring", "herring", "sardine", "ansjovis", "anchov", "mossel",
  "mussel", "inktvis", "calamari", "squid", "octopus", "schol", "tilapia",
  "pollock", "koolvis", "wijting", "heek", "zeewolf", "zeebaars",
  "seabass", "victoriabaars", "krab", "kreeft", "lobster", "surimi", "vissticks",
  "lekkerbek", "kibbeling", "paling", "tong", "snoekbaars", "roodbaars",
];
const CHICKEN_KW = [
  "kip", "chicken", "kalkoen", "turkey", "poulet", "gevogelte", "drumstick", "poussin",
];
const MEAT_KW = [
  "rund", "runder", "beef", "biefstuk", "steak", "varken", "pork", "spek", "bacon", "worst",
  "sausage", "chorizo", "salami", "ham", "gehakt", "mince", "gyros", "shoarma", "shawarma",
  "lams", "lamb", "kalfs", "veal", "eend", "duck", "merguez", "spareribs", "ribs", "pancetta",
  "prosciutto", "coppa", "ossenhaas", "entrecote", "ribeye", "rib-eye", "sucade", "procureur",
  "draadjesvlees", "hamburger", "cheeseburger", "kapsalon",
];

// Returns 'fish' | 'chicken' | 'meat' | 'veg'. Fish wins over poultry wins over
// red/other meat (so a kip+spek dish reads as Kip); no animal protein → veg.
function categoryOf(r) {
  const title = (r.title || "").toLowerCase();
  if (PLANT_RE.test(title)) return "veg"; // explicit plant-based variant
  const ingNames = (r.ingredients || [])
    .map(i => (i.name || "").toLowerCase())
    .filter(n => !PLANT_RE.test(n)); // drop plant-based ingredients (fake kip/gehakt)
  // Strip stock/sauce mentions — chicken/beef/fish STOCK (bouillon) and fish sauce
  // are seasonings, not the dish's protein (else every chorizo/veg dish with
  // "kippenbouillon" reads as Kip). Then scan the remaining text.
  const hay = (title + " " + ingNames.join(" "))
    .replace(/\w*bouillon\w*|\w*fond\b|vissaus|fish sauce/g, " ");
  const has = arr => arr.some(k => hay.includes(k));
  if (has(FISH_KW)) return "fish";
  if (has(CHICKEN_KW)) return "chicken";
  if (has(MEAT_KW)) return "meat";
  return "veg";
}

// ─── Secondary-ingredient (starch) categories ───────────────────────────────
// Same derivation as the protein above, but for the CARB base: rice, potatoes,
// pasta, noodles, bread/wraps, couscous/grains. A dish can carry SEVERAL (a
// burger with fries is bread + potatoes; a curry with rice is rice only), so
// this returns an ARRAY and the filter matches membership, not equality.
//
// Same trap as bouillon for protein: "wokpasta"/"currypasta" is a seasoning
// paste, not pasta — stripped before the scan so a noodle dish with a curry
// paste still reads as noodles, not pasta.
const PASTE_RE = /\b(wok|curry|tomaten|tomaat|chipotle|miso|pinda|gochujang|tahin|sambal|ansjovis|knoflook|gember|olijf|sesam|kerrie|kruiden|rode|groene|char siu)[-\s]*pasta\b/g;
const STARCH_KW = [
  ["rice",     /rijst(?!noedel|mie)|risotto|basmati|jasmijn|zilvervlies|paella|\bnasi\b|fried rice/],
  ["potatoes", /aardappel|patat|patatjes|friet|frietjes|krieltjes|zoete aardappel|gnocchi|stamppot|puree/],
  ["pasta",    /pasta|spaghetti|penne|fusilli|linguine|macaroni|pappardelle|lasagne|tagliatelle|ravioli|tortellini|tortelloni|mafaldine|rigatoni|cannelloni|orzo|gigli|farfalle|orecchiette|mac ?[&] ?cheese|mac and cheese/],
  ["noodles",  /noedel|mihoen|bami|ramen|udon|soba|vermicelli|lo mein|rijstnoedel|glasnoedel|eiernoedel|\bmie\b/],
  ["bread",    /brood|bun|bao|burgerbroodje|ciabatta|pita|naan|wrap|tortilla|taco|baguette|focaccia|platbrood|flatbread|croissant|burger|sandwich|toast|pizza|empanada|quiche|\bdeeg\b/],
  ["grains",   /couscous|parelcouscous|bulgur|quinoa|\bgort\b|gerst|boekweit|havermout|haver|freekeh|griesmeel|polenta|tarwe|spelt/],
];
// Returns a subset of ['rice','potatoes','pasta','noodles','bread','grains'].
function starchOf(r) {
  const hay = ((r.title || "") + " " + (r.ingredients || []).map(i => i.name || "").join(" "))
    .toLowerCase().replace(PASTE_RE, " ");
  return STARCH_KW.filter(([, re]) => re.test(hay)).map(([k]) => k);
}

// Main-category filter chips. "all" = no filter.
const CATEGORY_FILTERS = [
  { key: "all",     label: "All",     emoji: "" },
  { key: "meat",    label: "Meat",    icon: "meat" },
  { key: "chicken", label: "Chicken", icon: "chicken" },
  { key: "fish",    label: "Fish",    icon: "fish" },
  { key: "veg",     label: "Veggie",  icon: "leaf" },
];

// Secondary (starch) filter chips — text-only; the food-glyph row above is the
// visual anchor for these.
const STARCH_FILTERS = [
  { key: "all",      label: "All" },
  { key: "rice",     label: "Rice" },
  { key: "potatoes", label: "Potatoes" },
  { key: "pasta",    label: "Pasta" },
  { key: "noodles",  label: "Noodles" },
  { key: "bread",    label: "Bread" },
  { key: "grains",   label: "Grains" },
];

// ─── Theme-aware ground tokens ──────────────────────────────────────────────
// The kawaii brand stays: cards, chips and accents are fixed pastel islands
// that are self-consistent (cream bg + plum ink) in either theme. Only the
// page GROUND and the text sitting DIRECTLY on it follow the KG veil tokens,
// so the surface stays legible on graphite (dim) and washi (light). NB hard
// rule: never `var(--x)55` hex-alpha on a var — alpha only via color-mix.
const G_BG    = `var(--kg-bg-page, ${RICE})`;
const G_TEXT  = `var(--kg-text-body, ${INK})`;
const G_MUTED = `var(--kg-text-muted, ${INK_SOFT})`;
const G_LINE  = `var(--kg-border, ${LINE})`;
const G_DOTS  = `color-mix(in srgb, var(--kg-border, ${LINE}) 60%, transparent)`;

// ─── Week helpers — tonight-hero + 7-day week-menu rail ─────────────────────
const DAY_ABBR = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const DAY_FULL = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const MON_ABBR = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
// offset 0 = this week, 1 = next week. `key` (local YYYY-MM-DD of the Monday)
// is what each week's plan is stored under.
function weekInfo(offset = 0, now = new Date()) {
  const todayIdx = (now.getDay() + 6) % 7; // Monday = 0
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - todayIdx + 7 * offset);
  now = monday; // ISO week number below is computed for the shown week
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
  const t = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); // ISO week via nearest Thursday
  const week = Math.ceil((((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000) + 1) / 7);
  const key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  return { todayIdx, days, week, key };
}
const fmtD = d => `${String(d.getDate()).padStart(2, "0")} ${MON_ABBR[d.getMonth()]}`;
// day/month — the "needed on" chip on a shopping line (7/12)
const fmtDM = d => `${d.getDate()}/${d.getMonth() + 1}`;
const EMPTY_PINS = Object.freeze({});
// Plan doc with `names` pinned to aisle `zoneId`. A pin that matches where the
// lexicon would put it anyway is dropped, so the map only holds real fixes.
// Drop-target id of the "+ New aisle" chip in the drag tray — never a real zone id.
const NEW_AISLE = "__new-aisle__";

function withPins(d, names, zoneId, store) {
  const next = { ...(d.aisles || {}) };
  for (const nm of names) {
    const k = normalize(nm);
    if (!k) continue;
    delete next[k];
    if (classify(nm, store) !== zoneId) next[k] = zoneId;
  }
  return { ...d, aisles: next };
}

// Protein-category meta for the week-menu day cards + protein-balance meter.
// Kawaii-mapped: meat=azuki, chicken=tamago, fish=ramune, veggie=matcha.
const CAT_META = {
  meat:    { label: "MEAT",    bar: AZUKI,  fg: AZUKI },
  chicken: { label: "CHICKEN", bar: TAMAGO, fg: "#C58A16" },
  fish:    { label: "FISH",    bar: RAMUNE, fg: RAMUNE_DP },
  veg:     { label: "VEGGIE",  bar: MATCHA, fg: MATCHA_DP },
};

// Section heading — drawn icon + label + fading rule + right-hand stamp, kawaii-skinned.
// `k` names an icon in src/icons.jsx (it used to be a kanji, which needs a CJK font).
// `onCard`: inside a cream card use fixed kawaii ink; on the themed page ground
// use KG tokens so both themes read.
function SecTag({ k, label, right, onCard = false }) {
  const muted = onCard ? INK_SOFT : G_MUTED;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "0 0 12px" }}>
      <span style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: "0.2em", textTransform: "uppercase", color: ACCENT_DP, whiteSpace: "nowrap",
        display: "inline-flex", alignItems: "center", gap: 7 }}>
        {k ? <Icon name={k} size={16} stroke={2} /> : null}{label}
      </span>
      <span aria-hidden="true" style={{ flex: 1, height: 2, borderRadius: 2, background: `linear-gradient(90deg, #CDEBD6, transparent)` }} />
      {right ? <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.12em", color: muted, whiteSpace: "nowrap" }}>{right}</span> : null}
    </div>
  );
}

// An icon inside a line of text (where an emoji used to sit): text-sized, with a small gap after it.
const I = ({ n, size = "1.15em", gap = "0.35em", ...rest }) =>
  <Icon name={n} size={size} stroke={2} style={{ marginRight: gap }} {...rest} />;

// The cuisine's drawn food icon on its pastel gradient — where the big food emoji sat.
function CuisineBadge({ cuisine, size = 44 }) {
  const cz = cuisineOf(cuisine);
  return (
    <span aria-hidden="true" style={{ width: size, height: size, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center",
      background: `linear-gradient(150deg, ${cz.a}, ${cz.b})`, color: INK, boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,.7)" }}>
      <Icon name={cz.icon} size={Math.round(size * 0.56)} stroke={1.8} style={{ verticalAlign: "middle" }} />
    </span>
  );
}

// Trim a scaled quantity to a clean display number (no trailing .00 / long floats).
function fmtQty(n) {
  if (n == null || isNaN(n)) return "";
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : String(r).replace(/\.?0+$/, "");
}

// One recipe line at a given servings count, as it reads on a card: scaled and
// unit-tidied ("200 gram" → "200 g", 1.5 stuk → "1½ stuk"). A line with no
// measurable amount ("naar smaak Peper en zout") reads "to taste", never "0".
function ingAmount(ing, scale) {
  const n = Number(ing?.qty);
  if (!Number.isFinite(n) || n <= 0) return "to taste";
  const b = toBase(n * scale, ing.unit);
  return b.unit === "g" || b.unit === "ml" ? fmtAmount(b.qty, b.unit) : fmtAmount(n * scale, ing.unit);
}
const scaleFor = (r, servings) => servings / (Number(r?.servings) || servings || 1);

// "12 NOV" from a YYYY-MM-DD.
function fmtISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? `${m[3]} ${MON_ABBR[Number(m[2]) - 1] || ""}` : "";
}

// Accent-insensitive lowercase, for search ("creme" finds "crème").
const fold = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Normalize steps to objects (back-compat: a legacy string step → active, no minutes).
function normSteps(steps) {
  return (steps || []).map(s =>
    typeof s === "string" ? { text: s, minutes: null, mode: "active" } : s
  );
}

// Cooking-mode timing. totalTime = wall-clock (accounts for parallel work),
// activeTime = hands-on. Falls back gracefully if a recipe lacks the new fields.
function cookTiming(r) {
  const steps = normSteps(r.steps);
  const stepSum = steps.reduce((a, s) => a + (Number(s.minutes) || 0), 0);
  const total = Number(r.totalTime) || Number(r.prepTime) || stepSum || 0;
  let active = r.activeTime;
  if (active == null)
    active = steps.filter(s => s.mode !== "passive").reduce((a, s) => a + (Number(s.minutes) || 0), 0);
  active = Math.min(Math.max(0, active), total);
  const passive = Math.max(0, total - active);
  const longestPassive = steps.filter(s => s.mode === "passive").sort((a, b) => (b.minutes || 0) - (a.minutes || 0))[0];
  // A recipe's own parallelTip is recipe DATA — shown verbatim in its own
  // language. Only the generated fallback below is interface copy.
  const tip =
    r.parallelTip ||
    (longestPassive
      ? `Smart: while "${longestPassive.text}" (${longestPassive.minutes}′) runs, get the other components ready.`
      : "");
  return { steps, total, active, passive, tip };
}

const API_GET = (p) => fetch(p).then(r => (r.ok ? r.json() : Promise.reject(r.status)));

// ─── Persistence — the plan must survive a reload in the aisle ──────────────
const LS = {
  plan:     "kg-ich-plan",     // legacy single-week plan (migrated into planDoc)
  plans:    "kg-ich-plans",    // legacy { "<monday>": [recipeId…] } (migrated into planDoc)
  servings: "kg-ich-servings", // legacy global servings (→ planDoc.servingsDefault)
  checked:  "kg-ich-checked",  // legacy ticks (dropped — keys changed with unit merging)
  planDoc:  "kg-ich-plandoc",  // offline mirror of the server's plan.json
  planDirty:"kg-ich-plandirty",// a plan change the server hasn't confirmed yet
  history:  "kg-ich-history",  // offline mirror of the cooked history
  timers:   "kg-ich-timers",   // running step timers in cook mode
  mode:     "kg-ich-mode",
  deskSide: "kg-ich-desk-side", // desktop-only: which job the side panel shows
  pantry:   "kg-ich-pantry",    // offline mirror of the server's pantry.json
  shopping: "kg-ich-shopping",  // offline mirror of the server's shopping.json
  quicklist:"kg-ich-quicklist", // offline mirror of the server's quicklist.json (one-off list)
  regulars: "kg-ich-regulars",  // offline mirror of the server's regulars.json
  cooked:   "kg-ich-cooked",    // week slots already drawn down from the pantry
  shopSpan: "kg-ich-shop-span", // which days the shop list covers (window / this / next / both)
};
function lsRead(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    const v = JSON.parse(raw);
    return v == null ? fallback : v;
  } catch { return fallback; }
}
function lsWrite(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }

// The four modes — each maps to one real job (couch / aisle / stove / shelf).
// Cook is no longer a tab: it is reached from the tonight shortcut, so the
// bottom-right slot belongs to the pantry.
const MODES = [
  { id: "plan",   icon: "plan",   label: "Plan" },
  { id: "lib",    icon: "book",   label: "Recipes" },
  { id: "shop",   icon: "basket", label: "Shop" },
  { id: "quick",  icon: "cart",   label: "Quick" },
];

// Grocery-line identity: normalized name + canonical unit (src/lib/shopping.js),
// the same key the pantry uses — also the tick key.
const keyOf = it => it.key || lineKey(it.name, it.unit);

// Manual shopping-list extras (toothpaste, coffee — nothing a recipe asked for)
// live in their own durable list. Identity uses the SAME key the recipe
// aggregation uses, so a hand-added line and a recipe line for the same thing
// collapse to one instead of sitting twice in the aisle.
const shopKey = (name, unit) => lineKey(name, unit);
function addShoppingLine(list, line) {
  const name = String(line?.name ?? "").trim();
  if (!name) return list;
  const unit = String(line?.unit ?? "").trim();
  const n = Number(line?.qty);
  const qty = line?.qty === "" || line?.qty == null || !Number.isFinite(n) || n <= 0 ? null : Math.round(n * 100) / 100;
  const key = shopKey(name, unit);
  const out = [...(list || [])];
  const i = out.findIndex(it => shopKey(it.name, it.unit) === key);
  if (i < 0) out.push({ name, unit, qty });
  else {
    const cur = out[i];
    // unmeasured on either side stays unmeasured — "some coffee" isn't made
    // numeric by adding another "some coffee". Two measured amounts add up in
    // the base unit (500 g + 1 kg = 1500 g).
    if (cur.qty == null || qty == null) out[i] = { name: cur.name, unit: cur.unit, qty: null };
    else {
      const a = toBase(cur.qty, cur.unit), b = toBase(qty, unit);
      out[i] = { name: cur.name, unit: a.unit, qty: Math.round((a.qty + b.qty) * 100) / 100 };
    }
  }
  return out;
}
function removeShoppingLine(list, name, unit) {
  const k = shopKey(name, unit);
  return (list || []).filter(it => shopKey(it.name, it.unit) !== k);
}

// Multi-word store names ("zure room", "rode ui") a dictated list must keep whole.
const SPOKEN_PHRASES = (() => {
  const out = new Set();
  const walk = o => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === "object") {
      if (Array.isArray(o.keywords)) for (const k of o.keywords) if (/\s/.test(k)) out.add(String(k).toLowerCase());
      Object.values(o).forEach(walk);
    }
  };
  walk(BASE_STORE);
  return out;
})();

// ─── Swipe-to-delete — a grocery line slides left to reveal a Delete button.
//     The row's own controls (grip drag, checkbox tap) keep working: the swipe
//     only starts on the row body — never on a checkbox/button/grip — and only
//     on a clearly horizontal drag. `bg` matches the card behind so the line
//     looks unchanged when closed. ─────────────────────────────────────────────
const SWIPE_W = 84;
function SwipeDelete({ onDelete, bg, ariaLabel, radius = 12, shadow, style, children }) {
  const [open, setOpen] = useState(false);
  const start = useRef(null);
  const down = e => {
    const el = e.target;
    if (el.closest && (el.closest("input") || el.closest("button") || el.closest("[role='button']") || el.closest(".kg-ich-grip"))) return;
    start.current = { x: e.clientX, y: e.clientY, pid: e.pointerId, open };
  };
  const move = e => {
    const s = start.current;
    if (!s || s.pid !== e.pointerId) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dy) > Math.abs(dx) || Math.abs(dx) < 10) return;
    if (dx < -28 && !s.open) { setOpen(true); s.open = true; s.x = e.clientX; }
    else if (dx > 28 && s.open) { setOpen(false); s.open = false; s.x = e.clientX; }
  };
  const up = e => { if (start.current && start.current.pid === e.pointerId) start.current = null; };
  return (
    <div style={{ position: "relative", overflow: "hidden", borderRadius: radius, boxShadow: shadow, ...style }}>
      {/* Hidden while closed: a row margin or the rounded-corner antialias used to let a
          red strip of this button show above/beside every line (26DEC26). */}
      <button type="button" className="kg-ich-btn" onClick={() => { setOpen(false); onDelete(); }}
        aria-label={ariaLabel} aria-hidden={!open} tabIndex={open ? 0 : -1}
        style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: SWIPE_W, margin: 0,
          border: "none", background: AZUKI, color: "#fff", fontSize: 13, fontWeight: 800,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: radius,
          opacity: open ? 1 : 0, transition: "opacity .16s ease", pointerEvents: open ? "auto" : "none" }}>
        <Icon name="close" size={16} stroke={2.6} />Delete
      </button>
      {/* flow-root: a child's margin stays inside the sliding row instead of collapsing through it */}
      <div style={{ position: "relative", display: "flow-root", background: bg, transform: open ? `translateX(-${SWIPE_W}px)` : "none",
        transition: "transform .16s ease", touchAction: "pan-y" }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClick={e => { if (open) { e.preventDefault(); setOpen(false); } }}>
        {children}
      </div>
    </div>
  );
}

// ─── Mascots — inline SVG sticker set (dot eyes, blush, smile). Each tied to
//     an app state; all self-contained, no external assets. ─────────────────
function Mascot({ type, size = 68, bob = true, style }) {
  const face = (
    <g>
      <ellipse cx="30" cy="41" rx="4" ry="5.4" fill={INK} />
      <ellipse cx="50" cy="41" rx="4" ry="5.4" fill={INK} />
      <ellipse cx="21.5" cy="48" rx="5" ry="3" fill={BLUSH} opacity="0.9" />
      <ellipse cx="58.5" cy="48" rx="5" ry="3" fill={BLUSH} opacity="0.9" />
      <path d="M35 47 Q40 52.5 45 47" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
    </g>
  );
  let body = null;
  if (type === "onigiri") {
    body = (
      <>
        <path d="M40 7 C25 7 14 26 11 46 C9 60 20 71 40 71 C60 71 71 60 69 46 C66 26 55 7 40 7 Z" fill="#fff" stroke={LINE} strokeWidth="1.5" />
        <path d="M24 55 h32 a5 5 0 0 1 5 5 v6 a5 5 0 0 1 -5 5 h-32 a5 5 0 0 1 -5 -5 v-6 a5 5 0 0 1 5 -5 Z" fill="#4B3B42" />
      </>
    );
  } else if (type === "cat") {
    body = (
      <>
        <path d="M19 24 L26 5 L39 21 Z" fill="#FFE0C7" />
        <path d="M61 24 L54 5 L41 21 Z" fill="#FFE0C7" />
        <path d="M23 20 L27 11 L33 20 Z" fill={BLUSH} opacity="0.7" />
        <path d="M57 20 L53 11 L47 20 Z" fill={BLUSH} opacity="0.7" />
        <circle cx="40" cy="45" r="30" fill="#FFE0C7" />
        <circle cx="40" cy="45.5" r="1.7" fill={SAKURA_DP} />
        <path d="M6 42 H19 M6 49 H19" stroke={INK_SOFT} strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
        <path d="M74 42 H61 M74 49 H61" stroke={INK_SOFT} strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
      </>
    );
  } else if (type === "tamago") {
    body = (
      <>
        <path d="M40 12 C24 12 14 30 14 46 C14 62 26 70 40 70 C54 70 66 62 66 46 C66 30 56 12 40 12 Z" fill="#fff" stroke={LINE} strokeWidth="1.5" />
        <circle cx="40" cy="46" r="15" fill={TAMAGO} />
        <circle cx="35" cy="41" r="4" fill="#FFE08A" />
      </>
    );
  } else if (type === "matcha") {
    body = (
      <>
        <path d="M17 22 h46 a15 15 0 0 1 15 15 v14 a15 15 0 0 1 -15 15 h-46 a15 15 0 0 1 -15 -15 v-14 a15 15 0 0 1 15 -15 Z" fill={MATCHA} />
        <rect x="21" y="26" width="38" height="10" rx="5" fill="#DFF3E2" />
      </>
    );
  } else if (type === "panda") {
    // self-contained: draws its own eyes/nose/mouth, so the shared dot-face is skipped below
    body = (
      <>
        {/* ears */}
        <circle cx="22" cy="22" r="11" fill="#40353C" />
        <circle cx="58" cy="22" r="11" fill="#40353C" />
        <circle cx="22" cy="22" r="5" fill={BLUSH} />
        <circle cx="58" cy="22" r="5" fill={BLUSH} />
        {/* face */}
        <circle cx="40" cy="44" r="30" fill="#fff" stroke={LINE} strokeWidth="1.5" />
        {/* eye patches */}
        <ellipse cx="31" cy="42" rx="8.5" ry="11" fill="#40353C" transform="rotate(-18 31 42)" />
        <ellipse cx="49" cy="42" rx="8.5" ry="11" fill="#40353C" transform="rotate(18 49 42)" />
        {/* eyes */}
        <circle cx="32" cy="44" r="3.4" fill="#fff" />
        <circle cx="48" cy="44" r="3.4" fill="#fff" />
        <circle cx="32.6" cy="45" r="1.9" fill={INK} />
        <circle cx="47.4" cy="45" r="1.9" fill={INK} />
        {/* cheek blush */}
        <ellipse cx="19" cy="52" rx="5" ry="3" fill={BLUSH} opacity="0.9" />
        <ellipse cx="61" cy="52" rx="5" ry="3" fill={BLUSH} opacity="0.9" />
        {/* nose + mouth */}
        <ellipse cx="40" cy="52" rx="3" ry="2" fill={INK} />
        <path d="M40 54 v3 M40 57 q-4 3 -7 1 M40 57 q4 3 7 1" stroke={INK} strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </>
    );
  }
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden="true"
      className={bob ? "kg-ich-bob" : undefined}
      style={{ filter: "drop-shadow(0 4px 6px rgba(206,150,116,.25))", ...style }}>
      {body}
      {type === "panda" ? null : face}
    </svg>
  );
}

// The scout's paw print — trail markers + the "aisle complete" stamp.
function Paw({ size = 16, color = ACCENT_DP, style, className }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" className={className} style={style}>
      <circle cx="5.6" cy="9.4" r="2.6" fill={color} />
      <circle cx="12"  cy="6.6" r="2.9" fill={color} />
      <circle cx="18.4" cy="9.4" r="2.6" fill={color} />
      <path d="M12 11.2 C8.3 11.2 5.6 14 5.6 16.6 C5.6 18.9 7.4 20.4 9.4 19.9 C10.4 19.65 11.2 19.4 12 19.4 C12.8 19.4 13.6 19.65 14.6 19.9 C16.6 20.4 18.4 18.9 18.4 16.6 C18.4 14 15.7 11.2 12 11.2 Z" fill={color} />
    </svg>
  );
}

// Bento-cell meter — 5 lacquer compartments filling with sakura as diners land.
function BentoMeter({ filled, total = MAX_DINNERS, cell = 20 }) {
  return (
    <div role="img" aria-label={`${filled} of ${total} dinners planned`}
      style={{ display: "flex", gap: 5, padding: 5, background: LACQUER, borderRadius: 10 }}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} style={{ width: cell, height: cell, borderRadius: 6,
          background: i < filled ? ACCENT : "#5C4A52",
          boxShadow: i < filled ? "inset 0 -3px 0 rgba(0,0,0,.12)" : "inset 0 2px 3px rgba(0,0,0,.28)",
          transition: "background .25s ease" }} />
      ))}
    </div>
  );
}

// Round an edited / rescaled quantity to something a person would type:
// whole numbers from 10 up, two decimals below (0.25 stays 0.25, 187.5 → 188).
function roundQty(n) {
  if (!Number.isFinite(n)) return n;
  return n >= 10 ? Math.round(n) : Math.round(n * 100) / 100;
}

// [− n +] — the one servings control (household default, a day, the editor).
function Stepper({ value, min = 1, max = 99, onChange, label = "value", size = 34 }) {
  const btn = (dis) => ({ width: size, height: size, borderRadius: "50%", border: "none", padding: 0,
    background: dis ? "#F3E6D6" : "#EEF8F0", color: dis ? "#C7A98F" : ACCENT_DP,
    fontSize: Math.round(size * 0.55), fontWeight: 800, lineHeight: 1, cursor: dis ? "not-allowed" : "pointer" });
  return (
    <div role="group" aria-label={label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button type="button" className="kg-ich-btn" disabled={value <= min} aria-label={`fewer ${label}`}
        onClick={() => onChange(Math.max(min, value - 1))} style={btn(value <= min)}>−</button>
      <span aria-live="polite" style={{ minWidth: "2ch", textAlign: "center", fontSize: 15.5, fontWeight: 800, color: INK,
        fontVariantNumeric: "tabular-nums" }}>{value}</span>
      <button type="button" className="kg-ich-btn" disabled={value >= max} aria-label={`more ${label}`}
        onClick={() => onChange(Math.min(max, value + 1))} style={btn(value >= max)}>+</button>
    </div>
  );
}

// Keep the screen on while cooking (Screen Wake Lock API). On by default in
// cook mode; the browser drops the lock when the tab hides, so it is taken
// again on return. Browsers without the API just don't show the toggle.
function WakeToggle({ active }) {
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;
  const [want, setWant] = useState(true);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!supported || !active || !want) return undefined;
    let lock = null, gone = false;
    const take = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
        if (gone) { lock.release().catch(() => {}); return; }
        setHeld(true);
        lock.addEventListener("release", () => setHeld(false));
      } catch { setHeld(false); }
    };
    const onVis = () => { if (document.visibilityState === "visible") take(); };
    take();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", onVis);
      if (lock) lock.release().catch(() => {});
      setHeld(false);
    };
  }, [supported, active, want]);
  if (!supported) return null;
  return (
    <button type="button" className="kg-ich-btn" onClick={() => setWant(w => !w)} aria-pressed={want}
      title={want ? "The screen stays on while you cook — tap to allow sleep" : "Tap to keep the screen on"}
      style={{ background: want ? "#FFF5DE" : "#fff", border: `2px solid ${want ? TAMAGO : LINE}`, borderRadius: R_PILL,
        color: want ? "#A87410" : INK_SOFT, fontSize: 12.5, fontWeight: 800, minHeight: 40, padding: "8px 14px",
        display: "inline-flex", alignItems: "center", gap: 6 }}>
      <Icon name={want ? "sun" : "moon"} size={16} stroke={2} />
      {want ? (held ? "Screen stays on" : "Screen on…") : "Screen may sleep"}
    </button>
  );
}

// A short kitchen beep + buzz when a step timer runs out (no audio files).
function ring() {
  try { if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]); } catch {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    [0, 0.35, 0.7].forEach(t => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.type = "sine";
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.28);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1500);
  } catch {}
}

const fmtClock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// The method, one step per row: tap the text to tick it off, tap the timer to start a
// countdown of the step's minutes. Ticks and running timers survive a reload
// or a locked phone (stored per recipe in localStorage, end time not tick count).
function CookSteps({ steps, runKey }) {
  const [st, setSt] = useState(() => {
    const all = lsRead(LS.timers, {});
    const mine = all && typeof all === "object" ? all[runKey] : null;
    return { done: Array.isArray(mine?.done) ? mine.done : [], ends: mine?.ends && typeof mine.ends === "object" ? mine.ends : {} };
  });
  const [now, setNow] = useState(() => Date.now());
  const rung = useRef(new Set());
  const persist = (next) => {
    const all = lsRead(LS.timers, {});
    const base = all && typeof all === "object" ? all : {};
    // keep only this recipe + anything touched in the last day
    const kept = {};
    for (const [k, v] of Object.entries(base)) if (k !== runKey && v && v.at > Date.now() - 86400000) kept[k] = v;
    if (next.done.length || Object.keys(next.ends).length) kept[runKey] = { ...next, at: Date.now() };
    lsWrite(LS.timers, kept);
  };
  const update = (fn) => setSt(prev => { const n = fn(prev); persist(n); return n; });
  const running = Object.keys(st.ends).length > 0;
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);
  useEffect(() => {
    for (const [i, end] of Object.entries(st.ends)) {
      if (end <= now && !rung.current.has(`${i}:${end}`)) { rung.current.add(`${i}:${end}`); ring(); }
    }
  }, [now, st.ends]);
  const toggleDone = (i) => update(p => ({ ...p, done: p.done.includes(i) ? p.done.filter(x => x !== i) : [...p.done, i] }));
  const toggleTimer = (i, min) => update(p => {
    const ends = { ...p.ends };
    if (ends[i]) delete ends[i]; else ends[i] = Date.now() + min * 60000;
    return { ...p, ends };
  });
  return (
    <div>
      {steps.map((s, i) => {
        const done = st.done.includes(i);
        const end = st.ends[i];
        const left = end ? end - now : null;
        const over = left != null && left <= 0;
        const min = Number(s.minutes) || 0;
        return (
          <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "11px 0",
            borderBottom: i < steps.length - 1 ? `1px solid ${LINE}` : "none", opacity: done ? 0.5 : 1 }}>
            <button type="button" className="kg-ich-btn" onClick={() => toggleDone(i)} aria-pressed={done}
              aria-label={done ? `Step ${i + 1} done — tap to undo` : `Mark step ${i + 1} done`}
              style={{ flexShrink: 0, width: 30, height: 30, borderRadius: "50%", border: "none", padding: 0,
                background: done ? MATCHA : s.mode === "passive" ? RAMUNE : ACCENT, color: "#fff",
                fontSize: 13.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>
              {done ? <Icon name="check" size={16} stroke={2.6} style={{ verticalAlign: "middle" }} /> : i + 1}
            </button>
            <div onClick={() => toggleDone(i)} style={{ flex: 1, minWidth: 0, cursor: "pointer" }}>
              <div style={{ fontSize: 14.5, lineHeight: 1.6, color: INK, textDecoration: done ? "line-through" : "none" }}>{s.text}</div>
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.14em", marginTop: 3,
                color: s.mode === "passive" ? RAMUNE_DP : ACCENT_DP }}>
                {s.mode === "passive" ? "WAITING" : "ACTIVE"}{min ? ` · ${min}′` : ""}
              </div>
            </div>
            {min > 0 && !done && (
              <button type="button" className="kg-ich-btn" onClick={() => toggleTimer(i, min)}
                aria-label={end ? `Stop the timer of step ${i + 1}` : `Start a ${min} minute timer for step ${i + 1}`}
                style={{ flexShrink: 0, minWidth: 64, minHeight: 38, borderRadius: R_PILL, padding: "6px 10px",
                  border: end ? "none" : `2px solid ${LINE}`,
                  background: over ? AZUKI : end ? RAMUNE_DP : "#fff", color: end ? "#fff" : INK_SOFT,
                  fontSize: 13, fontWeight: 800, fontVariantNumeric: "tabular-nums",
                  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5,
                  animation: over ? "ichPop .6s ease infinite alternate" : "none" }}>
                <Icon name={over ? "alarm" : "timer"} size={15} stroke={2.1} />
                {end ? (over ? "Done" : fmtClock(left)) : `${min}′`}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Offline fallback — a tiny subset so the surface is never blank if the API is
// unreachable. The full corpus is served by GET /api/recipes.
const FALLBACK_RECIPES = [
  { id: "fb-bolognese", source: "own", title: "Spaghetti Bolognese", subtitle: "Klassieke rundersaus met Parmigiano",
    servings: 2, cuisine: "Italiaans", prepTime: 30, totalTime: 30, activeTime: 16, tags: ["pasta", "rund"], image: "",
    parallelTip: "Terwijl de saus pruttelt, kook je de spaghetti beetgaar.",
    ingredients: [
      { name: "Spaghetti", qty: 180, unit: "g" }, { name: "Rundergehakt", qty: 250, unit: "g" },
      { name: "Passata", qty: 400, unit: "g" }, { name: "Ui", qty: 1, unit: "stuk" },
      { name: "Knoflook", qty: 2, unit: "tenen" }, { name: "Parmigiano Reggiano", qty: 25, unit: "g" },
    ],
    steps: [
      { text: "Snipper de ui en knoflook.", minutes: 5, mode: "active" },
      { text: "Kook de spaghetti beetgaar.", minutes: 10, mode: "passive" },
      { text: "Bak ui, knoflook en gehakt rul.", minutes: 7, mode: "active" },
      { text: "Voeg passata toe en laat pruttelen.", minutes: 12, mode: "passive" },
      { text: "Serveer met Parmigiano.", minutes: 3, mode: "active" },
    ] },
  { id: "fb-halloumi", source: "own", title: "Halloumi Buddha Bowl", subtitle: "Quinoa, geroosterde groenten en tahindressing",
    servings: 2, cuisine: "Vegetarisch", prepTime: 30, totalTime: 30, activeTime: 17, tags: ["vega", "bowl"], image: "",
    parallelTip: "Terwijl de groenten roosteren, maak je de tahindressing.",
    ingredients: [
      { name: "Halloumi", qty: 225, unit: "g" }, { name: "Quinoa", qty: 150, unit: "g" },
      { name: "Courgette", qty: 1, unit: "stuk" }, { name: "Rode paprika", qty: 1, unit: "stuk" },
      { name: "Tahin", qty: 2, unit: "el" }, { name: "Knoflook", qty: 1, unit: "teen" },
    ],
    steps: [
      { text: "Kook de quinoa gaar.", minutes: 12, mode: "passive" },
      { text: "Snijd en meng de groenten met olie.", minutes: 7, mode: "active" },
      { text: "Rooster courgette en paprika.", minutes: 20, mode: "passive" },
      { text: "Maak een tahindressing.", minutes: 4, mode: "active" },
      { text: "Bak de halloumi en serveer op de bowl.", minutes: 6, mode: "active" },
    ] },
];

export default function IchikawaSurface({ onExit, embedded = false }) {
  const [recipes, setRecipes] = useState([]);
  const [source, setSource]   = useState("");   // 'corpus' | 'seed' | 'empty' | 'offline'
  const [loaded, setLoaded]   = useState(false);

  // ── Persisted state (kg-ich-*) — mode, weekplan, porties, checklist ticks.
  // Defensive parses: a corrupt/legacy value falls back instead of crashing.
  const [mode, setMode] = useState(() => {
    const m = lsRead(LS.mode, "plan");
    return MODES.some(x => x.id === m) ? m : "plan";
  });
  // Two weeks are plannable: this week (cook from) and next week (shop for on
  // Sunday). Each week is 7 day slots under its Monday key (src/lib/plan.js).
  const thisWk = useMemo(() => weekInfo(0), []);
  const nextWk = useMemo(() => weekInfo(1), []);
  useEffect(() => { lsWrite(LS.mode, mode); }, [mode]);

  // ── The plan document — server-owned (data/plan.json) so the phone and the
  // laptop plan the SAME week, with a localStorage mirror for the aisle with no
  // signal. Holds both weeks' day slots, the household servings default, the
  // shop ticks and "need it anyway" keys per week, and the cooked flags.
  //
  // First boot on this model lifts the old per-device plan (a dense id list per
  // week, one global servings number) into day slots and pushes it up when the
  // server has nothing yet.
  const legacyRef = useRef(false);
  const [planDoc, setPlanDoc] = useState(() => {
    const mirror = lsRead(LS.planDoc, null);
    if (mirror && typeof mirror === "object") return sanitizePlanDoc(mirror, todayISO());
    legacyRef.current = true;
    const sd = Number(lsRead(LS.servings, DEFAULT_SERVINGS));
    const servingsDefault = Number.isFinite(sd) && sd >= 1 ? Math.round(sd) : DEFAULT_SERVINGS;
    let legacy = lsRead(LS.plans, null);
    if (!legacy || typeof legacy !== "object" || Array.isArray(legacy)) {
      const one = lsRead(LS.plan, []);
      legacy = Array.isArray(one) && one.length ? { [thisWk.key]: one } : {};
    }
    const cookedOld = lsRead(LS.cooked, []);
    const cooked = {};
    for (const k of Array.isArray(cookedOld) ? cookedOld : []) if (typeof k === "string") cooked[k] = {};
    return sanitizePlanDoc({ servingsDefault, weeks: migrateLegacyPlans(legacy, servingsDefault), cooked }, todayISO());
  });
  const planRef = useRef(planDoc);
  const [planErr, setPlanErr] = useState(null);
  // Every local change bumps the sequence; only the push carrying the LATEST
  // change clears the dirty flag, so a slow early PUT can't mark a newer
  // unsynced change as saved.
  const planSeq = useRef(0);
  const pushTimer = useRef(null);
  const pushPlan = useCallback(() => {
    clearTimeout(pushTimer.current);
    pushTimer.current = setTimeout(() => {
      const seq = planSeq.current;
      const doc = planRef.current;
      fetch("/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) })
        .then(r => {
          if (!r.ok) throw new Error(String(r.status));
          if (seq === planSeq.current) lsWrite(LS.planDirty, false);
          setPlanErr(null);
        })
        .catch(() => {
          setPlanErr("Plan saved on this device — the server didn't answer.");
          setTimeout(() => setPlanErr(null), 3500);
        });
    }, 350); // a burst of taps (servings ±, ticks) goes up as one write
  }, []);
  // The ONE way to change the plan: computes from the ref (never a stale
  // render closure), mirrors locally, marks dirty, schedules the push.
  const savePlan = useCallback(fn => {
    const next = sanitizePlanDoc(fn(planRef.current), todayISO());
    planRef.current = next;
    planSeq.current += 1;
    setPlanDoc(next);
    lsWrite(LS.planDoc, next);
    lsWrite(LS.planDirty, true);
    pushPlan();
  }, [pushPlan]);
  // Pull: server wins — unless this device holds a change the server never
  // confirmed (then that change goes up instead of being overwritten).
  const pullPlan = useCallback(() => {
    return API_GET("/api/plan").then(d => {
      const local = planRef.current;
      const hasDays = doc => Object.values(doc?.weeks || {}).some(w => Array.isArray(w) && w.some(Boolean));
      if (lsRead(LS.planDirty, false) || (legacyRef.current && !hasDays(d) && hasDays(local))) {
        legacyRef.current = false;
        planSeq.current += 1;
        lsWrite(LS.planDirty, true);
        pushPlan();
        return;
      }
      legacyRef.current = false;
      const next = sanitizePlanDoc(d, todayISO());
      planRef.current = next;
      setPlanDoc(next);
      lsWrite(LS.planDoc, next);
    }).catch(() => {}); // offline: keep the mirror
  }, [pushPlan]);

  // Sunday is shopping day for next week — open there; any other day, this week.
  const [weekOffset, setWeekOffset] = useState(() => (thisWk.todayIdx === 6 ? 1 : 0));
  const viewWk = weekOffset === 1 ? nextWk : thisWk;
  const servingsDefault = planDoc.servingsDefault || DEFAULT_SERVINGS;
  const week = useMemo(() => sanitizeWeek(planDoc.weeks[viewWk.key], servingsDefault), [planDoc, viewWk.key, servingsDefault]);
  const thisWeek = useMemo(() => sanitizeWeek(planDoc.weeks[thisWk.key], servingsDefault), [planDoc, thisWk.key, servingsDefault]);
  const weekCooks = useMemo(() => cookServings(week), [week]);
  const thisCooks = useMemo(() => cookServings(thisWeek), [thisWeek]);
  const plannedCount = week.filter(Boolean).length;
  // Change one week's slots (defaults to the viewed week).
  const updateWeek = useCallback((fn, key = viewWk.key) => {
    savePlan(d => ({ ...d, weeks: { ...d.weeks, [key]: fn(sanitizeWeek(d.weeks[key], d.servingsDefault)) } }));
  }, [savePlan, viewWk.key]);
  const setServingsDefault = useCallback(n => {
    savePlan(d => ({ ...d, servingsDefault: Math.max(1, Math.min(MAX_SERVINGS, n)) }));
  }, [savePlan]);
  // ── Which days the SHOP list covers — its own choice, apart from the plan's
  // week switch. The old Sat→Fri "window" is gone — the list now defaults to
  // This week and switches to Next / Both (src/lib/plan.js shopSpanDays).
  const [shopSpan, setShopSpan] = useState(() => {
    const v = lsRead(LS.shopSpan, "this");
    return v === "window" ? "this" : SHOP_SPANS.includes(v) ? v : "this";
  });
  useEffect(() => { lsWrite(LS.shopSpan, shopSpan); }, [shopSpan]);
  const nextWeek = useMemo(() => sanitizeWeek(planDoc.weeks[nextWk.key], servingsDefault), [planDoc, nextWk.key, servingsDefault]);
  // the span's calendar dates (the "needed on" chip) and the key its ticks live under
  const spanDates = useMemo(() => shopSpanDays(shopSpan).map(({ week: w, day }) => (w ? nextWk : thisWk).days[day]), [shopSpan, thisWk, nextWk]);
  const shopKeyNow = useMemo(() => {
    const sat = thisWk.days[5];
    const satKey = `${sat.getFullYear()}-${String(sat.getMonth() + 1).padStart(2, "0")}-${String(sat.getDate()).padStart(2, "0")}`;
    return shopListKey(shopSpan, thisWk.key, nextWk.key, satKey);
  }, [shopSpan, thisWk, nextWk]);
  // how the list names itself (share title): "week 50", "weeks 49–50"
  const spanLabel = shopSpan === "both"
    ? `weeks ${thisWk.week}–${nextWk.week}`
    : `week ${(shopSpan === "next" ? nextWk : thisWk).week}`;
  // Shop ticks + "need it anyway" keys are per SHOPPING LIST (span), so last
  // week's ticks never pre-tick this week's identical line.
  const aisleChecked = useMemo(() => new Set(planDoc.checked[shopKeyNow] || []), [planDoc, shopKeyNow]);
  const setAisleChecked = useCallback(upd => {
    savePlan(d => {
      const cur = new Set(d.checked[shopKeyNow] || []);
      const next = typeof upd === "function" ? upd(cur) : upd;
      return { ...d, checked: { ...d.checked, [shopKeyNow]: [...next] } };
    });
  }, [savePlan, shopKeyNow]);
  const forcedKeys = useMemo(() => new Set(planDoc.forced[shopKeyNow] || []), [planDoc, shopKeyNow]);
  const toggleForced = useCallback(key => {
    savePlan(d => {
      const cur = new Set(d.forced[shopKeyNow] || []);
      cur.has(key) ? cur.delete(key) : cur.add(key);
      return { ...d, forced: { ...d.forced, [shopKeyNow]: [...cur] } };
    });
  }, [savePlan, shopKeyNow]);
  // Swipe-deleted lines, per shopping list. Recipe-derived lines are hidden here
  // (the recipe still stands); manual extras are removed outright instead.
  const hiddenKeys = useMemo(() => new Set(planDoc.hidden[shopKeyNow] || []), [planDoc, shopKeyNow]);
  const hideLine = useCallback(key => {
    savePlan(d => {
      const cur = new Set(d.hidden[shopKeyNow] || []);
      cur.add(key);
      return { ...d, hidden: { ...d.hidden, [shopKeyNow]: [...cur] } };
    });
  }, [savePlan, shopKeyNow]);
  // Aisle pins — "this item lives in THAT aisle", set by dragging a line to
  // another aisle or adding it with an aisle's own +. Not per week: synced in the
  // plan doc and kept for every future list. A pin that matches where the
  // lexicon would put it anyway is dropped, so the map only holds real fixes.
  const aislePins = planDoc.aisles || EMPTY_PINS;
  // The store as the person tuned it (floorplan boxes, aisle names/icons, added /
  // hidden aisles, walk order) — the shipped Jumbo file + plan doc `layout`.
  const store = useMemo(() => applyLayout(BASE_STORE, planDoc.layout), [planDoc.layout]);
  const storeRef = useRef(store);
  storeRef.current = store;
  const pinAisles = useCallback((names, zoneId) => {
    savePlan(d => withPins(d, names, zoneId, storeRef.current));
  }, [savePlan]);
  const saveLayout = useCallback(layout => {
    savePlan(d => ({ ...d, layout }));
  }, [savePlan]);
  // In-aisle order — "in THIS aisle I grab them in THIS order", set by dragging a
  // line up/down (or dropping it at a spot in another aisle). zone → [normalized
  // names]; synced in the plan doc like the pins, kept for every future list.
  const aisleOrder = planDoc.order || EMPTY_PINS;

  // ── Pantry — the home stock, server-owned (data/pantry.json) with a
  // localStorage MIRROR. The mirror is what makes the aisle safe: if the tunnel
  // drops mid-shop the list still knows what is in the cupboard. Server wins on
  // load; every change writes both, and a failed PUT surfaces as a toast rather
  // than silently diverging.
  const [pantry, setPantry] = useState(() => {
    const v = lsRead(LS.pantry, []);
    return Array.isArray(v) ? v : [];
  });
  const [pantryErr, setPantryErr] = useState(null);
  const [showPantry, setShowPantry] = useState(false);
  // ── Cooked history (data/history.json) — what was made and when. Feeds the
  // "last cooked" lines, the recently-cooked strip and Surprise me.
  const [history, setHistory] = useState(() => {
    const v = lsRead(LS.history, []);
    return Array.isArray(v) ? v : [];
  });
  const loadHistory = useCallback(() => {
    return API_GET("/api/history")
      .then(d => { if (Array.isArray(d?.items)) { setHistory(d.items); lsWrite(LS.history, d.items); } })
      .catch(() => {});
  }, []);
  const lastCooked = useMemo(() => {
    const m = new Map();
    for (const h of history) {
      const cur = m.get(h.recipeId);
      if (!cur) m.set(h.recipeId, { date: h.date, count: 1 });
      else { cur.count += 1; if (h.date > cur.date) cur.date = h.date; }
    }
    return m;
  }, [history]);

  const pantryRef = useRef(pantry);
  const loadPantry = useCallback(() => {
    return API_GET("/api/pantry")
      .then(d => { if (Array.isArray(d?.items)) { pantryRef.current = d.items; setPantry(d.items); lsWrite(LS.pantry, d.items); } })
      .catch(() => {}); // offline: keep the mirror we booted with
  }, []);

  // Optimistic write-through: state + mirror first (the UI must never wait on
  // the tunnel), then the server. On failure the local truth stands and you get
  // told, instead of a silent rollback that loses what you just put away.
  // Takes the next list or an updater fn(current) — the updater reads a ref, so
  // several changes in one tick (throw out every stale line) all land.
  const savePantry = useCallback(upd => {
    const next = typeof upd === "function" ? upd(pantryRef.current) : upd;
    pantryRef.current = next;
    setPantry(next);
    lsWrite(LS.pantry, next);
    fetch("/api/pantry", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: next }),
    })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); setPantryErr(null); })
      .catch(() => {
        setPantryErr("Saved on this phone — the server didn't answer.");
        setTimeout(() => setPantryErr(null), 3500);
      });
    return next;
  }, []);

  // ── Shopping-list extras — same server-owned + localStorage-mirror pattern as
  // the pantry, for the lines no recipe generates. Merged into the week list in
  // the shoppingList memo below, so they ride the same aisle route and ticks.
  const [shopping, setShopping] = useState(() => {
    const v = lsRead(LS.shopping, []);
    return Array.isArray(v) ? v : [];
  });
  const [shoppingErr, setShoppingErr] = useState(null);

  const shoppingRef = useRef(shopping);
  const loadShopping = useCallback(() => {
    return API_GET("/api/shopping")
      .then(d => { if (Array.isArray(d?.items)) { shoppingRef.current = d.items; setShopping(d.items); lsWrite(LS.shopping, d.items); } })
      .catch(() => {}); // offline: keep the mirror we booted with
  }, []);

  // Same ref-based updater contract as savePantry.
  const saveShopping = useCallback(upd => {
    const next = typeof upd === "function" ? upd(shoppingRef.current) : upd;
    shoppingRef.current = next;
    setShopping(next);
    lsWrite(LS.shopping, next);
    fetch("/api/shopping", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: next }),
    })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); setShoppingErr(null); })
      .catch(() => {
        setShoppingErr("List saved on this phone — the server didn't answer.");
        setTimeout(() => setShoppingErr(null), 3500);
      });
    return next;
  }, []);

  const removeManualLine = useCallback((name, unit) => {
    saveShopping(cur => removeShoppingLine(cur, name, unit));
  }, [saveShopping]);

  // Swipe-to-delete: a hand-added line leaves the extras list for good; a
  // recipe-derived line is hidden for this shopping list only.
  const deleteShoppingLine = useCallback((it) => {
    if (!it) return;
    if (it.manual) { removeManualLine(it.name, it.rawUnit ?? it.unit); return; }
    hideLine(it.key || shopKey(it.name, it.unit));
  }, [removeManualLine, hideLine]);

  // ── Quick list — the one-off, not-from-the-plan list (one active at a time) ─
  // Same server-owned + localStorage-mirror pattern as the extras, but the whole
  // document is { items, checked } so the list and its ticks travel together and
  // nothing here talks to the pantry or the plan. Cleared at the end of the trip.
  const [quicklist, setQuicklist] = useState(() => {
    const v = lsRead(LS.quicklist, null);
    return v && Array.isArray(v.items) ? { items: v.items, checked: Array.isArray(v.checked) ? v.checked : [] } : { items: [], checked: [] };
  });
  const [quickErr, setQuickErr] = useState(null);
  const quickRef = useRef(quicklist);
  const loadQuicklist = useCallback(() => {
    return API_GET("/api/quicklist")
      .then(d => {
        const doc = { items: Array.isArray(d?.items) ? d.items : [], checked: Array.isArray(d?.checked) ? d.checked : [] };
        quickRef.current = doc; setQuicklist(doc); lsWrite(LS.quicklist, doc);
      })
      .catch(() => {}); // offline: keep the mirror we booted with
  }, []);
  const saveQuicklist = useCallback(upd => {
    const next = typeof upd === "function" ? upd(quickRef.current) : upd;
    quickRef.current = next;
    setQuicklist(next);
    lsWrite(LS.quicklist, next);
    fetch("/api/quicklist", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); setQuickErr(null); })
      .catch(() => {
        setQuickErr("Quick list saved on this phone — the server didn't answer.");
        setTimeout(() => setQuickErr(null), 3500);
      });
    return next;
  }, []);
  // Add-by-hand / scan review UI state. scanText holds the OCR lines as free text
  // for the user to review and edit before they are parsed and merged.
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanErr, setScanErr] = useState(null);
  const [scanText, setScanText] = useState(null);
  // Voice input feeds the same review box as a scan: "photo" | "voice".
  const [scanSource, setScanSource] = useState("photo");
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  const [quickClearArmed, setQuickClearArmed] = useState(false);
  const quickClearTimer = useRef(null);
  const quickFileRef = useRef(null);

  // ── Regulars — the standing list (src/lib/regulars.js, RegularsSheet.jsx).
  // Same server-owned + localStorage-mirror pattern as the extras above.
  const [regulars, setRegulars] = useState(() => {
    const v = lsRead(LS.regulars, []);
    return Array.isArray(v) ? v : [];
  });
  const regularsRef = useRef(regulars);
  const [regularsOpen, setRegularsOpen] = useState(null); // { judge } while the sheet is open
  const loadRegulars = useCallback(() => {
    return API_GET("/api/regulars")
      .then(d => { if (Array.isArray(d?.items)) { regularsRef.current = d.items; setRegulars(d.items); lsWrite(LS.regulars, d.items); } })
      .catch(() => {});
  }, []);
  const saveRegulars = useCallback(upd => {
    const next = typeof upd === "function" ? upd(regularsRef.current) : upd;
    regularsRef.current = next;
    setRegulars(next);
    lsWrite(LS.regulars, next);
    fetch("/api/regulars", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: next }),
    })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); setShoppingErr(null); })
      .catch(() => {
        setShoppingErr("Regulars saved on this phone — the server didn't answer.");
        setTimeout(() => setShoppingErr(null), 3500);
      });
    return next;
  }, []);

  // Load everything server-owned on mount, on return to the foreground, on a
  // manual tap (the shop checklist's sync button) and — while the Shop tab is
  // open — on a gentle interval, so two people ticking the same list stay in
  // step. Pull-only: pullPlan's dirty-guard pushes instead of pulling when this
  // device still holds an unconfirmed change, so a tick just made is never lost.
  const [syncing, setSyncing] = useState(false);
  const syncAll = useCallback(() => {
    setSyncing(true);
    return Promise.allSettled([pullPlan(), loadPantry(), loadShopping(), loadQuicklist(), loadRegulars(), loadHistory()])
      .finally(() => setSyncing(false));
  }, [pullPlan, loadPantry, loadShopping, loadQuicklist, loadRegulars, loadHistory]);
  useEffect(() => {
    syncAll();
    const onVis = () => { if (document.visibilityState === "visible") syncAll(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [syncAll]);
  // Auto-sync while the Shop or Quick tab is open — the partner's ticks arrive on
  // their own. Visibility-guarded, and skipped outside those modes so it never
  // burns battery while you cook or read.
  useEffect(() => {
    if (mode !== "shop" && mode !== "quick") return undefined;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") syncAll();
    }, 4000);
    return () => clearInterval(t);
  }, [mode, syncAll]);

  // ── Desktop desk — ONE JS breakpoint. Below it the phone shell renders
  // exactly as before; above it the same pieces rearrange into three columns.
  const [wide, setWide] = useState(() =>
    typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(WIDE_MQ).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE_MQ);
    const on = e => setWide(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  // Which job the desk's right panel shows (shop | cook) — persisted under its
  // OWN key so the phone's persisted `mode` is never disturbed by desktop use.
  const [deskSide, setDeskSide] = useState(() => {
    const v = lsRead(LS.deskSide, "shop");
    return v === "cook" ? "cook" : v === "quick" ? "quick" : "shop";
  });
  useEffect(() => { lsWrite(LS.deskSide, deskSide); }, [deskSide]);
  // Phone status bar matches what's under it (Raiden's move): the matcha band on the phone's
  // Plan screen, the cream ground everywhere else. Embedded in KG the page isn't ours — leave it.
  useEffect(() => {
    if (embedded) return;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", !wide && mode === "plan" ? "#3F8F5A" : RICE);
  }, [embedded, wide, mode]);

  // ── Session state (not persisted)
  // The recipe sheet: which recipe, and — when opened from a day card — which
  // day of which week it sits on (then the sheet edits THAT day: servings, move,
  // leftovers, remove). day null = opened from the library.
  const [detailCtx, setDetailCtx] = useState(null); // { id, day, weekKey }
  const openRecipe = useCallback((id, day = null) => setDetailCtx({ id, day, weekKey: viewWk.key }), [viewWk.key]);
  // Library "pick for a day" mode: tapping an empty day sends you to the library
  // with that day waiting; the next + lands there.
  const [pickDay, setPickDay]   = useState(null);
  const [favOnly, setFavOnly]   = useState(false); // ★ favourites filter
  const [hidePlanned, setHidePlanned] = useState(false); // hide dishes already on the viewed week (opt-in)
  const [quickOnly, setQuickOnly] = useState(false); // only dishes with a stated time of QUICK_MIN or less (opt-in)
  const [showRoute, setShowRoute] = useState(false); // floorplan sheet open?
  const [showSetup, setShowSetup] = useState(false); // store setup (floorplan / aisles / walk order) open?
  const [cat, setCat]           = useState("all"); // main-ingredient filter
  const [starch, setStarch]     = useState("all"); // secondary-ingredient filter (rice/potatoes/…)
  const [search, setSearch]     = useState("");    // keyword search
  const [inputFocus, setInputFocus] = useState(false); // hide the bottom nav while a field is focused (keyboard open)
  const [removedIds, setRemovedIds] = useState(() => new Set()); // soft-removed (optimistic)
  const [removeNote, setRemoveNote] = useState(null); // gentle failure toast
  const [undoRemove, setUndoRemove] = useState(null); // {id,title} just removed from the library
  const [cookDay, setCookDay]   = useState(null);  // pinned cook-mode day (this week); null = auto
  // ── Add-a-recipe sheet (URL *or* photo; works phone + desk; shared renderer)
  const [addOpen, setAddOpen] = useState(false);   // add sheet open?
  const [addUrl, setAddUrl]   = useState("");      // the pasted recipe link
  const [addBusy, setAddBusy] = useState(false);   // URL request in flight
  const [addErr, setAddErr]   = useState(null);    // inline error in the sheet
  const [addDup, setAddDup]   = useState(null);    // {id,title} the link collided with
  const [addNote, setAddNote] = useState(null);
  const [addTone, setAddTone] = useState("ok");
  const [weekStartOpen, setWeekStartOpen] = useState(false); // the plan band's "start a week" sheet // ok | info | error — the toast's colour + icon    // success toast
  // The center + is contextual: it opens the create action of the mode you are in.
  const [shopAddOpen, setShopAddOpen] = useState(false); // shop: is the hand-add form expanded?
  const pantryAddRef = useRef(null); // pantry: the ingredient field the + focuses
  // ── Photo inbox: photographed recipe pages waiting to be turned into recipes.
  // Pure storage — nothing here calls an AI; a Claude Code session reads the queue
  // later and writes real recipes from it.
  const [photoInbox, setPhotoInbox] = useState([]); // pending sidecars, newest first
  const [photoBusy, setPhotoBusy]   = useState(false); // upload in flight
  const [photoErr, setPhotoErr]     = useState(null);  // inline error in the sheet
  const [photoOk, setPhotoOk]       = useState(null);  // inline confirmation in the sheet
  // Photo → recipe: which queued pages are picked (several pages = ONE dish),
  // whether a conversion is running, and the inline error of the last attempt.
  const [photoPicked, setPhotoPicked] = useState([]);  // ids, in the order picked
  const [photoConvBusy, setPhotoConvBusy] = useState(false);
  const [photoConvErr, setPhotoConvErr]   = useState(null);
  // A read that came back as a duplicate: the card it matches, plus the token
  // that saves the (already paid for) reading anyway without a second AI call.
  const [photoConvDup, setPhotoConvDup]   = useState(null); // {title, pending}
  const libRef  = useRef(null); // scroll target: empty slot / SHOP empty → bibliotheek
  const mainRef = useRef(null); // the mode scroll pane — reset scroll on mode switch
  const rootRef = useRef(null); // the fixed app root — pinned to the visual viewport (keyboard-safe sheets)
  useViewportPin(rootRef, !embedded);
  useNoPageZoom(rootRef); // the app never zooms; the floorplan has its own pinch-zoom (ZoomPane)
  const searchRef = useRef(null); // desktop '/': focus the library search

  // Desktop-only keyboard: '/' focuses search, S / K flips the side panel.
  // Attached only when wide, so the phone gets zero new listeners.
  useEffect(() => {
    if (!wide) return;
    const onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      const tag = ((t && t.tagName) || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || (t && t.isContentEditable)) return;
      if (e.key === "/") { e.preventDefault(); if (searchRef.current) searchRef.current.focus(); }
      else if (e.key === "s" || e.key === "S") setDeskSide("shop");
      else if (e.key === "k" || e.key === "K") setDeskSide("cook");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wide]);

  // Load the corpus. API first (server falls back corpus → seed itself); the
  // inline set is the last resort so the shell is never blank even if the
  // server is down (source 'offline' = error state).
  useEffect(() => {
    let alive = true;
    API_GET("/api/recipes")
      .then(d => { if (!alive) return; setRecipes(d.recipes || []); setSource(d.source || ""); })
      .catch(() => { if (!alive) return; setRecipes(FALLBACK_RECIPES); setSource("offline"); })
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, []);

  // Refresh the photo inbox (mount, and after every upload / delete). A failure is
  // silent-by-design: the inbox strip is an extra, never a reason to break the page.
  const loadPhotoInbox = useCallback(() => {
    return API_GET("/api/recipes/photo-inbox")
      .then(d => setPhotoInbox(Array.isArray(d.items) ? d.items : []))
      .catch(() => setPhotoInbox([]));
  }, []);
  useEffect(() => { loadPhotoInbox(); }, [loadPhotoInbox]);

  // Each mode is its own page — start it at the top.
  useEffect(() => { if (mainRef.current) mainRef.current.scrollTop = 0; setInputFocus(false); }, [mode]);

  // Any field (search, add-by-hand, pantry, put-away…) has the keyboard up — hide
  // the thumb nav so the field and the on-screen keyboard keep their space.
  useEffect(() => {
    const isField = el => el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    const onIn = e => { if (isField(e.target)) setInputFocus(true); };
    const onOut = e => { if (isField(e.target)) setInputFocus(false); };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut); };
  }, []);

  // Prune day slots whose recipe no longer exists — but ONLY against the real
  // corpus. The 2-recipe offline fallback would false-positive and wipe a valid
  // saved plan, so an offline boot keeps the plan untouched.
  useEffect(() => {
    if (!loaded || source === "offline" || !recipes.length) return;
    const ids = new Set(recipes.map(r => r.id));
    const stale = Object.values(planRef.current.weeks).some(w => w.some(s => s && !ids.has(s.id)));
    if (!stale) return;
    savePlan(d => {
      const weeks = {};
      for (const [k, w] of Object.entries(d.weeks)) {
        let next = sanitizeWeek(w, d.servingsDefault);
        next.forEach((s, i) => { if (s && !ids.has(s.id)) next = clearDay(next, i); });
        weeks[k] = next;
      }
      return { ...d, weeks };
    });
  }, [loaded, source, recipes, savePlan]);

  const byId = useCallback(id => recipes.find(r => r.id === id), [recipes]);

  // Precompute each recipe's main-ingredient category once (id → meat/fish/…).
  const catById = useMemo(() => {
    const m = new Map();
    recipes.forEach(r => m.set(r.id, categoryOf(r)));
    return m;
  }, [recipes]);

  // Precompute each recipe's starches once (id → ['rice','potatoes',…]).
  const starchById = useMemo(() => {
    const m = new Map();
    recipes.forEach(r => m.set(r.id, starchOf(r)));
    return m;
  }, [recipes]);

  // Recipes already on the viewed week — the "Not planned" chip hides them, so
  // picking the rest of a week doesn't keep offering what is already in it.
  const plannedIds = useMemo(() => new Set(week.filter(Boolean).map(s => s.id)), [week]);

  // Visible library list: not removed → ★ → not planned → quick → protein → starch →
  // keyword (all AND), then sorted. A recipe with no stated time is never "quick". Search ignores accents ("creme" finds "crème") and
  // covers tags, so a separate tag chip row is gone.
  const shown = useMemo(() => {
    const q = fold(search.trim());
    const list = recipes.filter(r => {
      if (removedIds.has(r.id)) return false;
      if (favOnly && !r.favorite) return false;
      if (hidePlanned && plannedIds.has(r.id)) return false;
      if (quickOnly && !(Number(r.totalTime) > 0 && Number(r.totalTime) <= QUICK_MIN)) return false;
      if (cat !== "all" && catById.get(r.id) !== cat) return false;
      if (starch !== "all" && !(starchById.get(r.id) || []).includes(starch)) return false;
      if (q) {
        const hay = fold([r.title, r.subtitle, r.cuisine, ...(r.tags || []), ...((r.ingredients || []).map(i => i.name))]
          .filter(Boolean).join(" "));
        if (!q.split(/\s+/).every(w => hay.includes(w))) return false;
      }
      return true;
    });
    const cmp = (a, b) => String(a.title).localeCompare(String(b.title), "nl");
    return list.sort(cmp);
  }, [recipes, removedIds, favOnly, hidePlanned, plannedIds, quickOnly, cat, catById, starch, starchById, search]);

  // Days of the viewed week a recipe sits on (the library's "TUE·WED" pill).
  const daysOf = useCallback(id => week.map((s, i) => (s && s.id === id ? i : -1)).filter(i => i >= 0), [week]);
  const countOf = useCallback(id => daysOf(id).length, [daysOf]);

  const flash = useCallback((msg, ms = 3000, tone = "ok") => {
    setAddNote(msg);
    setAddTone(tone);
    setTimeout(() => setAddNote(n => (n === msg ? null : n)), ms);
  }, []);

  // ── Quick list — the derived bits (routes aisle-by-aisle like the week list,
  //    but skips the pantry: a quick list is "go get these", full stop) ────────
  const quickItems = useMemo(() => quicklist.items || [], [quicklist]);
  const quickChecked = useMemo(() => new Set(quicklist.checked || []), [quicklist]);
  const quickRoute = useMemo(() => buildRoute(quickItems, store, aislePins, aisleOrder), [quickItems, store, aislePins, aisleOrder]);
  const quickRouteRef = useRef(quickRoute);
  quickRouteRef.current = quickRoute; // the drag drop handler reads the quick list as it stands at drop time
  const toggleQuick = useCallback(key => {
    saveQuicklist(cur => {
      const next = new Set(cur.checked || []);
      next.has(key) ? next.delete(key) : next.add(key);
      return { ...cur, checked: [...next] };
    });
  }, [saveQuicklist]);
  const addQuick = useCallback(lines => {
    if (!lines.length) return;
    saveQuicklist(cur => ({ ...cur, items: lines.reduce((acc, l) => addShoppingLine(acc, l), cur.items || []) }));
    flash(lines.length === 1 ? `${lines[0].name} added` : `${lines.length} items added`, 2000);
  }, [saveQuicklist, flash]);
  const removeQuickLine = useCallback((name, unit) => {
    const k = shopKey(name, unit);
    saveQuicklist(cur => ({
      items: removeShoppingLine(cur.items || [], name, unit),
      checked: (cur.checked || []).filter(x => x !== k),
    }));
  }, [saveQuicklist]);
  const clearQuick = useCallback(() => {
    saveQuicklist(() => ({ items: [], checked: [] }));
    setQuickClearArmed(false);
    flash("Quick list cleared", 2000);
  }, [saveQuicklist, flash]);
  // Scan a screenshot → OCR lines → free text for review. The text is parsed
  // again by the same parser as bulk add, so the user edits it like any pasted list.
  const handleScanFile = useCallback(file => {
    if (!file || scanBusy) return;
    setScanBusy(true);
    setScanErr(null);
    const fr = new FileReader();
    fr.onerror = () => { setScanBusy(false); setScanErr("The photo could not be read."); };
    fr.onload = async () => {
      try {
        const res = await fetch("/api/quicklist/scan", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dataUrl: fr.result }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || typeof data.text !== "string") throw new Error(data.error || "reading the image did not work");
        setScanSource("photo");
        setScanText(data.text);
      } catch (e) {
        setScanErr(e?.message || "reading the image did not work");
      } finally {
        setScanBusy(false);
      }
    };
    fr.readAsDataURL(file);
  }, [scanBusy]);
  // Say a list → Web Speech API (Dutch, the ingredient language) → the same review box as a
  // scan, filled live while you talk. A second tap stops. Where the browser has no speech
  // recognition (or blocks it), the box opens empty so the keyboard's own mic can dictate.
  const toggleVoice = useCallback(() => {
    if (recRef.current) { recRef.current.stop(); return; }
    setScanErr(null);
    const SR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
    const keyboardFallback = msg => {
      setScanSource("voice");
      setScanText(t => t ?? "");
      if (msg) setScanErr(msg);
    };
    if (!SR) { keyboardFallback("This browser can't listen — tap the box and use the mic on the keyboard."); return; }
    // Talking again keeps what an earlier voice take already put in the box.
    const base = scanSource === "voice" && scanText && scanText.trim() ? scanText.trimEnd() + "\n" : "";
    const rec = new SR();
    rec.lang = "nl-BE";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = e => {
      const parts = [];
      for (let i = 0; i < e.results.length; i++) parts.push(e.results[i][0].transcript);
      setScanText(base + spokenToList(parts.join("\n"), SPOKEN_PHRASES));
    };
    rec.onerror = e => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed")
        keyboardFallback("The microphone is blocked for Ichikawa — tap the box and use the mic on the keyboard.");
      else if (e.error === "no-speech") setScanErr("Didn't hear anything — tap Say it and try again.");
      else if (e.error !== "aborted") setScanErr("Listening stopped — tap Say it to go on.");
    };
    rec.onend = () => { recRef.current = null; setListening(false); };
    recRef.current = rec;
    setScanSource("voice");
    setScanText(base);
    setListening(true);
    try { rec.start(); } catch { recRef.current = null; setListening(false); keyboardFallback(null); }
  }, [scanSource, scanText]);
  // Leaving the Quick tab (or unmounting) stops the mic.
  useEffect(() => () => { if (recRef.current) recRef.current.abort(); }, []);
  // Add or Discard closes the review box — the mic goes with it.
  useEffect(() => { if (scanText == null && recRef.current) recRef.current.abort(); }, [scanText]);
  const confirmScan = useCallback(() => {
    const lines = parseBulkList(scanText);
    if (lines.length) addQuick(lines);
    setScanText(null);
  }, [scanText, addQuick]);
  // Share the open part of the quick list as plain text, like the week list.
  const shareQuick = useCallback(async () => {
    const text = shareText(quickRoute.stops, "Quick list", it => quickChecked.has(keyOf(it)));
    try {
      if (navigator.share) { await navigator.share({ title: "Quick list", text }); return; }
      await navigator.clipboard.writeText(text);
      flash("List copied — paste it anywhere.");
    } catch (e) {
      if (e && e.name === "AbortError") return;
      try { await navigator.clipboard.writeText(text); flash("List copied — paste it anywhere."); }
      catch { flash("Couldn't share the list.", 3000, "error"); }
    }
  }, [quickRoute, quickChecked, flash]);

  // Put a dish on a day of the viewed week. `day` null = the next free day
  // (from today onward on this week, else from Monday). Replaces what was there.
  function placeOnDay(id, day = null, servings = null) {
    const from = weekOffset === 0 ? thisWk.todayIdx : 0;
    const d = day != null ? day : firstEmptyDay(week, from);
    if (d < 0) { flash("The week is full — clear a day first.", 3000, "info"); return -1; }
    updateWeek(w => setDay(w, d, { id, servings: servings || servingsDefault }));
    return d;
  }
  function addToPlan(id) {
    const d = placeOnDay(id, pickDay);
    if (d >= 0) {
      const r = byId(id);
      flash(`${r ? `"${r.title}"` : "Dish"} → ${DAY_ABBR[d]}`, 2200);
      if (pickDay != null) { setPickDay(null); if (!wide) setMode("plan"); }
    }
  }
  function removeAt(day) {
    updateWeek(w => clearDay(w, day));
  }
  function removeOneOf(id) {
    const days = daysOf(id);
    if (days.length) removeAt(days[days.length - 1]);
  }

  // ── Surprise me — fill the EMPTY days ──────────────────────────────────────
  // Days you planned stay put. Favourites are preferred, anything cooked in the
  // last two weeks is skipped (unless the library runs dry), proteins spread out,
  // and a fully empty week gets TUE cooking for WED too (src/lib/plan.js).
  const recentIds = useMemo(() => {
    const out = new Set();
    for (const h of history) if (daysBetween(h.date, todayISO()) <= RECENT_DAYS) out.add(h.recipeId);
    return out;
  }, [history]);
  const shuffleWeek = useCallback(() => {
    const pool = recipes.filter(r => !removedIds.has(r.id));
    if (pool.length === 0) {
      setRemoveNote("No recipes to pick from yet — fill your library first.");
      setTimeout(() => setRemoveNote(null), 3500);
      return;
    }
    if (week.every(Boolean)) { flash("Every day is planned — clear a day and I'll fill it.", 3000, "info"); return; }
    const favorites = new Set(pool.filter(r => r.favorite).map(r => r.id));
    // Filling NEXT week starts blank: no repeats of this week, no leftover day.
    const exclude = weekOffset === 1 ? new Set(thisWeek.filter(Boolean).map(s => s.id)) : new Set();
    updateWeek(w => surpriseWeek({ week: w, pool, favorites, recentIds, catOf: id => catById.get(id) || "veg",
      servings: servingsDefault, exclude, noLeftover: weekOffset === 1 }));
    setCookDay(null); // let cook mode resolve to today again
  }, [recipes, removedIds, week, recentIds, catById, servingsDefault, updateWeek, flash, weekOffset, thisWeek]);

  // ── Roll the dice for ONE day ──────────────────────────────────────────────
  // Picks a single random dish into slot `i` (empty day fills it, a filled day
  // re-rolls just that day). Respects the library's active filters — favourites,
  // protein, starch, time — so "roll me a favourite rice dish for Friday" works.
  // Favourites are weighted 3×, recently-cooked dishes are skipped (unless the
  // filtered pool is too small), dishes already in the week are excluded, and
  // proteins are spread the same way Surprise me does.
  const rollDay = useCallback((i) => {
    const candidates = recipes.filter(r => {
      if (removedIds.has(r.id)) return false;
      if (favOnly && !r.favorite) return false;
      if (cat !== "all" && catById.get(r.id) !== cat) return false;
      if (starch !== "all" && !(starchById.get(r.id) || []).includes(starch)) return false;
      return true;
    });
    const used = new Set(week.map(s => (s && s.id) || null).filter(Boolean));
    used.delete(week[i]?.id); // a re-roll may land back on the same dish
    const pool = candidates.filter(r => !used.has(r.id));
    if (!pool.length) {
      flash(favOnly ? "No favourites match the current filters." : "No recipes match the current filters.", 3000, "info");
      return;
    }
    const fresh = pool.filter(r => !recentIds.has(r.id));
    const pick = fresh.length ? fresh : pool;
    const catCount = {};
    week.forEach(s => { if (s) { const c = catById.get(s.id) || "veg"; catCount[c] = (catCount[c] || 0) + 1; } });
    const prevCat = i > 0 && week[i - 1] ? (catById.get(week[i - 1].id) || "veg") : null;
    const weights = pick.map(r => {
      const c = catById.get(r.id) || "veg";
      let wt = r.favorite ? 3 : 1;
      if ((catCount[c] || 0) >= 2) wt *= 0.2;
      if (prevCat && c === prevCat) wt *= 0.4;
      return wt;
    });
    const sum = weights.reduce((a, b) => a + b, 0);
    let rnd = Math.random() * sum, k = 0;
    for (; k < pick.length; k++) { rnd -= weights[k]; if (rnd <= 0) break; }
    const id = pick[Math.min(k, pick.length - 1)].id;
    updateWeek(w => setDay(w, i, { id, servings: servingsDefault }));
    const r = byId(id);
    flash(`${r ? `"${r.title}"` : "Dish"} → ${DAY_ABBR[i]}`, 2200);
  }, [recipes, removedIds, favOnly, cat, starch, catById, starchById, week, recentIds, servingsDefault, updateWeek, byId, flash]);

  // Soft-remove a recipe card: optimistic drop, POST to persist (keep:false on its
  // corpus file), restore + a gentle note if the request fails.
  async function handleRemove(r) {
    setRemovedIds(prev => { const n = new Set(prev); n.add(r.id); return n; });
    try {
      const res = await fetch(`/api/recipes/${encodeURIComponent(r.id)}/remove`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      // A × next to the ＋ is easy to hit by accident — give it a way back.
      setUndoRemove({ id: r.id, title: r.title });
      setTimeout(() => setUndoRemove(u => (u && u.id === r.id ? null : u)), 7000);
    } catch {
      setRemovedIds(prev => { const n = new Set(prev); n.delete(r.id); return n; });
      setRemoveNote(`Couldn't remove "${r.title}" — card put back.`);
      setTimeout(() => setRemoveNote(null), 3500);
    }
  }

  async function handleUndoRemove() {
    const u = undoRemove;
    if (!u) return;
    setUndoRemove(null);
    try {
      const res = await fetch(`/api/recipes/${encodeURIComponent(u.id)}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keep: true }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setRemovedIds(prev => { const n = new Set(prev); n.delete(u.id); return n; });
      flash(`"${u.title}" is back`, 2200);
    } catch {
      flash("Couldn't bring it back.", 3000, "error");
    }
  }

  // Persist an edited ingredient list (swap / add / remove a line) for one recipe.
  // Optimistic: patch the in-memory corpus (so the shopping list + card re-render
  // at once) and the open sheet, then PUT to write the corpus file. On failure we
  // roll both back to their previous ingredients and rethrow so the sheet can
  // surface the error and keep the user in edit mode. Quantities are BASE amounts
  // (per recipe.servings) — the shopping list scales them per the porties setting.
  const handleSaveIngredients = useCallback(async (id, ingredients) => {
    const prev = (recipes.find(r => r.id === id) || {}).ingredients || [];
    setRecipes(rs => rs.map(r => (r.id === id ? { ...r, ingredients } : r)));
    try {
      const res = await fetch(`/api/recipes/${encodeURIComponent(id)}/ingredients`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ingredients }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch (e) {
      setRecipes(rs => rs.map(r => (r.id === id ? { ...r, ingredients: prev } : r)));
      throw e;
    }
  }, [recipes]);

  // Persist a FULL recipe edit (title / tags / servings / times / steps /
  // ingredients — any subset). Optimistic: apply the patch to the in-memory
  // corpus + the open sheet so everything (timeline, shopping list, header)
  // re-renders at once, then PUT it. On success adopt the server's sanitized
  // merged recipe; on failure roll both back and rethrow so the sheet surfaces
  // the error and keeps the user in edit mode.
  const handleSaveRecipe = useCallback(async (id, patch) => {
    const prev = recipes.find(r => r.id === id) || null;
    setRecipes(rs => rs.map(r => (r.id === id ? { ...r, ...patch } : r)));
    try {
      const res = await fetch(`/api/recipes/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json().catch(() => ({}));
      if (data && data.recipe) {
        setRecipes(rs => rs.map(r => (r.id === id ? data.recipe : r)));
      }
    } catch (e) {
      if (prev) {
        setRecipes(rs => rs.map(r => (r.id === id ? prev : r)));
      }
      throw e;
    }
  }, [recipes]);

  // ★ — a favourite is preferred by Surprise me and has its own filter.
  const toggleFavorite = useCallback(r => {
    handleSaveRecipe(r.id, { favorite: !r.favorite }).catch(() => flash("Couldn't save the favourite — try again.", 3000, "error"));
  }, [handleSaveRecipe, flash]);

  // Add a recipe from a pasted URL: POST to the server (schema.org JSON-LD →
  // corpus JSON), then splice the normalized recipe straight into the library so
  // it shows without a reload. A re-add un-hides a previously soft-removed card.
  // The library refuses a dish it already holds (same link, or same title): the
  // server answers 409 and the sheet offers "Add it anyway", which comes back
  // through here with force=true.
  async function handleAddFromUrl(e, force = false) {
    if (e && e.preventDefault) e.preventDefault();
    const url = addUrl.trim();
    if (!url || addBusy) return;
    setAddBusy(true);
    setAddErr(null);
    setAddDup(null);
    try {
      const res = await fetch("/api/recipes/add", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(force ? { url, force: true } : { url }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.duplicate) {
        setAddDup(data.duplicate);
        throw new Error(data.error || "that recipe is already in your library");
      }
      if (!res.ok || !data.recipe) throw new Error(data.error || "adding failed");
      const recipe = data.recipe;
      setRecipes(prev => [recipe, ...prev.filter(r => r.id !== recipe.id)]);
      setRemovedIds(prev => {
        if (!prev.has(recipe.id)) return prev;
        const n = new Set(prev); n.delete(recipe.id); return n;
      });
      setAddUrl("");
      setAddOpen(false);
      setAddTone("ok"); setAddNote(`"${recipe.title}" added`);
      setTimeout(() => setAddNote(null), 3500);
    } catch (err) {
      setAddErr(err.message || "adding failed");
    } finally {
      setAddBusy(false);
    }
  }

  // Photograph a cookbook page → the server just STORES it (no AI call, no key,
  // no cost). The photo lands in the photo inbox; reading it into a recipe is a
  // separate, deliberate press. Returns true on success so the sheet can clear
  // its own fields.
  async function handleAddPhoto(file, note) {
    if (!file || photoBusy) return false;
    setPhotoBusy(true);
    setPhotoErr(null);
    setPhotoOk(null);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || ""));
        fr.onerror = () => reject(new Error("the photo could not be read"));
        fr.readAsDataURL(file);
      });
      const res = await fetch("/api/recipes/photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl, note: note || "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "the photo could not be saved");
      await loadPhotoInbox();
      setPhotoOk("Photo saved — close this and press “Make a recipe” on it.");
      return true;
    } catch (err) {
      setPhotoErr(err.message || "the photo could not be saved");
      return false;
    } finally {
      setPhotoBusy(false);
    }
  }

  // Pick / unpick a queued page. Several picked pages are read as ONE dish
  // (ingredients page + method page), which is why order is kept.
  function togglePhotoPick(id) {
    setPhotoConvErr(null);
    setPhotoPicked(prev => (prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]));
  }

  // Turn the picked pages into a real recipe. This is the one action in the app
  // that costs money (the server reads the photos with Claude), so it only ever
  // runs on this button — never on upload. The finished recipe drops straight
  // into the library and the pages leave the queue.
  //
  // A dish already in the library is refused before it is written — the pages
  // stay in the queue. `pending` redeems that refused reading unchanged, so
  // saying "save it anyway" never pays for a second read.
  async function handlePhotosToRecipe(pending = null) {
    const ids = photoPicked.filter(id => photoInbox.some(p => p.id === id));
    if ((!ids.length && !pending) || photoConvBusy) return;
    setPhotoConvBusy(true);
    setPhotoConvErr(null);
    setPhotoConvDup(null);
    try {
      const res = await fetch("/api/recipes/photo/recipe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending ? { pending } : { ids }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.duplicate) {
        setPhotoConvDup({ title: data.duplicate.title, pending: data.pending || null });
        throw new Error(data.error || "that recipe is already in your library");
      }
      if (!res.ok || !data.recipe) throw new Error(data.error || "reading the photo did not work");
      const recipe = data.recipe;
      setRecipes(prev => [recipe, ...prev.filter(r => r.id !== recipe.id)]);
      setPhotoPicked([]);
      await loadPhotoInbox();
      setAddTone("ok"); setAddNote(`"${recipe.title}" read from your photo`);
      setTimeout(() => setAddNote(null), 3500);
    } catch (err) {
      setPhotoConvErr(err.message || "reading the photo did not work");
    } finally {
      setPhotoConvBusy(false);
    }
  }

  // Drop a photo from the inbox (image + sidecar), then re-read the queue.
  async function handleDeletePhoto(id) {
    setPhotoPicked(prev => prev.filter(p => p !== id));
    try {
      const res = await fetch(`/api/recipes/photo/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      setRemoveNote("Deleting the photo didn't work.");
      setTimeout(() => setRemoveNote(null), 3000);
    }
    await loadPhotoInbox();
  }

  // ── Aggregated shopping list ──────────────────────────────────────────────
  // Every planned day scaled to the servings it COOKS (its own + the leftover
  // days it feeds), merged per ingredient in canonical units (g/kg → g, ml/l →
  // ml, stuks → stuk), plus the hand-added extras on the same key. See
  // src/lib/shopping.js. Leftover days add nothing — they were cooked earlier.
  // The list covers the shop span (default Sat→Fri across both plan weeks);
  // the plan's stats card still counts the viewed week on its own.
  const shoppingList = useMemo(() => buildDaysList(spanEntries([thisWeek, nextWeek], shopSpan), byId, shopping)
    .filter(it => !hiddenKeys.has(it.key)),
    [thisWeek, nextWeek, shopSpan, byId, shopping, hiddenKeys]);
  const weekGroceries = useMemo(() => buildWeekList(week, byId, shopping).length, [week, byId, shopping]);

  // ── The week list, minus the cupboard ─────────────────────────────────────
  // Everything downstream of here shops the SHORTFALL, not the recipe total:
  // `toBuy` rows carry qty = what's still missing (plus want/have for the
  // detail line), `covered` is the reuse pile — last week's leftovers and the
  // standing spice rack, listed so the saving is visible rather than silent.
  // A "need it anyway" key skips the pantry and is bought in full.
  const today = useMemo(() => todayISO(), []);
  const { toBuy, covered } = useMemo(() => planShopping(shoppingList, pantry, forcedKeys), [shoppingList, pantry, forcedKeys]);
  const pantryBy = useMemo(() => pantryIndex(pantry), [pantry]);

  // Walk-ordered route over what still has to be BOUGHT — powers the SHOP
  // checklist, the paw-print trail and the floorplan sheet (one shared engine).
  const route = useMemo(() => buildRoute(toBuy, store, aislePins, aisleOrder), [toBuy, store, aislePins, aisleOrder]);
  const routeRef = useRef(route);
  routeRef.current = route; // the drag's drop handler reads the list as it stands at drop time
  // aisles with nothing on the list yet (walk order, "Other" never a target) —
  // the chips under the list AND the floating drop tray while a line is dragged
  const emptyZones = useMemo(() => {
    const used = new Set(route.stops.map(st => st.zone.id));
    return store.walkOrder.filter(id => id !== "overig" && !used.has(id))
      .map(id => store.zones.find(z => z.id === id)).filter(Boolean);
  }, [route, store]);
  const quickEmptyZones = useMemo(() => {
    const used = new Set(quickRoute.stops.map(st => st.zone.id));
    return store.walkOrder.filter(id => id !== "overig" && !used.has(id))
      .map(id => store.zones.find(z => z.id === id)).filter(Boolean);
  }, [quickRoute, store]);
  // "+ New aisle" drop target: a dragged line opens a name prompt; Create adds a custom
  // aisle to the store layout (same as the floorplan editor's Add aisle) and pins the item to it.
  const [newAisleFor, setNewAisleFor] = useState(null); // { name, label }
  const createAisleFor = useCallback(() => {
    const req = newAisleFor;
    const label = (req?.label || "").trim().slice(0, 40);
    if (!req || !label) return;
    const cur = storeRef.current;
    const id = newCustomId(new Set(cur.zones.map(z => z.id)));
    // middle of the floorplan; it can be dragged into place later in Store setup
    const c = { id, label, icon: "basket", x: 425, y: 275, w: 150, h: 90 };
    savePlan(d => {
      const L = d.layout || {};
      return withPins({ ...d, layout: { ...L, custom: [...(L.custom || []), c] } }, [req.name], id, cur);
    });
    setNewAisleFor(null);
    flash(`${req.name} → ${label} — new aisle, remembered for next time`, 2600);
  }, [newAisleFor, savePlan, flash]);
  const toggleAisle = useCallback(key => {
    setAisleChecked(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  }, [setAisleChecked]);
  const checkedCount = useMemo(
    () => toBuy.filter(it => aisleChecked.has(keyOf(it))).length,
    [toBuy, aisleChecked]
  );
  const allDone = toBuy.length > 0 && checkedCount === toBuy.length;

  // ── Drag a line up/down inside its aisle, or to another aisle (wrongly
  // sorted). Pointer events, not HTML5 drag-and-drop: those never fire from a
  // finger on iOS. The grip starts it; the aisle under the finger (data-ich-zone)
  // is the drop target and the line under it (data-ich-idx, top/bottom half) the
  // spot; near the top or bottom edge the list scrolls along. A drop in another
  // aisle pins the item there; a drop at a spot saves that aisle's order.
  const [drag, setDrag] = useState(null); // { name, from, x, y, over, overIdx, before }
  const dragRef = useRef(null);
  const trayRef = useRef(null); // the floating "aisles not on the list" drop tray (only while dragging)
  // src: "shop" (the week list) or "quick" — same pins and in-aisle order either way.
  const startDrag = useCallback((e, it, from, src = "shop") => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const pid = e.pointerId;
    const scroller = mainRef.current;
    const first = { name: it.name, from, src, x: e.clientX, y: e.clientY, over: from, overIdx: null, before: true };
    dragRef.current = first; setDrag(first);
    // no text selection while a finger/mouse is dragging across the list
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    document.body.style.webkitUserSelect = "none";
    // what sits under the finger: the aisle (data-ich-zone) and the line in it
    // (data-ich-idx) — drop above a line on its top half, below on its bottom half
    const hitAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      const over = el?.closest?.("[data-ich-zone]")?.getAttribute("data-ich-zone") || null;
      const row = over ? el.closest("[data-ich-idx]") : null;
      let overIdx = null, before = true;
      if (row) {
        overIdx = Number(row.getAttribute("data-ich-idx"));
        const rr = row.getBoundingClientRect();
        before = y < rr.top + rr.height / 2;
      }
      return { over, overIdx, before };
    };
    // Edge auto-scroll runs on its own frame loop, so a finger HELD near the top
    // or bottom keeps the list moving (it used to step only on pointermove, so a
    // still finger stalled and the empty aisles at the bottom were out of reach).
    // The bottom edge sits above the floating drop tray.
    let raf = 0;
    const tick = () => {
      raf = 0;
      const d = dragRef.current;
      if (!d || !scroller) return;
      const r = scroller.getBoundingClientRect();
      const trayTop = trayRef.current?.getBoundingClientRect().top;
      const bottom = trayTop != null ? Math.min(r.bottom, trayTop) : r.bottom;
      const EDGE = 80;
      let dy = 0;
      if (d.y < r.top + EDGE) dy = -Math.ceil(((r.top + EDGE - d.y) / EDGE) * 18);
      else if (d.y > bottom - EDGE && d.y < bottom + 4) dy = Math.ceil(((d.y - (bottom - EDGE)) / EDGE) * 18);
      if (!dy) return;
      const before = scroller.scrollTop;
      scroller.scrollTop += dy;
      if (scroller.scrollTop !== before) {
        const n = { ...dragRef.current, ...hitAt(d.x, d.y) };
        dragRef.current = n; setDrag(n);
      }
      raf = requestAnimationFrame(tick);
    };
    const move = ev => {
      if (ev.pointerId !== pid) return;
      ev.preventDefault();
      const d = { ...dragRef.current, x: ev.clientX, y: ev.clientY, ...hitAt(ev.clientX, ev.clientY) };
      dragRef.current = d; setDrag(d);
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const end = ev => {
      if (ev.pointerId !== pid) return;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      document.body.style.userSelect = prevSelect;
      document.body.style.webkitUserSelect = prevSelect;
      const d = dragRef.current;
      dragRef.current = null; setDrag(null);
      if (ev.type !== "pointerup" || !d || !d.over) return;
      // dropped on "+ New aisle": ask for its name, then create it and pin the item there
      if (d.over === NEW_AISLE) { setNewAisleFor({ name: d.name, label: "" }); return; }
      const moved = d.over !== d.from;
      // the target aisle's lines as they stand, one entry per item (two units of
      // one item share a name), minus the dragged one; then slot it in at the spot
      const stop = (d.src === "quick" ? quickRouteRef : routeRef).current.stops.find(st => st.zone.id === d.over);
      const me = normalize(d.name);
      const names = [...new Set((stop ? stop.items : []).map(x => normalize(x.name)))];
      let nextOrder = null;
      if (d.overIdx != null && stop && stop.items[d.overIdx]) {
        const target = normalize(stop.items[d.overIdx].name);
        if (target !== me) {
          const rest = names.filter(k => k !== me);
          const at = rest.indexOf(target) + (d.before ? 0 : 1);
          rest.splice(at, 0, me);
          if (moved || rest.join("\n") !== names.join("\n")) nextOrder = rest;
        }
      }
      if (!moved && !nextOrder) return; // dropped where it already was
      savePlan(doc => {
        let n = moved ? withPins(doc, [d.name], d.over, storeRef.current) : doc;
        if (nextOrder) n = { ...n, order: { ...(n.order || {}), [d.over]: nextOrder } };
        return n;
      });
      if (moved) {
        const z = storeRef.current.zones.find(zz => zz.id === d.over);
        flash(`${d.name} → ${z ? z.label : "aisle"} — remembered for next time`, 2400);
      }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }, [savePlan, flash]);
  // Add straight into one aisle (the + on an aisle card): same parser as bulk
  // add, and every name is pinned to that aisle.
  const [aisleAdd, setAisleAdd] = useState(null); // zone id with its add row open
  // Leaving Shop/Quick folds their add rows away, so coming back never lands with a field focused (13DEC26).
  useEffect(() => {
    if (mode !== "shop") { setShopAddOpen(false); setAisleAdd(null); }
    if (mode !== "quick") { setQuickAddOpen(false); if (recRef.current) recRef.current.abort(); }
  }, [mode]);
  // The shop view has two moods: "Checking" (just the list to tick, done aisles
  // fold away) and "Full" (add, trail, floorplan, put-away). Session-only.
  const [checking, setChecking] = useState(false);
  const [openAisles, setOpenAisles] = useState(() => new Set()); // checking view: done aisles the user re-opened
  const toggleOpenAisle = useCallback(zid => {
    setOpenAisles(prev => {
      const next = new Set(prev);
      if (next.has(zid)) next.delete(zid); else next.add(zid);
      return next;
    });
  }, []);
  const addToAisle = useCallback((lines, zoneId) => {
    if (!lines.length) return;
    saveShopping(cur => lines.reduce((acc, l) => addShoppingLine(acc, l), cur));
    pinAisles(lines.map(l => l.name), zoneId);
    setAisleAdd(null);
  }, [saveShopping, pinAisles]);
  const addMany = useCallback(lines => {
    if (!lines.length) return;
    saveShopping(cur => lines.reduce((acc, l) => addShoppingLine(acc, l), cur));
    flash(lines.length === 1 ? `${lines[0].name} added` : `${lines.length} items added`, 2000);
  }, [saveShopping, flash]);
  // Open the regulars as a tick list. judge() says why a line starts unticked:
  // this week already buys it, or the kitchen covers it (lib/regulars.js preTicked).
  const openRegulars = useCallback(() => {
    const onList = new Set(toBuy.map(it => keyOf(it)));
    const judge = r => {
      if (preTicked([r], { pantry, onList }).size) return null;
      const [line] = buildWeekList([], () => null, [r]);
      return line && onList.has(line.key) ? "ON THE LIST" : "IN THE KITCHEN";
    };
    setRegularsOpen({ judge });
  }, [toBuy, pantry]);

  // End of the trip. "Put away" opens a sheet so you can set the weight you
  // *actually* bought (blank = "have some") before it lands in the pantry.
  // Manual extras also leave the list here — they're pantry stock now too.
  const [putAwayItems, setPutAwayItems] = useState(null);
  const confirmPutAway = useCallback((lines) => {
    if (!lines || !lines.length) return;
    savePantry(cur => addStock(cur, lines, today));
    const manualKeys = new Set(lines.filter(l => l.manual).map(l => shopKey(l.name, l.unit)));
    if (manualKeys.size) saveShopping(cur => cur.filter(it => !manualKeys.has(shopKey(it.name, it.unit))));
    const done = new Set(lines.map(l => l.key).filter(Boolean));
    setAisleChecked(prev => new Set([...prev].filter(k => !done.has(k))));
    setPutAwayItems(null);
  }, [today, savePantry, saveShopping, setAisleChecked]);

  // Share the open part of the list as plain text (WhatsApp, Notes, a partner
  // doing the shop). Native share sheet on the phone, clipboard elsewhere.
  // `leftover` = mid-shop hand-off: only the unticked lines, titled store-neutral
  // ("still to get"), so someone can pick them up at another shop.
  const shareList = useCallback(async (leftover = false) => {
    const isOn = it => aisleChecked.has(keyOf(it));
    const left = toBuy.filter(it => !isOn(it)).length;
    const title = leftover
      ? `Still to get · ${spanLabel} (${left} item${left === 1 ? "" : "s"})`
      : `Shopping · ${spanLabel} — Jumbo Gent`;
    const text = shareText(route.stops, title, isOn);
    const copied = leftover ? "What's left is copied — paste it in WhatsApp." : "List copied — paste it anywhere.";
    try {
      if (navigator.share) { await navigator.share({ title: leftover ? "Still to get" : "Shopping list", text }); return; }
      await navigator.clipboard.writeText(text);
      flash(copied);
    } catch (e) {
      if (e && e.name === "AbortError") return; // closed the share sheet
      try { await navigator.clipboard.writeText(text); flash(copied); }
      catch { flash("Couldn't share the list.", 3000, "error"); }
    }
  }, [route, toBuy, spanLabel, aisleChecked, flash]);

  // Week frame + cook mode's day. Cook mode ALWAYS reads this week; plan + shop
  // follow the viewed week. Auto day = today if something is planned, else the
  // next planned day, else the first; the day chips pin another.
  const { todayIdx, days: weekDays, week: weekNr } = viewWk;
  const thisDays = thisWk.days;
  const autoCookDay = (() => {
    const t = thisWk.todayIdx;
    if (thisWeek[t]) return t;
    for (let i = t + 1; i < DAYS; i++) if (thisWeek[i]) return i;
    return thisWeek.findIndex(Boolean);
  })();
  const hIdx = cookDay != null && thisWeek[cookDay] ? cookDay : autoCookDay;
  const heroSlot = hIdx >= 0 ? thisWeek[hIdx] : null;
  const heroRecipe = heroSlot ? byId(heroSlot.id) : null;
  const heroT = heroRecipe ? cookTiming(heroRecipe) : null;
  const heroSrc = hIdx >= 0 ? leftoverSource(thisWeek, hIdx) : -1;      // ≥0: this day eats leftovers
  const heroServ = hIdx >= 0 ? (heroSrc >= 0 ? heroSlot.servings : thisCooks[hIdx]) : 0;
  const heroFeeds = hIdx >= 0 && heroSrc < 0 ? feedsDays(thisWeek, hIdx) : [];

  // "Cooked it" — draw the dish out of the stock, once, and log it in the
  // history. The day is remembered so the same dinner can't be deducted twice,
  // and tapping again puts the ingredients back and drops the history entry (a
  // mis-tap at the stove must be undoable).
  const cookKey = heroRecipe && hIdx >= 0 ? `${thisWk.key}:${hIdx}:${heroRecipe.id}` : null;
  const heroCooked = !!cookKey && !!planDoc.cooked[cookKey];
  async function toggleCooked() {
    if (!cookKey || heroSrc >= 0) return;
    const lines = recipeLines(heroRecipe, heroServ);
    if (heroCooked) {
      const hid = planDoc.cooked[cookKey]?.historyId;
      const back = planDoc.cooked[cookKey]?.taken || [];
      if (back.length) savePantry(cur => addStock(cur, back, today));
      savePlan(d => { const c = { ...d.cooked }; delete c[cookKey]; return { ...d, cooked: c }; });
      if (hid) {
        setHistory(h => h.filter(x => x.id !== hid));
        fetch(`/api/history/${encodeURIComponent(hid)}`, { method: "DELETE" }).catch(() => {});
      }
      return;
    }
    const taken = stockTaken(pantryRef.current, lines);
    savePantry(cur => takeStock(cur, lines));
    savePlan(d => ({ ...d, cooked: { ...d.cooked, [cookKey]: { taken } } }));
    try {
      const res = await fetch("/api/history", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipeId: heroRecipe.id, title: heroRecipe.title, date: todayISO(), servings: heroServ }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.item) {
        setHistory(h => [data.item, ...h]);
        savePlan(d => (d.cooked[cookKey] ? { ...d, cooked: { ...d.cooked, [cookKey]: { ...d.cooked[cookKey], historyId: data.item.id } } } : d));
      }
    } catch { /* the pantry + flag already moved; history is the nice-to-have */ }
  }

  // Jump to the library. On the phone the library is its OWN mode tab now, so
  // just switch to it; on the desk it's an always-visible column, so scroll it in.
  const goPlanLibrary = useCallback(() => {
    if (wide) {
      libRef.current && libRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      setMode("lib");
    }
  }, [wide]);

  // The + button: start planning a week (this or next) — either let Surprise me fill the empty
  // days, or pick dishes yourself (the library opens with the first free day waiting).
  const startWeek = useCallback((offset, how) => {
    const wk = offset === 1 ? nextWk : thisWk;
    const w = sanitizeWeek(planDoc.weeks[wk.key], servingsDefault);
    setWeekStartOpen(false);
    setWeekOffset(offset);
    if (how === "pick") {
      const d = firstEmptyDay(w, offset === 0 ? thisWk.todayIdx : 0);
      setPickDay(d >= 0 ? d : null);
      goPlanLibrary();
      return;
    }
    setMode("plan");
    if (how !== "surprise") return;
    const pool = recipes.filter(r => !removedIds.has(r.id));
    if (pool.length === 0) { flash("No recipes to pick from yet — add one in Recipes first.", 3500, "info"); return; }
    if (w.every(Boolean)) { flash("That week is already full.", 3000, "info"); return; }
    const favorites = new Set(pool.filter(r => r.favorite).map(r => r.id));
    // Planning NEXT week starts blank: never repeat this week's dishes and no
    // TUE→WED leftover day — seven fresh, distinct dinners.
    const exclude = offset === 1 ? new Set(thisWeek.filter(Boolean).map(s => s.id)) : new Set();
    updateWeek(x => surpriseWeek({ week: x, pool, favorites, recentIds, catOf: id => catById.get(id) || "veg",
      servings: servingsDefault, exclude, noLeftover: offset === 1 }), wk.key);
    setCookDay(null);
    flash(`${offset === 1 ? "Next week" : "This week"} is planned — tap a day to change it`, 2600);
  }, [nextWk, thisWk, thisWeek, planDoc, servingsDefault, recipes, removedIds, recentIds, catById, updateWeek, flash, goPlanLibrary]);

  const PANE = { maxWidth: 560, margin: "0 auto", padding: "18px 16px 30px",
    display: "flex", flexDirection: "column", gap: 18, animation: "ichFade .3s ease" };
  // Desk column inner pane — same rhythm as PANE, but the column IS the width.
  const DESK_PANE = { padding: "18px 18px 30px",
    display: "flex", flexDirection: "column", gap: 18, animation: "ichFade .3s ease" };

  const loadingCard = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "56px 0", color: G_MUTED }}>
      <Mascot type="matcha" size={78} />
      <span style={{ fontSize: 15, fontWeight: 700 }}>Matcha-kun is fetching the recipes…</span>
    </div>
  );

  /* ═══════════════════ 献 PLAN — the couch job ═══════════════════
     Split into named pieces so the phone page (stacked, unchanged order) and
     the desktop desk (three columns) compose the SAME JSX — one source each. */
  function renderOffline() {
    if (source !== "offline") return null;
    return (
          <div role="status" style={{ background: "#FFF5DE", color: "#C58A16", fontSize: 13, fontWeight: 700,
            borderRadius: R_MD, padding: "10px 14px", boxShadow: SHADOW_SOFT, lineHeight: 1.55 }}>
            <I n="offline" />Offline — the library is unreachable, so you're seeing a mini set. Your week plan and ticks are still saved.
          </div>
    );
  }

  // tonight shortcut → 火 COOK (on the desk it also flips the side panel)
  function renderTonight() {
    if (!heroRecipe || !heroT) return null;
    // "next up" only points forward: a hero day that has already passed is stale.
    if (hIdx < thisWk.todayIdx) return null;
    const isToday = hIdx === thisWk.todayIdx;
    return (
          <button className="kg-ich-btn" onClick={() => { setMode("cook"); setDeskSide("cook"); }}
            style={{ display: "flex", alignItems: "center", gap: 12, textAlign: "left", width: "100%",
              background: CARD, border: "none", borderRadius: R_LG, padding: "12px 14px", boxShadow: SHADOW_SOFT }}>
            <CuisineBadge cuisine={heroRecipe.cuisine} size={46} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 10.5, fontWeight: 800, letterSpacing: "0.24em", color: ACCENT_DP }}>
                <I n={isToday ? "moon" : "next"} />{isToday ? "TONIGHT" : `NEXT UP · ${DAY_ABBR[hIdx]}`}{heroSrc >= 0 ? " · LEFTOVERS" : ""}
              </span>
              <span className="kg-ich-clamp1" style={{ display: "block", fontSize: 14.5, fontWeight: 800, color: INK, lineHeight: 1.35 }}>
                {heroRecipe.title}
              </span>
            </span>
            <span style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 800, color: "#fff", background: ACCENT,
              borderRadius: R_PILL, padding: "8px 13px", whiteSpace: "nowrap", boxShadow: "0 6px 14px rgba(95,174,119,.3)" }}>
              <I n={heroSrc >= 0 ? "reheat" : "flame"} />{heroSrc >= 0 ? "Reheat" : `Cook · ${heroT.total}′`}
            </span>
          </button>
    );
  }

  // This week / Next week pill switch — shared by the plan rail and the shop list.
  function renderWeekSwitch() {
    const opts = [[0, "This week", thisWk], [1, "Next week", nextWk]];
    return (
      <div role="tablist" aria-label="Which week" style={{ display: "flex", gap: 6, background: "#fff",
        borderRadius: R_PILL, padding: 4, margin: "0 0 12px", boxShadow: SHADOW_SOFT }}>
        {opts.map(([o, label, wk]) => {
          const on = weekOffset === o;
          const n = sanitizeWeek(planDoc.weeks[wk.key]).filter(Boolean).length;
          return (
            <button key={o} role="tab" aria-selected={on} className="kg-ich-btn"
              onClick={() => { setWeekOffset(o); setPickDay(null); }}
              style={{ flex: 1, border: "none", borderRadius: R_PILL, minHeight: 38, padding: "7px 10px",
                background: on ? ACCENT : "transparent", color: on ? "#fff" : INK_SOFT,
                fontSize: 13, fontWeight: 800 }}>
              {label} · {fmtD(wk.days[0])}{n ? ` · ${n}/${DAYS}` : ""}
            </button>
          );
        })}
      </div>
    );
  }

  // The shop list's own switch: one whole week, or both weeks merged.
  function renderShopSwitch() {
    const opts = [
      ["this", "This week"], ["next", "Next week"], ["both", "Both weeks"],
    ];
    return (
      <div role="tablist" aria-label="Which days to shop for" style={{ display: "flex", gap: 4, background: "#fff",
        borderRadius: R_PILL, padding: 4, margin: "0 0 12px", boxShadow: SHADOW_SOFT }}>
        {opts.map(([id, label]) => {
          const on = shopSpan === id;
          return (
            <button key={id} role="tab" aria-selected={on} className="kg-ich-btn"
              onClick={() => setShopSpan(id)}
              style={{ flex: 1, minWidth: 0, border: "none", borderRadius: R_PILL, minHeight: 40, padding: "5px 4px",
                background: on ? ACCENT : "transparent", color: on ? "#fff" : INK_SOFT,
                display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1.2 }}>
              <span style={{ fontSize: 12.5, fontWeight: 800, whiteSpace: "nowrap" }}>{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  // Tap an empty day → the library opens with that day waiting.
  function pickFor(i) {
    setPickDay(i);
    goPlanLibrary();
  }

  // The center + answers to the mode you are in:
  //   plan   → plan a recipe on the first free day (opens the library picking)
  //   recipes→ add a recipe
  //   shop   → add something to the list
  //   quick  → add something to the quick list
  function handleFab() {
    if (mode === "plan") {
      const from = weekOffset === 0 ? thisWk.todayIdx : 0;
      const d = firstEmptyDay(week, from);
      if (d < 0) { flash("The week is full — clear a day first.", 3000, "info"); return; }
      pickFor(d);
    } else if (mode === "lib") {
      setAddErr(null); setPhotoErr(null); setPhotoOk(null); setAddOpen(true);
    } else if (mode === "shop") {
      if (checking) setChecking(false); // adding happens in the Full view
      setShopAddOpen(true);
    } else if (mode === "quick") {
      setQuickAddOpen(true);
    }
  }

  // week bento rail — 7 days; phone: snap-scroll strip, desk: vertical board.
  // Every day is its own slot now: empty days stay empty, removing one never
  // slides the rest of the week, and each dish carries its own servings.
  function renderWeekRail() {
    const nextEmpty = firstEmptyDay(week, weekOffset === 0 ? todayIdx : 0);
    const empties = week.filter(s => !s).length;
    return (
        <section>
          <SecTag k="plan" label="Week menu" right={`WEEK ${weekNr} · ${fmtD(weekDays[0])} - ${fmtD(weekDays[6])}`} />
          {renderWeekSwitch()}
          {/* Surprise me — fills only the EMPTY days; what you planned stays */}
          <button className="kg-ich-btn" onClick={shuffleWeek} disabled={!loaded || recipes.length === 0 || empties === 0}
            aria-label="Surprise me — fill the empty days with recipes"
            style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left",
              marginBottom: 12, border: "none", borderRadius: R_LG, padding: "12px 15px",
              background: `linear-gradient(150deg, ${ACCENT}, ${ACCENT_DEEP})`, color: "#fff",
              boxShadow: "0 8px 18px rgba(78,158,104,.34)", cursor: (!loaded || recipes.length === 0 || empties === 0) ? "not-allowed" : "pointer",
              opacity: (!loaded || recipes.length === 0 || empties === 0) ? 0.55 : 1 }}>
            <span className="kg-ich-dice" aria-hidden="true" style={{ flexShrink: 0, display: "inline-flex" }}><Icon name="dice" size={30} stroke={1.9} /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 10.5, fontWeight: 800, letterSpacing: "0.22em", opacity: 0.9 }}>
                SURPRISE ME
              </span>
              <span style={{ display: "block", fontSize: 14.5, fontWeight: 800, lineHeight: 1.3 }}>
                {empties === DAYS ? "Fill my week" : empties ? `Fill the ${empties} empty ${empties === 1 ? "day" : "days"}` : "Week is full"}
              </span>
            </span>
            <span style={{ flexShrink: 0, fontSize: 10.5, fontWeight: 800, lineHeight: 1.35, textAlign: "right",
              background: "rgba(255,255,255,.22)", borderRadius: R_MD, padding: "6px 9px" }}>
              <I n="star" size="1em" gap="0.25em" fill="currentColor" />first<br />no repeats
            </span>
          </button>
          <div className="kg-ich-rail" role="list" aria-label={`Week menu with ${plannedCount} of ${DAYS} days planned`}>
            {weekDays.map((d, i) => {
              const isToday = weekOffset === 0 && i === todayIdx;
              const isPast = weekOffset === 0 && i < todayIdx;
              const dnum = String(d.getDate()).padStart(2, "0");
              const slot = week[i];
              const r = slot ? byId(slot.id) : null;
              if (!r) {
                const hint = pickDay === i ? "choosing…" : i === nextEmpty ? "pick a dish" : "free";
                return (
                  <div key={i} role="listitem" style={{ position: "relative" }}>
                    <button className="kg-ich-btn" onClick={() => pickFor(i)}
                      aria-label={`${DAY_FULL[i]} — nothing planned, pick a dish`}
                      style={{ width: "100%", minHeight: 150, borderRadius: R_MD,
                        border: `2px dashed ${pickDay === i || i === nextEmpty ? ACCENT : G_LINE}`,
                        background: pickDay === i ? "#EEF8F0" : "transparent", padding: "12px 12px", display: "flex", flexDirection: "column", gap: 8,
                        color: i === nextEmpty || pickDay === i ? ACCENT_DP : G_MUTED, textAlign: "left", opacity: isPast ? 0.6 : 1 }}>
                      <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                        <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.16em", color: isToday ? ACCENT_DP : undefined }}>
                          {DAY_ABBR[i]}{isToday ? " · TODAY" : ""}
                        </span>
                        <span style={{ fontSize: 11, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{dnum}</span>
                      </span>
                      <span style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, width: "100%" }}>
                        <Icon name="plus" size={24} stroke={2.2} />
                        <span style={{ fontSize: 12.5, fontWeight: 700 }}>{hint}</span>
                      </span>
                    </button>
                    <button className="kg-ich-btn" onClick={() => rollDay(i)}
                      aria-label={`Roll a random dish for ${DAY_FULL[i]}`}
                      title="Roll the dice — a random dish for this day"
                      style={{ position: "absolute", top: 6, right: 6, width: 32, height: 32, borderRadius: "50%",
                        border: "none", background: "#EEF8F0", color: ACCENT_DP, display: "grid", placeItems: "center",
                        boxShadow: SHADOW_SOFT, cursor: "pointer" }}>
                      <Icon name="dice" size={18} stroke={2} />
                    </button>
                  </div>
                );
              }
              const c = catById.get(slot.id) || "veg";
              const cz = cuisineOf(r.cuisine);
              const time = r.totalTime || r.prepTime;
              const src = leftoverSource(week, i);
              const feeds = src < 0 ? feedsDays(week, i) : [];
              const cooked = weekOffset === 0 && !!planDoc.cooked[`${thisWk.key}:${i}:${slot.id}`];
              return (
                <article key={i} role="listitem" className="kg-ich-day" onClick={() => openRecipe(slot.id, i)}
                  style={{ position: "relative", minHeight: 150, background: src >= 0 ? "#F3FAFB" : CARD, borderRadius: R_MD, padding: "12px 12px 10px",
                    display: "flex", flexDirection: "column", gap: 7, cursor: "pointer",
                    /* past days fade by colour, not opacity: see-through cards turn grey on the dark ground */
                    filter: isPast && !cooked ? "saturate(.45) contrast(.9)" : undefined,
                    boxShadow: weekOffset === 0 && i === hIdx ? `0 0 0 3px ${ACCENT}, ${SHADOW_SOFT}` : SHADOW_SOFT }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingRight: 60, color: "#C7A98F" }}>
                    <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.16em", color: isToday ? ACCENT_DP : INK_SOFT }}>
                      {DAY_ABBR[i]}{isToday ? " · TODAY" : ""}{cooked ? <Icon name="check" size="1.2em" stroke={2.6} style={{ marginLeft: 4, color: MATCHA_DP }} /> : null}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{dnum}</span>
                  </div>
                  <div className="kg-ich-clamp" style={{ fontSize: 13.5, fontWeight: 800, color: INK, lineHeight: 1.3, flex: "0 0 auto" }}>
                    <I n={cz.icon} />{r.title}
                  </div>
                  <div className="kg-ich-clamp" style={{ fontSize: 11.5, color: INK_SOFT, lineHeight: 1.5, flex: 1 }}>
                    {(r.ingredients || []).slice(0, 3).map(x => displayName(x.name || "").toLowerCase()).join(" · ")}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10.5, fontWeight: 800, letterSpacing: "0.1em", color: CAT_META[c].fg }}>
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: CAT_META[c].bar, flexShrink: 0 }} />
                    {CAT_META[c].label}{time && src < 0 ? ` · ${time}′` : ""}
                    <span style={{ marginLeft: "auto", color: INK_SOFT, letterSpacing: "0.04em", display: "inline-flex", alignItems: "center" }}><I n="users" gap="0.2em" />{slot.servings}</span>
                  </div>
                  {src >= 0 && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, alignSelf: "flex-start",
                      fontSize: 9.5, fontWeight: 800, letterSpacing: "0.1em", color: RAMUNE_DP,
                      background: "#E4F3F5", borderRadius: R_PILL, padding: "3px 8px" }}>
                      <Icon name="reheat" size={12} stroke={2.2} />LEFTOVERS FROM {DAY_ABBR[src]}
                    </span>
                  )}
                  {feeds.length > 0 && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, alignSelf: "flex-start",
                      fontSize: 9.5, fontWeight: 800, letterSpacing: "0.1em", color: "#C58A16",
                      background: "#FFF5DE", borderRadius: R_PILL, padding: "3px 8px" }}>
                      COOK {weekCooks[i]} · +{feeds.map(j => DAY_ABBR[j]).join("+")}
                    </span>
                  )}
                  <button className="kg-ich-btn" aria-label={`Re-roll "${r.title}" for ${DAY_FULL[i]}`}
                    onClick={e => { e.stopPropagation(); rollDay(i); }}
                    title="Re-roll the dice — swap this day for another random dish"
                    style={{ position: "absolute", top: 6, right: 34, width: 24, height: 24, borderRadius: "50%",
                      border: "none", background: "#EEF8F0", color: ACCENT_DP, display: "grid", placeItems: "center",
                      boxShadow: SHADOW_SOFT }}>
                    <Icon name="dice" size={15} stroke={2} />
                  </button>
                  <button className="kg-ich-btn" aria-label={`Remove "${r.title}" from ${DAY_FULL[i].toLowerCase()}`}
                    onClick={e => { e.stopPropagation(); removeAt(i); }}
                    style={{ position: "absolute", top: 6, right: 6, width: 24, height: 24, borderRadius: "50%",
                      border: "none", background: "#FFE9EC", color: AZUKI, fontSize: 14, lineHeight: 1,
                      fontWeight: 800, boxShadow: "0 2px 5px rgba(214,91,120,.28)" }}>×</button>
                </article>
              );
            })}
          </div>
        </section>
    );
  }

  // household servings (the default every NEW dinner starts at) + bento meter + clear
  function renderPorties() {
    const allSame = week.filter(Boolean).every(s => s.servings === servingsDefault);
    return (
        <section style={{ background: CARD, borderRadius: R_LG, padding: "13px 16px", boxShadow: SHADOW_SOFT }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span style={{ fontSize: 13.5, color: INK_SOFT, fontWeight: 800 }}>Household</span>
            <Stepper value={servingsDefault} min={1} max={MAX_SERVINGS} label="household servings"
              onChange={setServingsDefault} />
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
              <BentoMeter filled={plannedCount} cell={15} />
              {plannedCount > 0 && (
                <button className="kg-ich-btn" onClick={() => updateWeek(() => emptyWeek())}
                  style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL,
                    color: INK_SOFT, fontSize: 12.5, fontWeight: 800, padding: "8px 12px" }}>
                  Clear
                </button>
              )}
            </div>
          </div>
          <p style={{ fontSize: 12, color: INK_SOFT, margin: "8px 0 0", lineHeight: 1.5 }}>
            New dinners start at {servingsDefault} {servingsDefault === 1 ? "serving" : "servings"}. Guests one night? Tap that day and change just that one.
            {!allSame && plannedCount > 0 && (
              <button className="kg-ich-btn" onClick={() => updateWeek(w => w.map(s => (s ? { ...s, servings: servingsDefault } : s)))}
                style={{ marginLeft: 6, background: "transparent", border: "none", padding: 0, color: ACCENT_DP,
                  fontSize: 12, fontWeight: 800, textDecoration: "underline" }}>
                Set every day to {servingsDefault}
              </button>
            )}
          </p>
        </section>
    );
  }

  function renderRecent() {
    const items = history.slice(0, 8);
    if (!items.length) return null;
    return (
      <section style={{ background: CARD, borderRadius: R_LG, padding: "14px 16px 10px", boxShadow: SHADOW_SOFT }}>
        <SecTag onCard k="history" label="Recently cooked" right={`${history.length} IN THE LOG`} />
        {items.map(h => {
          const r = byId(h.recipeId);
          return (
            <button key={h.id} className="kg-ich-btn" onClick={() => r && openRecipe(r.id)} disabled={!r}
              style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 40, textAlign: "left",
                background: "transparent", border: "none", borderBottom: `1px solid ${LINE}`, padding: "4px 0", color: INK }}>
              <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: INK_SOFT, minWidth: 48, fontVariantNumeric: "tabular-nums" }}>{fmtISO(h.date)}</span>
              <span className="kg-ich-clamp1" style={{ flex: 1, fontSize: 13.5, fontWeight: 700 }}>{r?.favorite ? <I n="star" fill="currentColor" style={{ marginRight: "0.3em", color: "#E0A21B" }} /> : null}{h.title}</span>
              {h.servings ? <span style={{ fontSize: 11.5, fontWeight: 800, color: INK_SOFT, whiteSpace: "nowrap" }}><I n="users" gap="0.2em" />{h.servings}</span> : null}
            </button>
          );
        })}
      </section>
    );
  }

  // recipe library — big tap rows + the kept filters
  function renderLibrary() {
    return (
        <section ref={libRef} style={{ scrollMarginTop: 12 }}>
          <SecTag k="book" label="Library" right={loaded ? `${shown.length} RECIPES` : "LOADING…"} />
          {pickDay != null && (
            /* picking for one day — the next ＋ lands there */
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, background: "#EEF8F0",
              border: `2px solid ${ACCENT}`, borderRadius: R_LG, padding: "10px 12px", margin: "0 0 12px" }}>
              <Icon name="plan" size={22} stroke={2} />
              <span style={{ flex: 1, fontSize: 13.5, fontWeight: 800, color: ACCENT_DP, lineHeight: 1.4 }}>
                Choosing for {DAY_FULL[pickDay].toLowerCase()} {fmtD(weekDays[pickDay])} — tap + on a dish
              </span>
              <button className="kg-ich-btn" onClick={() => setPickDay(null)}
                style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT,
                  fontSize: 12.5, fontWeight: 800, minHeight: 36, padding: "6px 12px" }}>Cancel</button>
            </div>
          )}

          {/* ── photo inbox: photographed recipe pages still waiting ──
              Deliberately one small card, not its own mode: it is a queue, not a
              workbench. Ichikawa (a Claude Code session) converts them later. */}
          {photoInbox.length > 0 && (
            <div className="kg-ich-card" style={{ background: CARD, borderRadius: R_LG, padding: "12px 12px 10px",
              marginBottom: 12, boxShadow: SHADOW_SOFT, border: `2px dashed #BFE3C9` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                <Icon name="camera" size={18} stroke={2} />
                <span style={{ fontFamily: F_DISPLAY, fontSize: 14, fontWeight: 800, color: INK }}>
                  {photoInbox.length} photo{photoInbox.length === 1 ? "" : "s"} waiting to be read
                </span>
              </div>
              <div className="kg-ich-chiprow" role="list" aria-label="photos in the queue"
                style={{ alignItems: "flex-start" }}>
                {photoInbox.map(p => {
                  const pickIdx = photoPicked.indexOf(p.id); // -1 when not picked
                  const picked = pickIdx >= 0;
                  return (
                  <div key={p.id} role="listitem" style={{ position: "relative", width: 84, flexShrink: 0 }}>
                    {/* the thumbnail itself is the pick toggle — tapping a page
                        adds it to the next recipe, tapping again takes it out */}
                    <button className="kg-ich-btn" onClick={() => togglePhotoPick(p.id)}
                      aria-pressed={picked} disabled={photoConvBusy}
                      aria-label={`${picked ? "unpick" : "pick"} photo${p.note ? ` (${p.note})` : ""}`}
                      style={{ position: "relative", display: "block", width: 84, height: 84, padding: 0,
                        borderRadius: R_MD, overflow: "hidden", cursor: photoConvBusy ? "wait" : "pointer",
                        background: `linear-gradient(150deg, ${RICE2}, #CDEBD6)`, boxShadow: SHADOW_SOFT,
                        border: picked ? `3px solid ${MATCHA_DP}` : "3px solid transparent" }}>
                      <img src={`/api/recipes/photo/${encodeURIComponent(p.id)}/image`} alt={p.note || "photographed recipe"}
                        loading="lazy" onError={e => { e.currentTarget.style.display = "none"; }}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
                      {/* the number, not just a tick: with two pages it says which
                          one is page 1 and which is page 2 */}
                      {picked && (
                        <span aria-hidden="true" style={{ position: "absolute", left: 4, bottom: 4, minWidth: 20, height: 20,
                          borderRadius: 10, background: MATCHA_DP, color: "#fff", fontSize: 11.5, fontWeight: 800,
                          lineHeight: "20px", textAlign: "center", padding: "0 5px" }}>{pickIdx + 1}</span>
                      )}
                    </button>
                    <button className="kg-ich-btn" onClick={() => handleDeletePhoto(p.id)} disabled={photoConvBusy}
                      aria-label={`delete photo${p.note ? ` (${p.note})` : ""}`}
                      style={{ position: "absolute", top: 4, right: 4, width: 24, height: 24, borderRadius: "50%",
                        border: "none", background: "rgba(255,255,255,.9)", color: AZUKI, fontSize: 12,
                        fontWeight: 800, lineHeight: 1, padding: 0, display: "grid", placeItems: "center" }}><Icon name="close" size={14} stroke={2.6} /></button>
                    {p.note && (
                      <div title={p.note} style={{ fontSize: 10.5, fontWeight: 700, color: INK_SOFT, marginTop: 4,
                        lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {p.note}
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>

              {photoConvErr && (
                <div role="alert" style={{ background: "#FFECEF", color: AZUKI, fontSize: 12.5, fontWeight: 700,
                  borderRadius: R_MD, padding: "9px 12px", lineHeight: 1.5, marginTop: 10 }}>
                  <I n={photoConvDup ? "book" : "alert"} />{photoConvErr}
                  {/* two dishes really can share a name — the refusal must not be
                      a dead end, and the reading is already paid for */}
                  {photoConvDup?.pending && (
                    <button className="kg-ich-btn" onClick={() => handlePhotosToRecipe(photoConvDup.pending)}
                      disabled={photoConvBusy}
                      style={{ display: "block", marginTop: 8, background: "#fff", border: `2px solid ${AZUKI}`,
                        borderRadius: R_PILL, color: AZUKI, fontSize: 12.5, fontWeight: 800, minHeight: 40,
                        padding: "8px 14px", cursor: photoConvBusy ? "wait" : "pointer" }}>
                      Save it anyway
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                <p style={{ flex: "1 1 140px", fontSize: 11.5, color: G_MUTED, margin: 0, lineHeight: 1.5 }}>
                  {photoPicked.length > 1
                    ? `${photoPicked.length} pages → one recipe`
                    : "Tap the pages of one dish, then read them"}
                </p>
                <button className="kg-ich-btn" onClick={handlePhotosToRecipe}
                  disabled={photoConvBusy || !photoPicked.length}
                  style={{ background: photoConvBusy || !photoPicked.length ? "#CDE9D5" : MATCHA_DP, border: "none",
                    borderRadius: R_PILL, color: "#fff", fontSize: 13.5, fontWeight: 800, minHeight: 44,
                    padding: "10px 18px", boxShadow: photoConvBusy || !photoPicked.length ? "none" : SHADOW_SOFT,
                    cursor: photoConvBusy || !photoPicked.length ? "not-allowed" : "pointer" }}>
                  {photoConvBusy ? "Reading…" : <><I n="sparkle" />Make a recipe</>}
                </button>
              </div>
            </div>
          )}

          {/* keyword search + add, side by side */}
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
              <span aria-hidden="true" style={{ position: "absolute", left: 16, top: "50%",
                transform: "translateY(-50%)", fontSize: 15, pointerEvents: "none", color: INK_SOFT, display: "inline-flex" }}><Icon name="search" size={18} stroke={2.1} /></span>
              <input type="text" className="kg-ich-search-input" ref={searchRef} value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search by name, ingredient or tag…" />
              {search && (
                <button className="kg-ich-btn" onClick={() => setSearch("")} aria-label="clear search"
                  style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)",
                    width: 34, height: 34, borderRadius: "50%", border: "none", background: "transparent",
                    color: INK_SOFT, fontSize: 15, lineHeight: 1, display: "grid", placeItems: "center", padding: 0 }}>
                  <Icon name="close" size={18} stroke={2.2} />
                </button>
              )}
            </div>
            <button className="kg-ich-btn" onClick={() => { setAddErr(null); setPhotoErr(null); setPhotoOk(null); setAddOpen(true); }}
              aria-label="Add a recipe" title="Add a recipe — link or photo"
              style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 48,
                padding: "0 14px", background: "#fff", border: `2px solid ${MATCHA}`, borderRadius: R_PILL,
                color: MATCHA_DP, fontWeight: 800, fontSize: 13.5, boxShadow: SHADOW_SOFT, whiteSpace: "nowrap" }}>
              <Icon name="plus" size={18} stroke={2.4} />Add
            </button>
          </div>

          {/* protein (main-ingredient) chips, led by the ★ favourites toggle */}
          <div className="kg-ich-chiprow" role="group" aria-label="filter by protein">
            <button className="kg-ich-chip" onClick={() => setFavOnly(v => !v)} aria-pressed={favOnly}
              style={{ background: favOnly ? TAMAGO : "#fff", border: "none", borderRadius: R_PILL,
                color: favOnly ? INK : INK_SOFT, fontSize: 13, fontWeight: 800, padding: "8px 13px",
                whiteSpace: "nowrap", flexShrink: 0, boxShadow: favOnly ? "0 6px 14px rgba(255,206,99,.45)" : SHADOW_SOFT }}>
              <I n="star" fill={favOnly ? "currentColor" : "none"} />Favourites
            </button>
            <button className="kg-ich-chip" onClick={() => setHidePlanned(v => !v)} aria-pressed={hidePlanned}
              title="Hide dishes already planned this week"
              style={{ background: hidePlanned ? ACCENT : "#fff", border: "none", borderRadius: R_PILL,
                color: hidePlanned ? "#fff" : INK_SOFT, fontSize: 13, fontWeight: 800, padding: "8px 13px",
                whiteSpace: "nowrap", flexShrink: 0,
                boxShadow: hidePlanned ? "0 6px 14px rgba(95,174,119,.30)" : SHADOW_SOFT }}>
              <I n="plan" />Not planned
            </button>
            <button className="kg-ich-chip" onClick={() => setQuickOnly(v => !v)} aria-pressed={quickOnly}
              title={`Only dishes ready in ${QUICK_MIN} minutes or less`}
              style={{ background: quickOnly ? ACCENT : "#fff", border: "none", borderRadius: R_PILL,
                color: quickOnly ? "#fff" : INK_SOFT, fontSize: 13, fontWeight: 800, padding: "8px 13px",
                whiteSpace: "nowrap", flexShrink: 0,
                boxShadow: quickOnly ? "0 6px 14px rgba(95,174,119,.30)" : SHADOW_SOFT }}>
              <I n="timer" />≤ {QUICK_MIN}′
            </button>
            {CATEGORY_FILTERS.map(c => {
              const on = cat === c.key;
              return (
                <button key={c.key} className="kg-ich-chip" onClick={() => setCat(c.key)} aria-pressed={on}
                  style={{ background: on ? ACCENT : "#fff", border: "none", borderRadius: R_PILL,
                    color: on ? "#fff" : INK_SOFT, fontSize: 13, fontWeight: 800, padding: "8px 13px",
                    whiteSpace: "nowrap", flexShrink: 0,
                    boxShadow: on ? "0 6px 14px rgba(95,174,119,.30)" : SHADOW_SOFT }}>
                  {c.icon ? <><I n={c.icon} />{c.label}</> : c.label}
                </button>
              );
            })}
          </div>

          {/* starch (secondary-ingredient) chips */}
          <div className="kg-ich-chiprow" role="group" aria-label="filter by starch">
            <span style={{ fontSize: 11.5, fontWeight: 800, color: G_MUTED, alignSelf: "center", flexShrink: 0, letterSpacing: "0.12em" }}>STARCH</span>
            {STARCH_FILTERS.map(c => {
              const on = starch === c.key;
              return (
                <button key={c.key} className="kg-ich-chip" onClick={() => setStarch(c.key)} aria-pressed={on}
                  style={{ background: on ? RAMUNE : "#fff", border: "none", borderRadius: R_PILL,
                    color: on ? INK : INK_SOFT, fontSize: 12.5, fontWeight: 800, padding: "7px 11px",
                    whiteSpace: "nowrap", flexShrink: 0,
                    boxShadow: on ? "0 6px 14px rgba(95,174,119,.30)" : SHADOW_SOFT }}>
                  {c.label}
                </button>
              );
            })}
          </div>

          {/* time chips removed — the "cooking time" filter is gone (12) */}

          {/* sort row removed (13DEC26) — the list is always A–Z */}

          {!loaded && loadingCard}
          {loaded && shown.length === 0 && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "48px 0", color: G_MUTED }}>
              <Mascot type="onigiri" size={72} bob={false} />
              <span style={{ fontSize: 15, fontWeight: 700 }}>No recipes found</span>
            </div>
          )}

          {/* recipe rows — whole row taps; + / stepper on the thumb side.
              (.kg-ich-lib-list: the desk regrids this into recipe cards) */}
          <div className="kg-ich-lib-list" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {loaded && shown.map(r => {
              const onDays = daysOf(r.id);
              const inPlan = onDays.length > 0;
              const full   = pickDay == null && firstEmptyDay(week) < 0;
              const cz     = cuisineOf(r.cuisine);
              const time   = r.totalTime || r.prepTime;
              const c      = catById.get(r.id) || "veg";
              const target = pickDay != null ? DAY_ABBR[pickDay] : (firstEmptyDay(week, weekOffset === 0 ? todayIdx : 0) >= 0
                ? DAY_ABBR[firstEmptyDay(week, weekOffset === 0 ? todayIdx : 0)] : "");
              return (
                <SwipeDelete key={r.id} radius={R_LG} bg={CARD}
                  shadow={inPlan ? `0 0 0 3px ${ACCENT}, ${SHADOW_SOFT}` : SHADOW_SOFT}
                  onDelete={() => handleRemove(r)}
                  ariaLabel={`Remove "${r.title}" from the library`}>
                <article className="kg-ich-card"
                  style={{ display: "flex", alignItems: "center", gap: 12, background: CARD, borderRadius: R_LG,
                    padding: "10px 12px", minHeight: 92 }}>
                  {/* thumb — real photo falls back to the pastel emoji tile */}
                  <div onClick={() => openRecipe(r.id)} style={{ position: "relative", width: 72, height: 72, flexShrink: 0,
                    borderRadius: R_MD, overflow: "hidden", cursor: "pointer",
                    background: `linear-gradient(150deg, ${cz.a}, ${cz.b})`,
                    display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Icon name={cz.icon} size={36} stroke={1.7} style={{ color: INK, opacity: .8 }} />
                    {r.image && (
                      <img src={r.image} alt="" loading="lazy"
                        onError={e => { e.currentTarget.style.display = "none"; }}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
                    )}
                  </div>
                  {/* title + meta — taps open the recipe sheet */}
                  <div onClick={() => openRecipe(r.id)} style={{ flex: 1, minWidth: 0, cursor: "pointer" }}>
                    <div className="kg-ich-clamp kg-ich-title" style={{ fontFamily: F_DISPLAY, fontSize: 14.5, fontWeight: 800, color: INK, lineHeight: 1.3 }}>
                      {r.title}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10.5, fontWeight: 800, flexWrap: "wrap",
                      letterSpacing: "0.12em", marginTop: 4, color: CAT_META[c].fg }}>
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: CAT_META[c].bar, flexShrink: 0 }} />
                      {CAT_META[c].label}{time ? ` · ${time}′` : ""}
                      {inPlan && (
                        <span style={{ color: "#fff", background: ACCENT, borderRadius: R_PILL, padding: "1px 7px", letterSpacing: "0.08em" }}>
                          {onDays.map(i => DAY_ABBR[i]).join("·")}
                        </span>
                      )}
                    </div>
                  </div>
                  {/* controls: ★, ＋ (to the chosen / next free day) */}
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, flexShrink: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <button className="kg-ich-btn" onClick={() => toggleFavorite(r)} aria-pressed={!!r.favorite}
                        aria-label={r.favorite ? `Unstar "${r.title}"` : `Star "${r.title}" as a favourite`}
                        title={r.favorite ? "Favourite — tap to unstar" : "Mark as favourite"}
                        style={{ width: 36, height: 36, borderRadius: "50%", border: "none", background: r.favorite ? "#FFF3D1" : "transparent",
                          color: r.favorite ? "#E0A21B" : "#C7A98F", fontSize: 19, lineHeight: 1, padding: 0, display: "grid", placeItems: "center" }}>
                        <Icon name="star" size={20} stroke={1.9} fill={r.favorite ? "currentColor" : "none"} />
                      </button>
                      <button className="kg-ich-btn" onClick={() => addToPlan(r.id)} disabled={full}
                        title={full ? "The week is full" : `On ${target}`} aria-label={`Put "${r.title}" on ${target || "the week"}`}
                        style={{ minWidth: 44, height: 44, borderRadius: R_PILL, padding: "0 10px",
                          border: "none", background: pickDay != null ? ACCENT : "#fff",
                          color: full ? "#D8C4B0" : pickDay != null ? "#fff" : ACCENT_DP, fontSize: pickDay != null ? 12.5 : 22, lineHeight: 1, fontWeight: 800,
                          boxShadow: SHADOW_SOFT, cursor: full ? "not-allowed" : "pointer", opacity: full ? 0.6 : 1, whiteSpace: "nowrap" }}>
                        {pickDay != null ? <><I n="plus" gap="0.2em" />{target}</> : <Icon name="plus" size={22} stroke={2.4} style={{ verticalAlign: "middle" }} />}
                      </button>
                    </div>
                  </div>
                </article>
                </SwipeDelete>
              );
            })}
          </div>
        </section>
    );
  }

  // The phone PLAN page — pure week builder now (the library moved to its own 皿 tab).
  // Pantry jar + back to Kage-gumi — in the slim header, or on the band's top row.
  function renderHeadButtons() {
    return (
      <>
        {/* Pantry is no longer a tab (the Quick list took its slot), so the jar
            lives up here on both phone and desk. */}
        <button className="kg-ich-btn" onClick={() => setShowPantry(true)} aria-label="Open your pantry" title="Your pantry"
          style={{ height: 38, borderRadius: R_PILL, background: "#fff", border: "none", padding: "0 11px",
            color: MATCHA_DP, fontSize: 13, fontWeight: 800, lineHeight: 1, boxShadow: SHADOW_SOFT, whiteSpace: "nowrap",
            display: "inline-flex", alignItems: "center", gap: 5 }}>
          <Icon name="jar" size={19} stroke={2} />{pantry.length ? pantry.length : ""}
        </button>
        {onExit && (
          <button className="kg-ich-btn" onClick={onExit} aria-label="back to Kage-gumi" title="Back to Kage-gumi"
            style={{ width: 38, height: 38, borderRadius: "50%", background: "#fff", border: "none",
              color: MATCHA_DP, fontSize: 17, fontWeight: 800, lineHeight: 1, boxShadow: SHADOW_SOFT, display: "grid", placeItems: "center", padding: 0 }}>
            <Icon name="back" size={20} stroke={2.2} />
          </button>
        )}
      </>
    );
  }

  // The slim header — wordmark + pantry + back. On the desk it sits above the
  // columns; on the phone it scrolls with the page (it is NOT sticky).
  function renderHeader() {
    return (
      <header style={{ flexShrink: 0, position: "relative", zIndex: 2, display: "flex", alignItems: "center", gap: 12,
        padding: "10px 16px", borderBottom: `1px solid ${LINE}`,
        background: "linear-gradient(160deg,#FFFDFB,#FFF0E4)", boxShadow: SHADOW_SOFT }}>
        <Mark size={40} />
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: "1 1 auto", overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span style={{ fontFamily: F_DISPLAY, fontSize: 17, fontWeight: 800, letterSpacing: 0.4, color: INK, whiteSpace: "nowrap" }}>
              Ichi<span style={{ color: MATCHA_DP }}>kawa</span>
            </span>
          </div>
          <span className="kg-ich-clamp1" style={{ fontSize: 11, color: INK_SOFT, fontWeight: 600 }}>
            {loaded ? `${recipes.length} recipes` : "loading…"}
          </span>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          {/* the week number is on the week menu too — the phone header has no room for both */}
          {wide && (
            <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.14em", color: INK_SOFT, whiteSpace: "nowrap" }}>
              WEEK {weekNr}
            </span>
          )}
          {renderHeadButtons()}
        </div>
      </header>
    );
  }

  // The matcha band (Raiden's sky band, Ichikawa's colours): where this week stands and the one
  // thing to do next. The drawn basket sits on the right where Raiden's cloud does. Plan screen only.
  // `buttons` puts pantry + back on its top row — on the phone the band replaces the slim header.
  function renderBand({ buttons }) {
    const planned = thisWeek.filter(Boolean).length;
    const open = DAYS - planned;
    const big = !loaded ? "…"
      : planned === 0 ? "Nothing planned yet"
      : open === 0 ? "Your week is planned"
      : `${open} ${open === 1 ? "evening" : "evenings"} to plan`;
    return (
      <header className="kg-ich-band">
        <span className="kg-ich-band-mark" aria-hidden="true"><Mark size={84} /></span>
        {/* phone only: on the desk the slim header above already carries the wordmark + buttons */}
        {buttons && (
          <div className="mark">
            <span>Ichikawa</span>
            <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>{renderHeadButtons()}</span>
          </div>
        )}
        <div className="lbl">Week {thisWk.week}{loaded && planned ? ` · ${planned} of ${DAYS} dinners planned` : " · your dinners"}</div>
        <div className="big">{big}</div>
        {loaded && open === 0 ? (
          <button type="button" className="kg-ich-btn kg-ich-band-btn" onClick={() => { setMode("shop"); setDeskSide("shop"); }}>
            <Icon name="basket" size={18} stroke={2.2} />See the groceries
          </button>
        ) : (
          <button type="button" className="kg-ich-btn kg-ich-band-btn" onClick={() => setWeekStartOpen(true)} disabled={!loaded}>
            <Icon name="plus" size={18} stroke={2.4} />{planned ? "Plan the rest" : "Start a week plan"}
          </button>
        )}
      </header>
    );
  }

  function renderPlan() {
    return (
      <div style={PANE}>
        {renderOffline()}
        {renderTonight()}
        {renderWeekRail()}
        {renderPorties()}
        {renderRecent()}
      </div>
    );
  }

  /* ═══════════════════ 貯 PANTRY — the shelf job (own mode tab) ═══════════════════ */
  function renderPantry() {
    return (
      <div style={PANE}>
        <SecTag k="jar" label="Pantry" right={pantry.length ? `${pantry.length} ${pantry.length === 1 ? "LINE" : "LINES"}` : "EMPTY SHELVES"} />
        <PantryView store={store} items={pantry} today={today} pins={aislePins}
          onSet={(key, qty) => savePantry(cur => setStock(cur, key, qty, today))}
          onRemove={key => savePantry(cur => removeStock(cur, key))}
          onRemoveMany={keys => savePantry(cur => keys.reduce((acc, k) => removeStock(acc, k), cur))}
          onAdd={line => savePantry(cur => addStock(cur, [line], today))}
          inputRef={pantryAddRef} />
      </div>
    );
  }

  /* ═══════════════════ 買 SHOP — the aisle job ═══════════════════ */
  // The Checklist / Full list switch — Checklist is the bare list for standing in
  // the aisle; Full list keeps the add form and put-away.
  function renderShopToggle() {
    const seg = on => ({
      flex: 1, minHeight: 34, borderRadius: R_PILL, border: "none", padding: "5px 12px",
      background: on ? ACCENT : "transparent", color: on ? "#fff" : INK_SOFT,
      fontSize: 12.5, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
      transition: "background .15s ease",
    });
    return (
      <div style={{ display: "flex", gap: 8, alignItems: "stretch", margin: "0 0 12px" }}>
        <div role="tablist" aria-label="Shopping view" style={{ display: "flex", gap: 4, background: "#fff", flex: 1,
          borderRadius: R_PILL, padding: 3, boxShadow: SHADOW_SOFT }}>
          <button role="tab" aria-selected={checking} className="kg-ich-btn" onClick={() => setChecking(true)} style={seg(checking)}>
            <Icon name="check" size={15} stroke={2.4} />Checklist
          </button>
          <button role="tab" aria-selected={!checking} className="kg-ich-btn" onClick={() => setChecking(false)} style={seg(!checking)}>
            <Icon name="list" size={15} stroke={2} />Full list
          </button>
        </div>
        <button type="button" className="kg-ich-btn" onClick={() => syncAll()} aria-label="Sync the checklist"
          title="Pull the latest ticks from the other device"
          style={{ flexShrink: 0, width: 40, minHeight: 40, padding: 0, borderRadius: R_PILL, border: "none",
            background: "#fff", color: ACCENT_DP, boxShadow: SHADOW_SOFT, display: "grid", placeItems: "center" }}>
          <Icon name="refresh" size={17} stroke={2.2} className={syncing ? "kg-ich-spin" : ""} />
        </button>
      </div>
    );
  }

  // Checking view — the list and nothing else. A finished aisle folds to its
  // header (tap to reopen); the empty-zone strip, drag, per-aisle +,
  // add form, share and put-away all live in the full list.
  function renderCheckingList() {
    const total = toBuy.length;
    if (!loaded) return loadingCard;
    if (total === 0) {
      return (
        <div style={{ background: CARD, borderRadius: R_LG, padding: "36px 20px", boxShadow: SHADOW_SOFT,
          display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center", color: INK_SOFT }}>
          <Mascot type="cat" size={72} />
          <span style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.6, maxWidth: "34ch" }}>
            {covered.length
              ? "Nothing to buy — the kitchen already answers this list."
              : "The list is empty. Switch to the full list to add something."}
          </span>
          <button className="kg-ich-btn" onClick={() => setChecking(false)}
            style={{ background: ACCENT, border: "none", borderRadius: R_PILL, color: "#fff",
              fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 22px", boxShadow: SHADOW_SOFT }}>
            <I n="list" />Open the full list
          </button>
        </div>
      );
    }
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {route.stops.map((s, i) => {
          const done = s.items.every(it => aisleChecked.has(keyOf(it)));
          const zid = s.zone.id;
          const folded = done && !openAisles.has(zid);
          const numBadge = { flex: "0 0 24px", width: 24, height: 24, borderRadius: "50%",
            background: done ? MATCHA_DP : ACCENT, color: "#fff", fontSize: 13, fontWeight: 800,
            display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 6px rgba(116,190,137,.5)" };
          return (
            <div key={zid} data-ich-zone={zid} style={{ background: CARD, borderRadius: R_LG, overflow: "hidden",
              boxShadow: done ? `0 0 0 2px ${MATCHA_DP}, ${SHADOW_SOFT}` : SHADOW_SOFT }}>
              {done ? (
                <button className="kg-ich-btn" onClick={() => toggleOpenAisle(zid)} aria-expanded={!folded}
                  title={folded ? `Reopen ${s.zone.label}` : `Fold ${s.zone.label}`}
                  style={{ width: "100%", display: "flex", alignItems: "center", gap: 9, minHeight: 52,
                    border: "none", background: "#E8F6EC", color: INK, padding: "10px 14px", textAlign: "left" }}>
                  <span style={numBadge}>{i + 1}</span>
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontFamily: F_DISPLAY, fontSize: 15, color: MATCHA_DP }}>
                    <I n={zoneIcon(s.zone)} />{s.zone.label}
                  </span>
                  <Icon name="next" size={16} stroke={2.4} style={{ color: MATCHA_DP, transform: folded ? "rotate(90deg)" : "rotate(-90deg)", transition: "transform .15s ease" }} />
                </button>
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 9, minHeight: 52, padding: "10px 14px" }}>
                  <span style={numBadge}>{i + 1}</span>
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 800, fontFamily: F_DISPLAY, fontSize: 15, color: INK }}>
                    <I n={zoneIcon(s.zone)} />{s.zone.label}
                  </span>
                </div>
              )}
              {!folded && (
                <div style={{ padding: "0 8px 6px" }}>
                  {s.items.map((it, j) => {
                    const key = keyOf(it);
                    const on = aisleChecked.has(key);
                    return (
                      <SwipeDelete key={`${key}_${j}`} onDelete={() => deleteShoppingLine(it)} bg={CARD}
                        ariaLabel={`Remove ${it.name} from the list`}>
                        <label className={`kg-ich-gitem${on ? " kg-ich-gitem--on" : ""}`}>
                          <input type="checkbox" checked={on} onChange={() => toggleAisle(key)} />
                          <span className="kg-ich-gnm">{it.name}</span>
                          {FRESH_ZONES.has(s.zone.id) && it.days && it.days.length > 0 && (
                            <span title="needed on" style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.06em", color: "#C58A16",
                              background: "#FFF5DE", borderRadius: 10, padding: "2px 7px", whiteSpace: "normal", textAlign: "center",
                              lineHeight: 1.5, flexShrink: 1, minWidth: 0, fontVariantNumeric: "tabular-nums" }}>
                              {[...it.days].sort((x, y) => x - y).map(dd => (spanDates[dd] ? fmtDM(spanDates[dd]) : "")).filter(Boolean).join(" · ")}
                            </span>
                          )}
                          {it.qty ? (
                            <span style={{ fontSize: 13.5, fontWeight: 800, color: ACCENT_DP, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                              {fmtAmount(it.qty, it.unit)}
                            </span>
                          ) : null}
                        </label>
                      </SwipeDelete>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "4px 4px 0" }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.18em", color: INK_SOFT }}>
            {allDone ? "ROUND COMPLETE" : "WALKING ORDER · JUMBO GENT"}
          </span>
          <span style={{ fontSize: 14, fontWeight: 800, color: INK, fontVariantNumeric: "tabular-nums" }}>{checkedCount} / {total}</span>
        </div>
        {allDone && (
          <div style={{ background: CARD, borderRadius: R_LG, padding: "22px 20px", boxShadow: SHADOW_SOFT,
            display: "flex", alignItems: "center", gap: 14, animation: "ichPop .25s ease" }}>
            <Mascot type="cat" size={58} />
            <div>
              <div style={{ fontFamily: F_DISPLAY, fontSize: 16, fontWeight: 800, color: MATCHA_DP }}><I n="party" />Round complete!</div>
              <div style={{ fontSize: 13, color: INK_SOFT, lineHeight: 1.55 }}>Everything's in — the scout stamps your card and walks you to the checkout.</div>
            </div>
            <Paw size={26} color={ACCENT_DP} className="kg-ich-stamp" style={{ marginLeft: "auto", flexShrink: 0 }} />
          </div>
        )}
      </div>
    );
  }

  // ── Quick list — the one-off, not-from-the-plan list. Same aisle-ordered
  //    checklist shape as the week list, minus the pantry/plan hooks: items you
  //    typed or scanned, tick them off, clear at the end of the trip. ────────
  function renderQuick() {
    const total = quickItems.length;
    const done = quickItems.filter(it => quickChecked.has(keyOf(it))).length;
    const parsedScan = scanText != null ? parseBulkList(scanText) : [];
    return (
      <div style={PANE}>
        <SecTag k="cart" label="Quick list" right={total ? `${done} / ${total} IN THE CART` : "ONE-OFF TRIP"} />
        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
          {/* 150px basis (not 220) so Add by hand, Say it and Scan share one row on a phone */}
          <div className="kg-ich-addwrap" style={{ flex: "1 1 150px" }}>
            <ShopAddForm onAdd={line => addQuick([line])} onAddMany={addQuick}
              open={quickAddOpen} onOpenChange={setQuickAddOpen} />
          </div>
          <button type="button" className="kg-ich-btn" onClick={toggleVoice} aria-pressed={listening}
            aria-label={listening ? "Stop listening" : "Say a list out loud"} title={listening ? "Stop listening" : "Say a list out loud"}
            style={{ background: listening ? MATCHA_DP : "#fff", border: `2px solid ${listening ? MATCHA_DP : LINE}`, borderRadius: R_PILL,
              color: listening ? "#fff" : ACCENT_DP, fontSize: 13.5, fontWeight: 800, minHeight: 44, minWidth: 44, padding: "10px 12px",
              whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
              animation: listening ? "ichListen 1.2s ease-in-out infinite" : "none" }}>
            <Icon name={listening ? "close" : "mic"} size={16} stroke={2.2} />
          </button>
          <label className="kg-ich-btn" aria-label="Scan a list from a photo" title="Scan a list from a photo"
            style={{ position: "relative", background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL,
              color: ACCENT_DP, fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 16px", whiteSpace: "nowrap",
              display: "inline-flex", alignItems: "center", gap: 6, cursor: scanBusy ? "not-allowed" : "pointer", opacity: scanBusy ? .6 : 1 }}>
            <Icon name="camera" size={16} stroke={2} />{scanBusy ? "Reading…" : "Scan a list"}
            <input ref={quickFileRef} type="file" accept="image/*" disabled={scanBusy}
              onChange={e => { const f = e.target.files && e.target.files[0]; if (f) handleScanFile(f); e.target.value = ""; }}
              style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }} />
          </label>
        </div>

        {scanErr && (
          <div role="alert" style={{ background: "#FFECEF", color: AZUKI, fontSize: 13, fontWeight: 700,
            borderRadius: R_MD, padding: "10px 13px", lineHeight: 1.5, marginBottom: 12 }}>
            <I n="alert" />{scanErr}
          </div>
        )}

        {scanText != null && (
          <div style={{ background: CARD, borderRadius: R_LG, padding: 12, boxShadow: SHADOW_SOFT, marginBottom: 14 }}>
            {scanSource === "voice"
              ? <SecTag onCard k="mic" label={listening ? "Listening — say your items" : "Spoken list — check before adding"} />
              : <SecTag onCard k="camera" label="Scanned list — check before adding" />}
            <textarea value={scanText} onChange={e => setScanText(e.target.value)} rows={6} readOnly={listening}
              placeholder={scanSource === "voice" ? ["Say: twee citroenen, verse dille en 500 gram kip", "— or tap here and use the keyboard mic"].join("\n") : undefined}
              aria-label={scanSource === "voice" ? "Spoken items, one per line" : "Scanned items, one per line"}
              style={{ width: "100%", boxSizing: "border-box", minHeight: 44, borderRadius: R_SM, border: `2px solid ${LINE}`,
                background: "#fff", color: INK, fontFamily: F_ROUND, fontSize: 16, fontWeight: 700, padding: "8px 12px",
                resize: "vertical", lineHeight: 1.5 }} />
            <div style={{ fontSize: 12, color: INK_SOFT, margin: "6px 2px 0", lineHeight: 1.5 }}>
              {parsedScan.length
                ? `${parsedScan.length} ${parsedScan.length === 1 ? "item" : "items"} — fix any spelling the ${scanSource === "voice" ? "mic" : "scan"} got wrong, then add.`
                : "An amount at the start is read (500 g, 2, ½ l); no amount = grab some."}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button type="button" className="kg-ich-btn" disabled={!parsedScan.length} onClick={confirmScan}
                style={{ flex: 1, background: parsedScan.length ? MATCHA_DP : "#DFD3C8", border: "none", borderRadius: R_PILL,
                  color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 20px" }}>
                <I n="plus" />{parsedScan.length > 1 ? `Add ${parsedScan.length} to the list` : "Add to the list"}
              </button>
              <button type="button" className="kg-ich-btn" onClick={() => setScanText(null)}
                style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT,
                  fontSize: 13.5, fontWeight: 800, minHeight: 48, padding: "12px 18px" }}>
                Discard
              </button>
            </div>
          </div>
        )}

        {!loaded ? loadingCard : total === 0 ? (
          <div style={{ background: CARD, borderRadius: R_LG, padding: "36px 20px", boxShadow: SHADOW_SOFT,
            display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center", color: INK_SOFT }}>
            <Mascot type="cat" size={72} />
            <span style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.6, maxWidth: "34ch" }}>
              Nothing on the quick list yet. Add something by hand, or scan a list from a photo.
            </span>
          </div>
        ) : (
          <>
            <section style={{ background: CARD, borderRadius: R_LG, padding: "14px 12px 12px", boxShadow: SHADOW_SOFT }}>
              {quickRoute.stops.map((s, i) => {
                const zoneDone = s.items.every(it => quickChecked.has(keyOf(it)));
                const zid = s.zone.id;
                const isOver = drag && drag.over === zid && drag.from !== zid;
                return (
                  <div key={zid} data-ich-zone={zid}
                    style={{ border: `${isOver ? 2 : 1}px solid ${isOver ? MATCHA_DP : LINE}`, borderRadius: 14,
                      padding: isOver ? "9px 12px" : "10px 13px", marginBottom: 10,
                      background: isOver ? "#E8F6EC" : "#FFFCF8", transition: "background .12s ease" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 9, fontWeight: 800, fontFamily: F_DISPLAY, fontSize: 15 }}>
                      <span style={{ flex: "0 0 24px", width: 24, height: 24, borderRadius: "50%", background: zoneDone ? MATCHA_DP : ACCENT, color: "#fff",
                        fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center",
                        boxShadow: "0 2px 6px rgba(116,190,137,.5)" }}>{i + 1}</span>
                      <span style={{ color: zoneDone ? MATCHA_DP : INK, minWidth: 0 }}><I n={zoneIcon(s.zone)} />{s.zone.label}</span>
                    </div>
                    {s.items.map((it, j) => {
                      const key = keyOf(it);
                      const on = quickChecked.has(key);
                      const dragging = drag && drag.from === zid && drag.name === it.name;
                      const spot = drag && !dragging && drag.over === zid && drag.overIdx === j;
                      return (
                        <SwipeDelete key={`${key}_${j}`} onDelete={() => removeQuickLine(it.name, it.unit)} bg="#FFFCF8"
                          ariaLabel={`Remove ${it.name} from the quick list`} style={{ marginTop: j === 0 ? 8 : 4 }}>
                          <label data-ich-idx={j} className={`kg-ich-gitem${on ? " kg-ich-gitem--on" : ""}`}
                            style={dragging ? { opacity: 0.35 }
                              : spot ? { boxShadow: `inset 0 ${drag.before ? 3 : -3}px 0 ${MATCHA_DP}` } : undefined}>
                            <span role="button" tabIndex={-1} aria-label={`Drag ${it.name} to reorder or move to another aisle`} title="Drag to reorder, or to another aisle"
                              className="kg-ich-grip" onPointerDown={e => startDrag(e, it, zid, "quick")}
                              onClick={e => { e.preventDefault(); e.stopPropagation(); }}>
                              <Icon name="grip" size={16} stroke={2.4} />
                            </span>
                            <input type="checkbox" checked={on} onChange={() => toggleQuick(key)} />
                            <span className="kg-ich-gnm">{it.name}</span>
                            {it.qty ? (
                              <span style={{ fontSize: 13.5, fontWeight: 800, color: ACCENT_DP, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                                {fmtAmount(it.qty, it.unit)}
                              </span>
                            ) : null}
                          </label>
                        </SwipeDelete>
                      );
                    })}
                  </div>
                );
              })}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                marginTop: 14, paddingTop: 12, borderTop: `1px solid ${LINE}` }}>
                <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.18em", color: INK_SOFT }}>
                  QUICK LIST · {total} {total === 1 ? "ITEM" : "ITEMS"}
                </span>
                <span style={{ fontSize: 14, fontWeight: 800, color: INK, fontVariantNumeric: "tabular-nums" }}>{done} / {total}</span>
              </div>
            </section>
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              <button className="kg-ich-btn" onClick={shareQuick}
                style={{ flex: 1, background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT,
                  fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 16px" }}>
                <I n="share" />Share
              </button>
              <button className="kg-ich-btn" onClick={() => {
                  if (quickClearArmed) clearQuick();
                  else {
                    setQuickClearArmed(true);
                    clearTimeout(quickClearTimer.current);
                    quickClearTimer.current = setTimeout(() => setQuickClearArmed(false), 3000);
                  }
                }}
                style={{ flex: 1, background: quickClearArmed ? AZUKI : "#fff", border: `2px solid ${quickClearArmed ? AZUKI : LINE}`,
                  borderRadius: R_PILL, color: quickClearArmed ? "#fff" : INK_SOFT, fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 16px" }}>
                <I n="trash" />{quickClearArmed ? "Tap again to clear" : "Clear"}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  function renderShop() {
    const total = toBuy.length;
    return (
      <div style={PANE}>
        <SecTag k="basket" label="Groceries" right={total ? `${checkedCount} / ${total} IN THE CART` : "JUMBO GENT"} />
        {renderShopToggle()}
        {checking ? renderCheckingList() : (<>
        {renderShopSwitch()}
        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div className="kg-ich-addwrap" style={{ flex: "1 1 220px" }}>
            <ShopAddForm onAdd={line => saveShopping(cur => addShoppingLine(cur, line))} onAddMany={addMany}
              open={shopAddOpen} onOpenChange={setShopAddOpen} />
          </div>
          <button className="kg-ich-btn" onClick={openRegulars} aria-label="Add from your regulars"
            style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: ACCENT_DP,
              fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 16px", whiteSpace: "nowrap" }}>
            <I n="repeat" />Regulars{regulars.length ? ` · ${regulars.length}` : ""}
          </button>
        </div>
        {!loaded ? loadingCard : total === 0 ? (
          <div style={{ background: CARD, borderRadius: R_LG, padding: "36px 20px", boxShadow: SHADOW_SOFT,
            display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center", color: INK_SOFT }}>
            <Mascot type="cat" size={72} />
            {covered.length ? (
              /* the list isn't empty — the kitchen already answers it */
              <>
                <span style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.6, maxWidth: "34ch" }}>
                  Nothing to buy. All {covered.length} ingredients for this shop are already in your kitchen.
                </span>
                <button className="kg-ich-btn" onClick={() => setShowPantry(true)}
                  style={{ background: MATCHA_DP, border: "none", borderRadius: R_PILL, color: "#fff",
                    fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 22px", boxShadow: SHADOW_SOFT }}>
                  <I n="jar" />Open your pantry
                </button>
              </>
            ) : (
              <>
                <span style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.6, maxWidth: "34ch" }}>
                  Your list is still empty. Fill the week menu — or add something by hand above — and the scout will sort your groceries aisle by aisle.
                </span>
                <button className="kg-ich-btn" onClick={goPlanLibrary}
                  style={{ background: ACCENT, border: "none", borderRadius: R_PILL, color: "#fff",
                    fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 22px", boxShadow: SHADOW_SOFT }}>
                  <I n="plan" />To your week plan
                </button>
                {pantry.length > 0 && (
                  <button className="kg-ich-btn" onClick={() => setShowPantry(true)}
                    style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT,
                      fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 18px" }}>
                    <I n="jar" />Pantry · {pantry.length}
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {/* walk-ordered checklist — one card per aisle, the same build as the
                floorplan sheet (numbered stop, icon, count). Each aisle has its own +
                to add straight into it; the grip on a line drags it up/down inside the aisle or to another one
                (the move is remembered). Rows stay 52px whole-row taps. */}
            <section style={{ background: CARD, borderRadius: R_LG, padding: "14px 12px 12px", boxShadow: SHADOW_SOFT }}>
              {route.stops.map((s, i) => {
                const done = s.items.every(it => aisleChecked.has(keyOf(it)));
                const zid = s.zone.id;
                const isOver = drag && drag.over === zid && drag.from !== zid;
                return (
                  <div key={zid} data-ich-zone={zid}
                    style={{ border: `${isOver ? 2 : 1}px solid ${isOver ? MATCHA_DP : LINE}`, borderRadius: 14,
                      padding: isOver ? "9px 12px" : "10px 13px", marginBottom: 10,
                      background: isOver ? "#E8F6EC" : "#FFFCF8", transition: "background .12s ease" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 9, fontWeight: 800, fontFamily: F_DISPLAY, fontSize: 15 }}>
                      <span style={{ flex: "0 0 24px", width: 24, height: 24, borderRadius: "50%", background: done ? MATCHA_DP : ACCENT, color: "#fff",
                        fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center",
                        boxShadow: "0 2px 6px rgba(116,190,137,.5)" }}>{i + 1}</span>
                      <span style={{ color: done ? MATCHA_DP : INK, minWidth: 0 }}><I n={zoneIcon(s.zone)} />{s.zone.label}</span>
                      <button className="kg-ich-btn" onClick={() => setAisleAdd(aisleAdd === zid ? null : zid)}
                        aria-label={`Add an item to ${s.zone.label}`} aria-expanded={aisleAdd === zid}
                        style={{ marginLeft: "auto", width: 34, height: 34, minHeight: 34, padding: 0, borderRadius: "50%", flexShrink: 0,
                          background: aisleAdd === zid ? MATCHA_DP : "#fff", color: aisleAdd === zid ? "#fff" : MATCHA_DP,
                          border: `2px solid ${aisleAdd === zid ? MATCHA_DP : LINE}`, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                        <Icon name={aisleAdd === zid ? "close" : "plus"} size={16} stroke={2.4} />
                      </button>
                    </div>
                    {aisleAdd === zid && <AisleAddRow zone={s.zone} onAdd={lines => addToAisle(lines, zid)} onCancel={() => setAisleAdd(null)} />}
                    {s.items.map((it, j) => {
                      const key = keyOf(it);
                      const on = aisleChecked.has(key);
                      const dragging = drag && drag.from === zid && drag.name === it.name;
                      // drop-spot marker: a matcha bar on the edge the line will land against
                      const spot = drag && !dragging && drag.over === zid && drag.overIdx === j;
                      return (
                        <SwipeDelete key={`${key}_${j}`} onDelete={() => deleteShoppingLine(it)} bg="#FFFCF8"
                          ariaLabel={`Remove ${it.name} from the list`}>
                        <label data-ich-idx={j} className={`kg-ich-gitem${on ? " kg-ich-gitem--on" : ""}`}
                          style={dragging ? { opacity: 0.35 }
                            : spot ? { boxShadow: `inset 0 ${drag.before ? 3 : -3}px 0 ${MATCHA_DP}` } : undefined}>
                          <span role="button" tabIndex={-1} aria-label={`Drag ${it.name} to reorder or move to another aisle`} title="Drag to reorder, or to another aisle"
                            className="kg-ich-grip" onPointerDown={e => startDrag(e, it, zid)}
                            onClick={e => { e.preventDefault(); e.stopPropagation(); }}>
                            <Icon name="grip" size={16} stroke={2.4} />
                          </span>
                          <input type="checkbox" checked={on} onChange={() => toggleAisle(key)} />
                          <span className="kg-ich-gnm">{it.name}</span>
                          {it.manual && (
                            <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.08em", color: MATCHA_DP,
                              background: "#E8F6EC", borderRadius: R_PILL, padding: "2px 6px", whiteSpace: "nowrap" }}>+ ADDED</span>
                          )}
                          {it.forced && (
                            <span role="button" tabIndex={0} title="bought in full even though the pantry has some — tap to undo"
                              onClick={e => { e.preventDefault(); e.stopPropagation(); toggleForced(keyOf(it)); }}
                              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleForced(keyOf(it)); } }}
                              style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.08em", color: AZUKI, cursor: "pointer",
                                background: "#FFECEF", borderRadius: R_PILL, padding: "2px 6px", whiteSpace: "nowrap" }}>NEED ANYWAY</span>
                          )}
                          {FRESH_ZONES.has(s.zone.id) && it.days && it.days.length > 0 && (
                            <span title="needed on" style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.06em", color: "#C58A16",
                              background: "#FFF5DE", borderRadius: 10, padding: "2px 7px", whiteSpace: "normal", textAlign: "center",
                              lineHeight: 1.5, flexShrink: 1, minWidth: 0, fontVariantNumeric: "tabular-nums" }}>
                              {[...it.days].sort((x, y) => x - y).map(dd => (spanDates[dd] ? fmtDM(spanDates[dd]) : "")).filter(Boolean).join(" · ")}
                            </span>
                          )}
                          {/* partly covered: buy the shortfall, the rest is already home */}
                          {it.have > 0 && (
                            <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: MATCHA_DP,
                              background: "#E8F6EC", borderRadius: R_PILL, padding: "2px 7px", whiteSpace: "nowrap" }}>
                              <I n="jar" gap="0.2em" />{fmtAmount(it.have, it.unit)}
                            </span>
                          )}
                          {it.qty ? (
                            <span style={{ fontSize: 13.5, fontWeight: 800, color: ACCENT_DP, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                              {fmtAmount(it.qty, it.unit)}
                            </span>
                          ) : null}
                        </label>
                        </SwipeDelete>
                      );
                    })}
                  </div>
                );
              })}
              {/* the aisles with nothing on the list yet: tap to add into one, or drop a
                  dragged line on it. "Other" is never a target — it is the don't-know pile. */}
              {(() => {
                const rest = emptyZones;
                if (!rest.length) return null;
                const openZone = rest.find(z => z.id === aisleAdd);
                return (
                  <div style={{ marginTop: 4 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.16em", color: INK_SOFT, margin: "2px 2px 8px" }}>
                      {drag ? "OR DROP IT IN ANOTHER AISLE" : "ADD TO ANOTHER AISLE"}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {rest.map(z => {
                        const over = drag && drag.over === z.id;
                        const open = aisleAdd === z.id;
                        return (
                          <button key={z.id} data-ich-zone={z.id} className="kg-ich-btn"
                            onClick={() => setAisleAdd(open ? null : z.id)} aria-label={`Add an item to ${z.label}`}
                            style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 36, padding: "6px 11px",
                              borderRadius: R_PILL, fontSize: 12, fontWeight: 800, whiteSpace: "nowrap",
                              background: over || open ? MATCHA_DP : "#fff", color: over || open ? "#fff" : INK_SOFT,
                              border: `2px ${drag ? "dashed" : "solid"} ${over || open ? MATCHA_DP : LINE}` }}>
                            <Icon name="plus" size={13} stroke={2.4} /><I n={zoneIcon(z)} />{z.label}
                          </button>
                        );
                      })}
                    </div>
                    {openZone && <AisleAddRow zone={openZone} onAdd={lines => addToAisle(lines, openZone.id)} onCancel={() => setAisleAdd(null)} />}
                  </div>
                );
              })()}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                marginTop: 14, paddingTop: 12, borderTop: `1px solid ${LINE}` }}>
                <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.18em", color: INK_SOFT }}>
                  WEEK {weekNr} LIST · JUMBO GENT
                </span>
                <span style={{ fontSize: 14, fontWeight: 800, color: INK, fontVariantNumeric: "tabular-nums" }}>{checkedCount} / {total}</span>
              </div>
              <p style={{ fontSize: 12, color: INK_SOFT, margin: "8px 0 4px", lineHeight: 1.55 }}>
                Merged per ingredient (g and kg, ml and l add up), scaled to each day's servings, minus what your pantry already holds.
                Ticks are kept and synced — tick on the phone, the laptop sees it too.
              </p>
              <button className="kg-ich-btn" onClick={() => shareList(false)}
                aria-label="Share or copy the shopping list"
                style={{ width: "100%", marginTop: 8, background: "#fff", border: `2px solid ${RAMUNE}`, borderRadius: R_PILL,
                  color: RAMUNE_DP, fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 18px" }}>
                <I n="share" />Share list
              </button>
              {checkedCount > 0 && (
                <>
                  <button className="kg-ich-btn"
                    onClick={() => setPutAwayItems(toBuy.filter(it => aisleChecked.has(keyOf(it))))}
                    style={{ width: "100%", marginTop: 8, background: `linear-gradient(150deg, ${MATCHA}, ${MATCHA_DP})`,
                      border: "none", borderRadius: R_PILL, color: "#fff", fontSize: 14.5, fontWeight: 800,
                      minHeight: 48, padding: "12px 20px", boxShadow: "0 8px 18px rgba(95,174,119,.34)" }}>
                    <I n="jar" />Put {checkedCount} away in the pantry
                  </button>
                  {/* mid-shop hand-off: the unticked lines as text for WhatsApp → another store */}
                  {checkedCount < total && (
                    <button className="kg-ich-btn" onClick={() => shareList(true)}
                      aria-label="Share or copy the items not ticked yet"
                      style={{ width: "100%", marginTop: 6, background: "#fff", border: `2px solid ${MATCHA}`, borderRadius: R_PILL,
                        color: MATCHA_DP, fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 18px" }}>
                      <I n="share" />Share the {total - checkedCount} still to get
                    </button>
                  )}
                  <button className="kg-ich-btn" onClick={() => setAisleChecked(new Set())}
                    style={{ width: "100%", marginTop: 6, background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL,
                      color: INK_SOFT, fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 18px" }}>
                    <I n="repeat" />New round — clear ticks
                  </button>
                </>
              )}
            </section>

            {allDone && (
              <div style={{ background: CARD, borderRadius: R_LG, padding: "22px 20px", boxShadow: SHADOW_SOFT,
                display: "flex", alignItems: "center", gap: 14, animation: "ichPop .25s ease" }}>
                <Mascot type="cat" size={58} />
                <div>
                  <div style={{ fontFamily: F_DISPLAY, fontSize: 16, fontWeight: 800, color: MATCHA_DP }}><I n="party" />Round complete!</div>
                  <div style={{ fontSize: 13, color: INK_SOFT, lineHeight: 1.55 }}>Everything's in — the scout stamps your card and walks you to the checkout.</div>
                </div>
                <Paw size={26} color={ACCENT_DP} className="kg-ich-stamp" style={{ marginLeft: "auto", flexShrink: 0 }} />
              </div>
            )}
          </>
        )}

        {/* ── Already yours — the reuse pile. Rendered in BOTH branches above:
            it is the whole point of the pantry, so it must be visible whether
            there are still groceries to fetch or the week is fully covered. */}
        {loaded && covered.length > 0 && (
          <section style={{ background: CARD, borderRadius: R_LG, padding: "16px 16px 12px", boxShadow: SHADOW_SOFT }}>
            <SecTag onCard k="jar" label="Already yours" right={`${covered.length} NOT REBOUGHT`} />
            {covered.map((it, i) => {
              const held = pantryBy.get(stockKey(it.name, it.unit));
              const age = held ? ageOf(held, today, store, aislePins) : null;
              return (
                <div key={`${keyOf(it)}_${i}`} style={{ display: "flex", alignItems: "center", gap: 9, minHeight: 44,
                  padding: "4px 0", borderBottom: i < covered.length - 1 ? `1px solid ${LINE}` : "none" }}>
                  <span style={{ flexShrink: 0, display: "inline-flex", color: age?.stale ? "#C58A16" : MATCHA_DP }}><Icon name={age?.stale ? "hourglass" : "jar"} size={16} stroke={2} /></span>
                  <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: INK, lineHeight: 1.4 }}>{it.name}</span>
                  {age && (
                    <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", whiteSpace: "nowrap",
                      borderRadius: R_PILL, padding: "2px 7px",
                      color: age.stale ? "#B4552F" : INK_SOFT, background: age.stale ? "#FFE7D9" : RICE2 }}>
                      {age.days === 0 ? "TODAY" : `${age.days}D`}
                    </span>
                  )}
                  <span style={{ fontSize: 13.5, fontWeight: 800, color: MATCHA_DP, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                    {it.have == null ? "in stock" : fmtAmount(it.have, it.unit)}
                  </span>
                  {/* the pantry can be wrong (the jar is emptier than it says) — buy it anyway */}
                  <button className="kg-ich-btn" onClick={() => toggleForced(keyOf(it))}
                    aria-label={`Put ${it.name} back on the list`}
                    style={{ flexShrink: 0, background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL,
                      color: ACCENT_DP, fontSize: 11.5, fontWeight: 800, minHeight: 34, padding: "4px 10px", whiteSpace: "nowrap" }}>
                    Need it
                  </button>
                </div>
              );
            })}
            <p style={{ fontSize: 12, color: INK_SOFT, margin: "10px 0 4px", lineHeight: 1.55 }}>
              Left off the list because it's still in the kitchen. The hourglass means it's past its usual shelf life — worth a sniff before you count on it. "Need it" puts a line back on the list.
            </p>
            <button className="kg-ich-btn" onClick={() => setShowPantry(true)}
              style={{ width: "100%", marginTop: 4, background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL,
                color: INK_SOFT, fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 18px" }}>
              <I n="jar" />Open your pantry · {pantry.length}
            </button>
          </section>
        )}
        </>)}
      </div>
    );
  }

  /* ═══════════════════ 火 COOK — the stove job ═══════════════════ */
  function renderKook() {
    if (!loaded) return <div style={PANE}><SecTag k="pot" label="Cooking mode" />{loadingCard}</div>;
    if (!heroRecipe || !heroT) {
      return (
        <div style={PANE}>
          <SecTag k="pot" label="Cooking mode" />
          <div style={{ background: CARD, borderRadius: R_LG, padding: "36px 20px", boxShadow: SHADOW_SOFT,
            display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center", color: INK_SOFT }}>
            <Mascot type="onigiri" size={72} />
            <span style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.6, maxWidth: "34ch" }}>
              Nothing planned this week yet. Put a dish on a day and the recipe will be waiting for you here.
            </span>
            <button className="kg-ich-btn" onClick={() => { setWeekOffset(0); setMode("plan"); }}
              style={{ background: ACCENT, border: "none", borderRadius: R_PILL, color: "#fff",
                fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 22px", boxShadow: SHADOW_SOFT }}>
              <I n="plan" />To your week plan
            </button>
          </div>
        </div>
      );
    }
    const scale = scaleFor(heroRecipe, heroServ);
    const isToday = hIdx === thisWk.todayIdx;
    return (
      <div style={PANE}>
        {/* which day — every planned day of this week, today first in line */}
        <div className="kg-ich-chiprow" role="tablist" aria-label="Which day to cook">
          {thisWeek.map((s, i) => {
            if (!s) return null;
            const on = i === hIdx;
            const left = leftoverSource(thisWeek, i) >= 0;
            const done = !!planDoc.cooked[`${thisWk.key}:${i}:${s.id}`];
            return (
              <button key={i} role="tab" aria-selected={on} className="kg-ich-chip" onClick={() => setCookDay(i)}
                style={{ background: on ? ACCENT : "#fff", border: "none", borderRadius: R_PILL, flexShrink: 0,
                  color: on ? "#fff" : i === thisWk.todayIdx ? ACCENT_DP : INK_SOFT, fontSize: 12.5, fontWeight: 800,
                  padding: "8px 13px", whiteSpace: "nowrap", boxShadow: on ? "0 6px 14px rgba(95,174,119,.30)" : SHADOW_SOFT }}>
                {DAY_ABBR[i]}{i === thisWk.todayIdx ? " · today" : ""}{left ? <Icon name="reheat" size="1.05em" stroke={2.2} style={{ marginLeft: 4 }} /> : null}{done ? <Icon name="check" size="1.1em" stroke={2.6} style={{ marginLeft: 4 }} /> : null}
              </button>
            );
          })}
        </div>

        {/* the dish — facts + act/wait split */}
        <section style={{ position: "relative", background: CARD, borderRadius: R_LG, padding: "18px 18px 20px",
          boxShadow: SHADOW_SOFT, overflow: "hidden" }}>
          <span aria-hidden="true" style={{ position: "absolute", right: 6, top: 4, opacity: 0.12, pointerEvents: "none", color: ACCENT_DP }}>
            <Icon name={cuisineOf(heroRecipe.cuisine).icon} size={86} stroke={1.4} />
          </span>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: "0.26em", textTransform: "uppercase", color: ACCENT_DP, marginBottom: 8 }}>
            <I n="moon" />{isToday ? "What's for dinner tonight" : "Planned"} · {DAY_FULL[hIdx]} {fmtD(thisDays[hIdx])}
          </div>
          <h2 className="kg-ich-title" onClick={() => setDetailCtx({ id: heroRecipe.id, day: hIdx, weekKey: thisWk.key })}
            style={{ fontFamily: F_DISPLAY, fontSize: 22, fontWeight: 800, color: INK, lineHeight: 1.25, margin: "0 0 6px" }}>
            {heroRecipe.favorite ? <I n="star" fill="currentColor" style={{ marginRight: "0.3em", color: "#E0A21B" }} /> : null}{heroRecipe.title}
          </h2>
          {heroSrc >= 0 && (
            <div style={{ background: "#E4F3F5", color: RAMUNE_DP, fontSize: 13.5, fontWeight: 800, borderRadius: R_MD,
              padding: "10px 13px", margin: "6px 0 12px", lineHeight: 1.5 }}>
              <I n="reheat" />Leftovers — {DAY_FULL[heroSrc].toLowerCase()} cooked enough for today. Just reheat {heroServ} {heroServ === 1 ? "serving" : "servings"}.
            </div>
          )}
          {heroRecipe.subtitle && heroSrc < 0 && (
            <p className="kg-ich-clamp" style={{ fontSize: 13.5, color: INK_SOFT, lineHeight: 1.6, margin: "0 0 14px" }}>{heroRecipe.subtitle}</p>
          )}
          {/* facts row */}
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginBottom: 16 }}>
            {[
              [`${heroT.total}′`, "TOTAL"],
              [`${heroT.active}′`, "HANDS-ON"],
              [String(heroServ), heroFeeds.length ? `SERVINGS (+${heroFeeds.map(j => DAY_ABBR[j]).join("+")})` : "SERVINGS"],
              [String((heroRecipe.ingredients || []).length), "INGREDIENTS"],
            ].map(([v, l]) => (
              <div key={l}>
                <div style={{ fontFamily: F_DISPLAY, fontSize: 21, fontWeight: 800, color: INK, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{v}</div>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.18em", color: INK_SOFT, marginTop: 3 }}>{l}</div>
              </div>
            ))}
          </div>
          {/* active vs waiting split bar */}
          <div role="img" aria-label={`${heroT.active} minutes active, ${heroT.passive} minutes waiting`}
            style={{ display: "flex", gap: 3, height: 12, borderRadius: R_PILL, overflow: "hidden" }}>
            <span style={{ flex: heroT.active || 1, background: ACCENT }} />
            {heroT.passive > 0 && <span style={{ flex: heroT.passive, background: RAMUNE }} />}
          </div>
          <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: 11.5, fontWeight: 800, letterSpacing: "0.1em" }}>
            <span style={{ color: ACCENT_DP }}>
              <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 3, background: ACCENT, marginRight: 6, verticalAlign: "-1px" }} />
              ACTIVE {heroT.active}′
            </span>
            <span style={{ color: RAMUNE_DP }}>
              <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 3, background: RAMUNE, marginRight: 6, verticalAlign: "-1px" }} />
              WAITING {heroT.passive}′
            </span>
          </div>
          {heroT.tip && heroSrc < 0 && (
            <p style={{ margin: "13px 0 0", fontSize: 13, lineHeight: 1.6, color: INK_SOFT, borderLeft: `3px solid ${RAMUNE}`, paddingLeft: 12 }}>
              <I n="bulb" />{heroT.tip}
            </p>
          )}
          <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap", alignItems: "center" }}>
            <button className="kg-ich-btn" onClick={() => setDetailCtx({ id: heroRecipe.id, day: hIdx, weekKey: thisWk.key })}
              style={{ background: ACCENT, border: "none", borderRadius: R_PILL, color: "#fff",
                fontSize: 14, fontWeight: 800, minHeight: 44, padding: "10px 18px", boxShadow: SHADOW_SOFT }}>
              ▸ Recipe card
            </button>
            <WakeToggle active={!wide ? mode === "cook" : deskSide === "cook"} />
          </div>
        </section>

        {heroSrc < 0 && (<>
        {/* mise en place — scaled to what this day cooks */}
        <section style={{ background: CARD, borderRadius: R_LG, padding: "16px 18px", boxShadow: SHADOW_SOFT }}>
          <SecTag onCard k="list" label="Mise en place" right={`${heroServ} SERVINGS`} />
          {(heroRecipe.ingredients || []).map((ing, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10,
              minHeight: 42, padding: "3px 0", borderBottom: `1px solid ${LINE}`, fontSize: 14 }}>
              <span style={{ flex: 1, fontWeight: 600, color: INK }}>{displayName(ing.name)}</span>
              {/* a jar means this one comes off the shelf, not out of a shopping bag */}
              {pantryBy.has(stockKey(ing.name, ing.unit)) && (
                <span title="in your pantry" style={{ flexShrink: 0, display: "inline-flex", color: MATCHA_DP }}><Icon name="jar" size={15} stroke={2} /></span>
              )}
              <span style={{ fontWeight: 800, color: ACCENT_DP, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                {ingAmount(ing, scale)}
              </span>
            </div>
          ))}
          {/* Closing the loop: cooking is what turns stock back into a shopping
              need next week, and what writes the history. Reversible. */}
          <button className="kg-ich-btn" onClick={toggleCooked}
            style={{ width: "100%", marginTop: 14,
              background: heroCooked ? "#fff" : `linear-gradient(150deg, ${MATCHA}, ${MATCHA_DP})`,
              border: heroCooked ? `2px solid ${LINE}` : "none", borderRadius: R_PILL,
              color: heroCooked ? INK_SOFT : "#fff", fontSize: 14.5, fontWeight: 800,
              minHeight: 48, padding: "12px 20px",
              boxShadow: heroCooked ? "none" : "0 8px 18px rgba(95,174,119,.34)" }}>
            {heroCooked ? <><I n="undo" />Not cooked after all — put it back</> : <><I n="check" />Cooked it — take it from the pantry</>}
          </button>
        </section>

        {/* the method, step by step — tap a step when it's done, start its timer */}
        <section style={{ background: CARD, borderRadius: R_LG, padding: "16px 18px", boxShadow: SHADOW_SOFT }}>
          <SecTag onCard k="flame" label="Method" right={`${heroT.steps.length} STEPS`} />
          <CookSteps key={`${thisWk.key}:${hIdx}:${heroRecipe.id}`} steps={heroT.steps} runKey={`${heroRecipe.id}`} />
        </section>
        </>)}
      </div>
    );
  }

  /* ═══════════════════ shell — header · mode pane · mode nav ═══════════════ */
  // The open recipe sheet resolves live from the corpus (so an edit or a ★
  // shows at once) and from the plan (so a day's servings/move reflect at once).
  const detailRecipe = detailCtx ? byId(detailCtx.id) : null;
  const detailWk = detailCtx && detailCtx.weekKey === nextWk.key ? nextWk : thisWk;
  const detailWeek = sanitizeWeek(planDoc.weeks[detailWk.key], servingsDefault);

  const shopLeft = toBuy.length - checkedCount;
  const navBadge = {
    plan: plannedCount ? `${plannedCount}/${DAYS}` : "",
    lib: loaded ? String(recipes.length) : "",
    shop: toBuy.length ? (shopLeft > 0 ? `${shopLeft} left` : "all done") : (covered.length ? "covered" : ""),
    quick: quickItems.length ? String(quickItems.length) : "",
  };
  // What the center + does in each mode — it always answers the mode you are in.
  const FAB_HINT = {
    plan:   "Plan a recipe on a day",
    lib:    "Add a recipe",
    shop:   "Add something to the list",
    quick:  "Add something to the quick list",
  };

  return (
    <div ref={rootRef} className={wide ? "kg-ichikawa kg-ich--wide" : "kg-ichikawa"} data-kg-component="ichikawa-surface" data-kg-owner="kg"
      style={{ position: embedded ? "absolute" : "fixed", inset: 0, display: "flex", flexDirection: "column", overflow: "hidden",
        background: G_BG,
        backgroundImage: `radial-gradient(${G_DOTS} 1.6px, transparent 1.7px)`,
        backgroundSize: "24px 24px",
        color: G_TEXT, fontFamily: F_ROUND, lineHeight: 1.5,
        /* scroll yes, page zoom no (Steven 06DEC26: only the floorplan zooms — see ZoomPane).
           pan-x pan-y drops pinch AND double-tap zoom; fields stay 16px so iOS never auto-zooms on focus. */
        touchAction: "pan-x pan-y",
        WebkitFontSmoothing: "antialiased" }}>
      <style>{`
        /* Self-hosted (latin subset) for offline PWA — was a Google-Fonts @import. */
        @font-face{font-family:'Baloo 2';font-style:normal;font-weight:400;font-display:swap;src:url('/fonts/baloo2-400.woff2') format('woff2');}
        @font-face{font-family:'Baloo 2';font-style:normal;font-weight:500;font-display:swap;src:url('/fonts/baloo2-500.woff2') format('woff2');}
        @font-face{font-family:'Baloo 2';font-style:normal;font-weight:600;font-display:swap;src:url('/fonts/baloo2-600.woff2') format('woff2');}
        @font-face{font-family:'Baloo 2';font-style:normal;font-weight:700;font-display:swap;src:url('/fonts/baloo2-700.woff2') format('woff2');}
        @font-face{font-family:'Baloo 2';font-style:normal;font-weight:800;font-display:swap;src:url('/fonts/baloo2-800.woff2') format('woff2');}
        @font-face{font-family:'M PLUS Rounded 1c';font-style:normal;font-weight:400;font-display:swap;src:url('/fonts/mplus-rounded-1c-400.woff2') format('woff2');}
        @font-face{font-family:'M PLUS Rounded 1c';font-style:normal;font-weight:500;font-display:swap;src:url('/fonts/mplus-rounded-1c-500.woff2') format('woff2');}
        @font-face{font-family:'M PLUS Rounded 1c';font-style:normal;font-weight:700;font-display:swap;src:url('/fonts/mplus-rounded-1c-700.woff2') format('woff2');}
        @font-face{font-family:'M PLUS Rounded 1c';font-style:normal;font-weight:800;font-display:swap;src:url('/fonts/mplus-rounded-1c-800.woff2') format('woff2');}
        @keyframes ichFade{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
        @keyframes ichPop{from{opacity:0;transform:scale(0.94)}to{opacity:1;transform:scale(1)}}
        @keyframes ichBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
        .kg-ich-rotate{display:none;}
        @media (orientation: landscape) and (max-height: 520px) and (pointer: coarse){
          /* fixed (not absolute) so it anchors to the viewport and always covers the
             whole screen — the absolute overlay could lag the root and leave a border/gap
             at the edges when the phone turns. */
          .kg-ich-rotate{display:flex;position:fixed;inset:0;z-index:500;flex-direction:column;align-items:center;justify-content:center;
            text-align:center;background:${G_BG};color:${G_TEXT};padding:24px;margin:0;border:0;}
        }
        @keyframes ichSheet{from{transform:translateY(48px);opacity:.4}to{transform:translateY(0);opacity:1}}
        @keyframes ichStamp{0%{transform:scale(0) rotate(-24deg)}70%{transform:scale(1.3) rotate(8deg)}100%{transform:scale(1) rotate(0deg)}}
        @keyframes ichSpin{to{transform:rotate(360deg)}}
        @keyframes ichListen{0%,100%{box-shadow:0 0 0 0 rgba(116,190,137,.55)}50%{box-shadow:0 0 0 7px rgba(116,190,137,0)}}
        .kg-ich-spin{animation:ichSpin .9s linear infinite;}
        .kg-ichikawa *{box-sizing:border-box;}
        /* No dark mode, on purpose (Steven 02DEC26): a dark ground behind the cream cards looked
           wrong. The kawaii cream ground stays in every phone theme. */
        /* Vertical scrolling only: nothing moves the page sideways (Futari lesson). The strips that
           are MEANT to scroll sideways (week rail, chips, paw trail) are their own scrollers. */
        .kg-ichikawa{overscroll-behavior:none;}
        .kg-ich-ico{pointer-events:none;}
        .kg-ichikawa ::-webkit-scrollbar{width:7px;height:7px;}
        .kg-ichikawa ::-webkit-scrollbar-track{background:transparent;}
        .kg-ichikawa ::-webkit-scrollbar-thumb{background:${LINE};border-radius:7px;}
        .kg-ich-bob{animation:ichBob 4s ease-in-out infinite;transform-origin:center;}
        .kg-ich-stamp{animation:ichStamp .35s ease;}
        .kg-ich-card{transition:box-shadow .18s ease, transform .15s ease;}
        /* matcha band — Raiden's sky band in Ichikawa's colours: deepest behind the text, lightest behind the basket */
        .kg-ich-band{position:relative;overflow:hidden;color:#fff;padding:12px 18px 14px;display:grid;gap:3px;justify-items:start;
          background:linear-gradient(115deg,#3F8F5A 0%,#5FAE77 50%,#A9DDB4 100%);}
        .kg-ich-band > *{position:relative;z-index:1;}
        .kg-ich-band .kg-ich-band-mark{position:absolute;z-index:0;right:-4px;bottom:-6px;pointer-events:none;
          filter:drop-shadow(0 8px 14px rgba(30,80,45,.30));}
        .kg-ich-band .mark{display:flex;align-items:center;gap:8px;width:100%;min-height:34px;font-family:${F_DISPLAY};font-weight:800;font-size:16px;letter-spacing:.4px;margin-bottom:0;}
        .kg-ich-band .big,.kg-ich-band .lbl{max-width:calc(100% - 84px);text-shadow:0 1px 2px rgba(30,80,45,.25);}
        .kg-ich-band .lbl{opacity:.95;font-size:13px;font-weight:700;}
        .kg-ich-band .big{font-family:${F_DISPLAY};font-size:clamp(22px,6vw,27px);font-weight:800;line-height:1.08;letter-spacing:-.3px;}
        .kg-ich-band-btn{margin-top:5px;display:inline-flex;align-items:center;gap:7px;min-height:40px;padding:0 15px;border:0;border-radius:${R_PILL}px;
          background:#fff;color:${ACCENT_DP};font-size:15px;font-weight:800;box-shadow:0 6px 14px rgba(30,80,45,.22);white-space:nowrap;}
        .kg-ich-band-btn:disabled{opacity:.6;cursor:default;}
        @media (min-width:600px){.kg-ich-band{border-radius:0 0 ${R_LG}px ${R_LG}px;}}
        .kg-ich-desk .kg-ich-band{border-radius:0;}
        .kg-ich-btn{transition:transform .12s ease, filter .12s ease, background .15s ease, color .15s ease;cursor:pointer;font-family:inherit;}
        .kg-ich-btn:active{transform:scale(.95);}
        .kg-ich-btn:focus-visible{outline:3px solid ${RAMUNE};outline-offset:2px;}
        .kg-ich-chip{transition:transform .12s ease, filter .12s ease;cursor:pointer;font-family:inherit;}
        .kg-ich-chip:active{transform:scale(.95);}
        .kg-ich-day{transition:box-shadow .15s ease, transform .15s ease;}
        .kg-ich-dice{display:inline-block;transition:transform .2s ease;}
        .kg-ich-title{cursor:pointer;transition:color .15s ease;}
        .kg-ich-title:hover{color:${ACCENT_DP};}
        .kg-ich-clamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
        .kg-ich-clamp1{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;}
        .kg-ich-search-input{width:100%;box-sizing:border-box;background:#fff;
          border:2px solid ${LINE};border-radius:${R_PILL}px;padding:12px 44px 12px 42px;min-height:48px;
          font-size:16px;font-family:inherit;color:${INK};box-shadow:${SHADOW_SOFT};outline:none;
          transition:border-color .15s ease, box-shadow .15s ease;}
        .kg-ich-search-input::placeholder{color:${INK_SOFT};}
        .kg-ich-search-input:focus{border-color:${MATCHA_DP};box-shadow:0 0 0 3px rgba(147,207,160,.28), ${SHADOW_SOFT};}
        /* week bento rail — 7 days, snap-scroll (one-thumb swipe) */
        .kg-ich-rail{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;
          padding:2px 2px 12px;-webkit-overflow-scrolling:touch;scrollbar-width:none;}
        .kg-ich-rail::-webkit-scrollbar{display:none;}
        .kg-ich-rail>*{scroll-snap-align:center;flex:0 0 168px;min-width:168px;}
        /* horizontal chip strips (filters, paw trail) */
        .kg-ich-chiprow{display:flex;align-items:center;gap:8px;overflow-x:auto;padding:2px 2px 10px;
          -webkit-overflow-scrolling:touch;scrollbar-width:none;}
        .kg-ich-chiprow::-webkit-scrollbar{display:none;}
        .kg-ich-trail{display:flex;align-items:center;gap:7px;overflow-x:auto;padding:4px 4px 8px;
          -webkit-overflow-scrolling:touch;scrollbar-width:none;}
        .kg-ich-trail::-webkit-scrollbar{display:none;}
        /* grocery rows — 52px whole-row tap targets */
        .kg-ich-gitem{display:flex;align-items:center;gap:12px;min-height:52px;padding:4px 2px;cursor:pointer;}
        .kg-ich-gitem input{accent-color:${MATCHA_DP};width:22px;height:22px;flex-shrink:0;cursor:pointer;margin:0;}
        .kg-ich-addwrap:has(form){flex-basis:100%!important;}
        .kg-ich-grip{flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;width:26px;height:40px;margin:0 -6px 0 -4px;color:#CDB49C;cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;}
        .kg-ich-grip:active{cursor:grabbing;color:${MATCHA_DP};}
        .kg-ich-gitem .kg-ich-gnm{flex:1;font-size:15px;font-weight:600;color:${INK};transition:color .15s ease;}
        .kg-ich-gitem--on .kg-ich-gnm{color:${INK_SOFT};text-decoration:line-through;text-decoration-color:#D9C3AC;}
        /* ── desktop desk — gated by the ONE JS breakpoint (WIDE_MQ) via the
           .kg-ich-desk / .kg-ich--wide classes; no second width lives here.
           The !importants below exist only to overrule the phone's inline
           styles from a desk-scoped class — never used outside .kg-ich-desk. */
        .kg-ich-desk{flex:1;min-height:0;display:grid;
          grid-template-columns:minmax(320px,430px) minmax(400px,1fr) minmax(340px,460px);}
        .kg-ich-desk-col{min-width:0;min-height:0;overflow-y:auto;overscroll-behavior:contain;}
        .kg-ich-desk-col+.kg-ich-desk-col{border-left:1px solid ${G_LINE};}
        /* the phone's snap strip becomes a vertical week board — whole week visible */
        .kg-ich-desk .kg-ich-rail{flex-direction:column;overflow:visible;scroll-snap-type:none;}
        .kg-ich-desk .kg-ich-rail>*{flex:0 0 auto;width:100%;min-width:0;scroll-snap-align:none;min-height:118px!important;}
        /* filter strips + paw trail wrap instead of scrolling sideways */
        .kg-ich-desk .kg-ich-chiprow{flex-wrap:wrap;overflow-x:visible;}
        .kg-ich-desk .kg-ich-trail{flex-wrap:wrap;overflow-x:visible;row-gap:9px;}
        /* the library's tap rows regrid into recipe cards */
        .kg-ich-desk .kg-ich-lib-list{display:grid!important;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));}
        /* bottom sheets become centered modals on the desk */
        .kg-ich--wide .kg-ich-overlay{align-items:center!important;padding:28px;}
        .kg-ich--wide .kg-ich-sheet{border-radius:${R_LG}px!important;max-height:88%!important;animation:ichPop .22s ease!important;}
        .kg-ich--wide .kg-ich-grab{display:none;}
        /* mouse affordances — hover-capable devices only, touch never sees them */
        @media(hover:hover){
          .kg-ich-card:hover,.kg-ich-day:hover{transform:translateY(-2px);}
          .kg-ich-btn:hover{filter:brightness(1.05);}
          .kg-ich-btn:hover .kg-ich-dice{transform:rotate(-18deg) scale(1.12);}
          .kg-ich-chip:hover{transform:translateY(-1px);}
          .kg-ich-gitem:not(.kg-ich-gitem--on):hover .kg-ich-gnm{color:${ACCENT_DP};}
        }
        @media(prefers-reduced-motion:reduce){.kg-ich-bob,.kg-ich-stamp,.kg-ich-spin{animation:none;}
          .kg-ich-card,.kg-ich-btn,.kg-ich-chip,.kg-ich-day{transition:none;}}
      `}</style>

      {/* ── compact header — wordmark, week stamp, pantry, exit. On the phone's
             Plan screen the matcha band (renderBand) stands in for it. ── */}
      {wide && renderHeader()}

      {wide ? (
        /* ── the management desk — plan · library · shop/cook side panel ── */
        <div className="kg-ich-desk">
          {/* 献 plan column — build the week */}
          <div className="kg-ich-desk-col">
            {renderBand({ buttons: false })}
            <div style={DESK_PANE}>
              {renderOffline()}
              {renderTonight()}
              {renderWeekRail()}
              {renderPorties()}
            </div>
          </div>
          {/* 皿 library column — curate the library */}
          <div className="kg-ich-desk-col">
            <div style={{ ...DESK_PANE, maxWidth: 760, margin: "0 auto", width: "100%" }}>
              {renderLibrary()}
            </div>
          </div>
          {/* 買/火 side panel — the execution jobs, previewed one at a time */}
          <aside className="kg-ich-desk-col" aria-label="Shop and cook panel">
            <div style={{ position: "sticky", top: 0, zIndex: 3, display: "flex", gap: 8,
              padding: "12px 16px 10px", background: G_BG, borderBottom: `1px solid ${G_LINE}` }}>
              {[{ id: "shop", icon: "basket", label: "Shop", key: "S", badge: navBadge.shop },
                { id: "quick", icon: "cart", label: "Quick", key: "Q", badge: navBadge.quick },
                { id: "cook", icon: "pot", label: "Cook", key: "K", badge: heroT ? `${heroT.total}′` : "" }].map(t => {
                const on = deskSide === t.id;
                return (
                  <button key={t.id} className="kg-ich-btn" onClick={() => setDeskSide(t.id)} aria-pressed={on}
                    title={`${t.label} — key ${t.key}`}
                    style={{ flex: 1, minHeight: 42, borderRadius: R_PILL, border: "none",
                      background: on ? ACCENT : CARD, color: on ? "#fff" : INK_SOFT,
                      fontSize: 12.5, fontWeight: 800, letterSpacing: "0.08em", whiteSpace: "nowrap",
                      boxShadow: on ? "0 6px 14px rgba(95,174,119,.30)" : SHADOW_SOFT }}>
                    <Icon name={t.icon} size={16} stroke={2} style={{ marginRight: 6 }} />{t.label.toUpperCase()}{t.badge ? ` · ${t.badge}` : ""}
                  </button>
                );
              })}
            </div>
            {deskSide === "cook" ? renderKook() : deskSide === "quick" ? renderQuick() : renderShop()}
          </aside>
        </div>
      ) : (
        /* ── mode pane — each mode is its own one-thumb page ── */
        <div ref={mainRef} style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          {mode !== "plan" && renderHeader()}
          {mode === "plan" ? <>{renderBand({ buttons: true })}{renderPlan()}</>
            : mode === "lib" ? <div style={PANE}>{renderLibrary()}</div>
            : mode === "shop" ? renderShop()
            : mode === "quick" ? renderQuick()
            : renderKook()}
        </div>
      )}

      {/* ── mode nav — thumb-reachable, persisted (phone only: the desk shows
             every job at once, so there is nothing to switch). Futari's shape: drawn
             icon + label per job, and the one create action — which changes with the
             mode you are in — as a raised round button in the middle, always one thumb away. ── */}
      {!wide && !inputFocus && (
      <nav aria-label="Ichikawa modes" style={{ flexShrink: 0, position: "relative", zIndex: 2, display: "flex", alignItems: "flex-end", gap: 2,
        padding: "6px 6px", paddingBottom: "max(6px, env(safe-area-inset-bottom))",
        background: CARD, borderTop: `1px solid ${LINE}`, boxShadow: "0 -6px 18px rgba(206,150,116,.14)" }}>
        {[...MODES.slice(0, 2), null, ...MODES.slice(2)].map(m => {
          if (!m) return (
            <div key="add" style={{ flex: "0 0 64px", display: "flex", justifyContent: "center" }}>
              <button type="button" className="kg-ich-btn kg-ich-fab" aria-label={FAB_HINT[mode] || "Add"}
                title={FAB_HINT[mode] || "Add"}
                onClick={handleFab}
                style={{ width: 56, height: 56, marginTop: -24, borderRadius: "50%", border: `4px solid ${CARD}`, padding: 0,
                  background: `linear-gradient(150deg, ${ACCENT}, ${ACCENT_DEEP})`, color: "#fff",
                  display: "grid", placeItems: "center", boxShadow: "0 8px 18px rgba(95,174,119,.42)" }}>
                <Icon name="plus" size={28} stroke={2.4} style={{ verticalAlign: "middle" }} />
              </button>
            </div>
          );
          const on = mode === m.id;
          return (
            <button key={m.id} className="kg-ich-btn" onClick={() => setMode(m.id)} aria-pressed={on}
              aria-current={on ? "page" : undefined}
              style={{ flex: 1, minWidth: 0, minHeight: 58, borderRadius: R_MD, border: "none", background: "transparent",
                color: on ? ACCENT_DP : INK_SOFT, padding: "4px 0",
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, fontWeight: 800 }}>
              <span style={{ width: 52, height: 30, borderRadius: R_PILL, display: "grid", placeItems: "center",
                background: on ? "#DFF2E4" : "transparent", transition: "background .15s ease" }}>
                <Icon name={m.icon} size={23} stroke={on ? 2.1 : 1.8} style={{ verticalAlign: "middle" }} />
              </span>
              <span style={{ fontSize: 11, letterSpacing: "0.06em", whiteSpace: "nowrap",
                display: "block", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", textAlign: "center" }}>
                {m.label}
              </span>
            </button>
          );
        })}
      </nav>
      )}

      {/* ── toasts — one shape (src/ui.jsx Toast), stacked when several are live:
             failures red with an alert icon, confirmations matcha, the undo offer
             dark with its action button. Absolute children of the root. ── */}
      {[
        removeNote && { k: "remove", tone: "error", body: removeNote },
        undoRemove && !removeNote && { k: "undo", tone: "info", icon: "trash", body: <>Removed "{undoRemove.title}"</>,
          action: { label: "Undo", icon: "undo", run: handleUndoRemove } },
        addNote && { k: "note", tone: addTone, body: addNote },
        planErr && { k: "plan", tone: "error", icon: "offline", body: planErr },
        pantryErr && { k: "pantry", tone: "error", icon: "offline", body: pantryErr },
        shoppingErr && { k: "shopping", tone: "error", icon: "offline", body: shoppingErr },
      ].filter(Boolean).map((t, i) => (
        <Toast key={t.k} tone={t.tone} icon={t.icon} action={t.action} stack={i} bottom={wide ? 24 : 100}>{t.body}</Toast>
      ))}

      {/* ── start-a-week-plan sheet — the + button ── */}
      {weekStartOpen && <WeekStartSheet
        weeks={[thisWk, nextWk].map((wk, o) => ({ offset: o, label: o ? "Next week" : "This week", from: fmtD(wk.days[0]),
          planned: sanitizeWeek(planDoc.weeks[wk.key]).filter(Boolean).length,
          open: sanitizeWeek(planDoc.weeks[wk.key]).filter(s => !s).length }))}
        initial={thisWk.todayIdx === 6 || sanitizeWeek(planDoc.weeks[thisWk.key]).slice(thisWk.todayIdx).every(Boolean) ? 1 : 0}
        hasRecipes={recipes.some(r => !removedIds.has(r.id))}
        onStart={startWeek} onClose={() => setWeekStartOpen(false)} />}

      {/* ── add-a-recipe sheet — link or photo ── */}
      {addOpen && <AddRecipeSheet url={addUrl} setUrl={setAddUrl} busy={addBusy} err={addErr} dup={addDup}
        onSubmit={handleAddFromUrl} onForce={() => handleAddFromUrl(null, true)}
        photoBusy={photoBusy} photoErr={photoErr} photoOk={photoOk} onSubmitPhoto={handleAddPhoto}
        onClose={() => { if (!addBusy && !photoBusy) { setAddOpen(false); setAddErr(null); setAddDup(null); setPhotoErr(null); setPhotoOk(null); } }} />}

      {/* ── recipe card sheet ── */}
      {detailRecipe && <RecipeSheet recipe={detailRecipe} ctx={detailCtx}
        week={detailWeek} weekDays={detailWk.days} weekLabel={detailWk.key === thisWk.key ? "this week" : "next week"}
        todayIdx={detailWk.key === thisWk.key ? thisWk.todayIdx : -1}
        servingsDefault={servingsDefault} byId={byId} lastCooked={lastCooked.get(detailRecipe.id)}
        onPlace={(day, sv) => {
          updateWeek(w => setDay(w, day, { id: detailRecipe.id, servings: sv }), detailWk.key);
          flash(`"${detailRecipe.title}" → ${DAY_ABBR[day]}`, 2200);
          setDetailCtx(c => c && { ...c, day });
          setPickDay(null);
        }}
        onSlot={fn => updateWeek(w => fn(w), detailWk.key)}
        onRemoveDay={day => { updateWeek(w => clearDay(w, day), detailWk.key); setDetailCtx(c => c && { ...c, day: null }); }}
        onMove={(from, to) => { updateWeek(w => swapDays(w, from, to), detailWk.key); setDetailCtx(c => c && { ...c, day: to }); }}
        onToggleFavorite={() => toggleFavorite(detailRecipe)}
        onClose={() => setDetailCtx(null)}
        onSaveIngredients={handleSaveIngredients} onSaveRecipe={handleSaveRecipe} />}

      {/* ── drop tray — while a line is dragged, the aisles not on the list yet float
          at the bottom of the list pane, so any line can be dropped into a NEW aisle
          without scrolling all the way down to the chips under the list ── */}
      {drag && (() => {
        const trayZones = drag.src === "quick" ? quickEmptyZones : emptyZones;
        const pane = mainRef.current?.getBoundingClientRect();
        const bottom = pane ? Math.max(0, window.innerHeight - pane.bottom) : 0;
        return (
          <div ref={trayRef} style={{ position: "fixed", left: 0, right: 0, bottom, zIndex: 110,
            padding: "8px 12px 10px", background: "rgba(255,250,244,.97)", borderTop: `2px dashed ${MATCHA_DP}`,
            boxShadow: "0 -8px 20px rgba(80,50,20,.10)" }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.16em", color: INK_SOFT, margin: "0 2px 6px" }}>
              DROP IN ANOTHER AISLE — OR A NEW ONE
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 136, overflow: "hidden" }}>
              {[{ id: NEW_AISLE, label: "New aisle", isNew: true }, ...trayZones].map(z => {
                const over = drag.over === z.id;
                return (
                  <div key={z.id} data-ich-zone={z.id}
                    style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 38, padding: "6px 12px",
                      borderRadius: R_PILL, fontSize: 12.5, fontWeight: 800, whiteSpace: "nowrap", fontFamily: F_ROUND,
                      background: over ? MATCHA_DP : "#fff", color: over ? "#fff" : INK_SOFT,
                      border: `2px dashed ${over ? MATCHA_DP : LINE}` }}>
                    <I n={z.isNew ? "plus" : zoneIcon(z)} />{z.label}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
      {/* ── new aisle prompt — a line dropped on "+ New aisle" names it here ── */}
      {newAisleFor && (
        <div role="dialog" aria-label="Name the new aisle" onClick={() => setNewAisleFor(null)}
          style={{ position: "fixed", inset: 0, zIndex: 130, background: "rgba(80,50,20,.22)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <form onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); createAisleFor(); }}
            style={{ width: "100%", maxWidth: 380, background: CARD, borderRadius: R_LG, padding: 14, boxShadow: SHADOW_SOFT }}>
            <SecTag onCard k="plus" label="New aisle" />
            <div style={{ fontSize: 13.5, color: INK_SOFT, margin: "0 2px 10px", lineHeight: 1.5 }}>
              <b style={{ color: INK }}>{newAisleFor.name}</b> goes here, and stays here on every list from now on.
            </div>
            <input autoFocus value={newAisleFor.label} maxLength={40} placeholder="e.g. Household, Drogist, Baby"
              onChange={e => setNewAisleFor(v => v && { ...v, label: e.target.value })} aria-label="Aisle name"
              style={{ width: "100%", boxSizing: "border-box", minHeight: 44, borderRadius: R_SM, border: `2px solid ${LINE}`,
                background: "#fff", color: INK, fontFamily: F_ROUND, fontSize: 16, fontWeight: 700, padding: "8px 12px" }} />
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button type="submit" className="kg-ich-btn" disabled={!newAisleFor.label.trim()}
                style={{ flex: 1, background: newAisleFor.label.trim() ? MATCHA_DP : "#DFD3C8", border: "none", borderRadius: R_PILL,
                  color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 20px" }}>
                <I n="plus" />Create aisle
              </button>
              <button type="button" className="kg-ich-btn" onClick={() => setNewAisleFor(null)}
                style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT,
                  fontSize: 13.5, fontWeight: 800, minHeight: 48, padding: "12px 18px" }}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
      {/* ── drag ghost — follows the finger while a line moves to another aisle ── */}
      {drag && (
        <div aria-hidden="true" style={{ position: "fixed", left: drag.x, top: drag.y, zIndex: 120, pointerEvents: "none",
          transform: "translate(-50%, -130%)", background: MATCHA_DP, color: "#fff", borderRadius: R_PILL,
          padding: "8px 14px", fontSize: 14, fontWeight: 800, whiteSpace: "nowrap", boxShadow: "0 10px 24px rgba(63,143,90,.4)",
          fontFamily: F_ROUND, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon name="grip" size={16} stroke={2.2} />{drag.name}
        </div>
      )}

      {/* ── store floorplan sheet — shares the persisted ticks with SHOP ── */}
      {showRoute && <RouteSheet store={store} items={toBuy} pins={aislePins} order={aisleOrder}
        onSetup={() => { setShowRoute(false); setShowSetup(true); }}
        checked={aisleChecked} onToggle={toggleAisle} onClose={() => setShowRoute(false)} />}

      {/* ── store setup — floorplan boxes, aisle names/icons, walk order ── */}
      {showSetup && <StoreSetupSheet base={BASE_STORE} layout={planDoc.layout} onSave={saveLayout} onClose={() => setShowSetup(false)} />}

      {/* ── keep portrait: iPhone ignores the manifest lock, so a sideways phone gets this
          instead of a squashed app (CSS shows it only for a short, touch, landscape screen) ── */}
      <div className="kg-ich-rotate" role="alert" aria-live="polite">
        <Paw size={40} color={ACCENT_DP} />
        <div style={{ fontFamily: F_DISPLAY, fontSize: 20, fontWeight: 800, marginTop: 10 }}>Turn your phone upright</div>
        <div style={{ fontSize: 14, color: INK_SOFT, marginTop: 4 }}>Ichikawa works in portrait</div>
      </div>

      {/* ── pantry sheet — the stock itself, editable ── */}
      {showPantry && <PantrySheet store={store} items={pantry} today={today} pins={aislePins}
        onSet={(key, qty) => savePantry(cur => setStock(cur, key, qty, today))}
        onRemove={key => savePantry(cur => removeStock(cur, key))}
        onRemoveMany={keys => savePantry(cur => keys.reduce((acc, k) => removeStock(acc, k), cur))}
        onAdd={line => savePantry(cur => addStock(cur, [line], today))}
        onClose={() => setShowPantry(false)} />}

      {/* ── put-away sheet — confirm the weight you actually bought ── */}
      {/* ── regulars — the standing list, ticked onto this week's extras ── */}
      {regularsOpen && <RegularsSheet items={regulars} judge={regularsOpen.judge}
        onAdd={lines => { addMany(lines); setRegularsOpen(null); }}
        onUpsert={line => saveRegulars(cur => upsertRegular(cur, line))}
        onRemove={key => saveRegulars(cur => removeRegular(cur, key))}
        onClose={() => setRegularsOpen(null)} />}

      {putAwayItems && <PutAwaySheet items={putAwayItems}
        onConfirm={confirmPutAway} onClose={() => setPutAwayItems(null)} />}
    </div>
  );
}

// Pure: the totals implied by the step rows. total = every step's minutes,
// active = only the hands-on (✋ active) ones. Blank minutes count as 0.
const computeTimes = steps => {
  const mins = steps.map(s => {
    const n = s.minutes === "" ? 0 : Number(s.minutes);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return {
    total:  mins.reduce((a, n) => a + n, 0),
    active: steps.reduce((a, s, i) => a + (s.mode === "passive" ? 0 : mins[i]), 0),
  };
};

// Re-derive the times after a step change — unless the user hand-edited them.
// Wraps the RETURNED form of every step-mutating helper, so editing a step keeps
// the totals in sync; `timesManual` (set by typing in a time field) freezes them.
const withTimes = f => {
  if (f.timesManual) return f;
  const { total, active } = computeTimes(f.steps);
  return { ...f, totalTime: String(total), activeTime: String(active) };
};

// ─── Recipe card sheet — bottom sheet with the full cooking-mode detail ──────
// position:absolute child of the root (NOT fixed) so it works identically in
// the desktop takeover and inside MobileShell's visualViewport-sized area.
function RecipeSheet({ recipe: r, ctx, week, weekDays, weekLabel, todayIdx, servingsDefault, byId, lastCooked,
                       onPlace, onSlot, onRemoveDay, onMove, onToggleFavorite, onClose, onSaveRecipe }) {
  // Two ways in. From a DAY card the sheet is about that day: its servings
  // stepper changes the day (persisted), and the footer moves / removes it or
  // turns the next day into leftovers. From the LIBRARY the stepper is a
  // preview, and the footer puts the dish on a day at that many servings.
  const day = ctx && ctx.day != null && week[ctx.day] && week[ctx.day].id === r.id ? ctx.day : null;
  const slot = day != null ? week[day] : null;
  const cooks = cookServings(week);
  const src = day != null ? leftoverSource(week, day) : -1;
  const feeds = day != null && src < 0 ? feedsDays(week, day) : [];
  const [libServ, setLibServ] = useState(servingsDefault);
  // What the card shows amounts for: a cook day shows the whole pot (its own
  // servings + the leftover days it feeds); a leftover day shows its portion.
  const viewServ = slot ? (src >= 0 ? slot.servings : cooks[day]) : libServ;
  const onDays = week.map((s, i) => (s && s.id === r.id ? i : -1)).filter(i => i >= 0);
  // Full recipe editing — one unified edit mode covering title/tags/servings/times/
  // steps/ingredients. `form` holds every editable field as controlled strings
  // (quantities/minutes are BASE amounts per r.servings); null means "not editing".
  // Save persists the whole patch via the parent onSaveRecipe callback.
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [editErr, setEditErr] = useState("");
  const editing = form !== null;

  useEffect(() => {
    // While editing, Escape cancels the edit instead of closing the whole sheet.
    const onKey = e => {
      if (e.key !== "Escape") return;
      if (form !== null) { setForm(null); setEditErr(""); }
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, form]);

  const startEdit = () => {
    setEditErr("");
    setForm({
      title:       r.title || "",
      subtitle:    r.subtitle || "",
      cuisine:     r.cuisine || "",
      tags:        (r.tags || []).join(", "),
      // The editor opens at the SAME servings the card shows, with the amounts
      // scaled to match — what you saw is what you edit. Saving stores that as
      // the recipe's own yield (amounts are relative, so nothing else moves).
      servings:    viewServ,
      rescale:     true,
      totalTime:   r.totalTime == null ? "" : String(r.totalTime),
      activeTime:  r.activeTime == null ? "" : String(r.activeTime),
      parallelTip: r.parallelTip || "",
      ingredients: (r.ingredients || []).map(i => {
        const n = Number(i.qty);
        return { name: i.name || "", qty: Number.isFinite(n) && i.qty != null && i.qty !== "" ? String(roundQty(n * scaleFor(r, viewServ))) : "", unit: i.unit || "" };
      }),
      steps: normSteps(r.steps).map(s => ({
        text: s.text || "", minutes: s.minutes == null ? "" : String(s.minutes),
        mode: s.mode === "passive" ? "passive" : "active",
      })),
      // false = times auto-follow the steps. Opening the editor never recomputes
      // (that would silently rewrite the stored number before a single edit) — only
      // an actual step mutation does.
      timesManual: false,
    });
  };
  const cancelEdit = () => { setForm(null); setEditErr(""); };
  // The servings stepper in the editor. With "scale the amounts" on (default)
  // every quantity follows (2 → 4 doubles them); off, it only corrects the label
  // — for a recipe whose page said 4 but whose amounts were really for 2.
  const setFormServings = n => setForm(f => {
    const next = Math.max(1, Math.min(MAX_SERVINGS, n));
    if (!f.rescale || next === f.servings) return { ...f, servings: next };
    const k = next / f.servings;
    return { ...f, servings: next, ingredients: f.ingredients.map(row => {
      const q = Number(row.qty);
      return row.qty === "" || !Number.isFinite(q) ? row : { ...row, qty: String(roundQty(q * k)) };
    }) };
  });
  // Typing in either time field is a manual override — from then on step edits
  // leave the times alone (until the recalculate button puts them back on auto).
  const setField = (k, val) => setForm(f => (
    (k === "totalTime" || k === "activeTime")
      ? { ...f, [k]: val, timesManual: true }
      : { ...f, [k]: val }
  ));
  // ingredient rows
  const setIng    = (i, field, val) => setForm(f => ({ ...f, ingredients: f.ingredients.map((row, k) => (k === i ? { ...row, [field]: val } : row)) }));
  const removeIng = i => setForm(f => ({ ...f, ingredients: f.ingredients.filter((_, k) => k !== i) }));
  const addIng    = () => setForm(f => ({ ...f, ingredients: [...f.ingredients, { name: "", qty: "", unit: "" }] }));
  // step rows — every mutation runs through withTimes(), so the times follow the
  // steps live (unless the user hand-edited them, see setField).
  const setStep    = (i, field, val) => setForm(f => withTimes({ ...f, steps: f.steps.map((row, k) => (k === i ? { ...row, [field]: val } : row)) }));
  const removeStep = i => setForm(f => withTimes({ ...f, steps: f.steps.filter((_, k) => k !== i) }));
  const addStep    = () => setForm(f => withTimes({ ...f, steps: [...f.steps, { text: "", minutes: "", mode: "active" }] }));
  const toggleStepMode = i => setForm(f => withTimes({ ...f, steps: f.steps.map((row, k) => (k === i ? { ...row, mode: row.mode === "passive" ? "active" : "passive" } : row)) }));
  const moveStep = (i, dir) => setForm(f => {
    const j = i + dir;
    if (j < 0 || j >= f.steps.length) return f;
    const s = f.steps.slice(); [s[i], s[j]] = [s[j], s[i]];
    return withTimes({ ...f, steps: s });
  });
  // Force a re-sync: recompute both times from the step rows AND drop the manual
  // override, so the times auto-follow the steps again from here on.
  const recalcTimes = () => setForm(f => withTimes({ ...f, timesManual: false }));
  const saveEdit = async () => {
    const num = v => {
      if (v === "" || v == null) return undefined;
      const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : undefined;
    };
    // Partial patch — only send fields that survive sanitizing; numbers left blank
    // are omitted so a blank field never wipes an existing value on the server.
    const patch = {
      title:       form.title.trim(),
      subtitle:    form.subtitle.trim(),
      cuisine:     form.cuisine.trim(),
      parallelTip: form.parallelTip.trim(),
      tags:        form.tags.split(",").map(t => t.trim()).filter(Boolean),
      ingredients: form.ingredients
        .map(row => ({ name: row.name.trim(), qty: row.qty === "" ? null : Number(row.qty), unit: row.unit.trim() }))
        .filter(row => row.name && (row.qty === null || Number.isFinite(row.qty))),
      steps: form.steps
        .map(row => {
          const m = row.minutes === "" ? null : Number(row.minutes);
          return { text: row.text.trim(), minutes: (m != null && Number.isFinite(m) && m >= 0) ? m : null,
            mode: row.mode === "passive" ? "passive" : "active" };
        })
        .filter(row => row.text),
    };
    const sv = num(form.servings);   if (sv !== undefined && sv > 0) patch.servings = sv;
    const tt = num(form.totalTime);  if (tt !== undefined) patch.totalTime = tt;
    const at = num(form.activeTime); if (at !== undefined) patch.activeTime = at;
    setSaving(true); setEditErr("");
    try {
      await onSaveRecipe(r.id, patch);
      setForm(null);
    } catch {
      setEditErr("Saving failed — please try again.");
    } finally {
      setSaving(false);
    }
  };
  // Local styles for the edit form fields (kawaii-consistent with the ingredient editor).
  const fLabel = { fontSize: 12, fontWeight: 800, color: INK_SOFT, letterSpacing: "0.04em", marginBottom: 5, display: "block" };
  // 16px is the floor: below it, iOS Safari zooms the page in on focus.
  const fInput = { width: "100%", boxSizing: "border-box", fontFamily: F_ROUND, fontSize: 16, fontWeight: 600, color: INK,
    background: RICE, border: `1px solid ${LINE}`, borderRadius: R_SM, padding: "9px 11px" };
  const miniBtn = { width: 30, height: 30, borderRadius: "50%", border: "none", background: "#fff", color: INK,
    fontSize: 14, fontWeight: 800, lineHeight: 1, cursor: "pointer", boxShadow: SHADOW_SOFT };

  const scale = scaleFor(r, viewServ);
  const cz = cuisineOf(r.cuisine);
  const t = cookTiming(r);
  const activeFlex = t.active || 1;
  const passiveFlex = t.passive;

  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 80, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label={r.title} className="kg-ich-sheet"
        style={{ position: "relative", width: "100%", maxWidth: 560, maxHeight: "97%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        {/* close stays pinned to the sheet; everything else scrolls (the header is not sticky, 13DEC26) */}
        <CloseButton onClick={onClose} style={{ boxShadow: SHADOW_SOFT, zIndex: 3 }} />
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column" }}>
        {/* sheet header — pastel food banner + drag handle */}
        <div style={{ flexShrink: 0, position: "relative", padding: "10px 20px 16px", background: `linear-gradient(150deg, ${cz.a}, ${cz.b})` }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(91,71,80,.28)", margin: "0 auto 10px" }} />
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* the dish photo, as on the library row — falls back to the cuisine icon */}
            <span style={{ position: "relative", width: 64, height: 64, flexShrink: 0, borderRadius: R_MD, overflow: "hidden", display: "grid", placeItems: "center", background: "rgba(255,255,255,.75)", color: INK, boxShadow: "0 4px 10px rgba(150,110,80,.18)" }}>
              <Icon name={cz.icon} size={32} stroke={1.8} style={{ verticalAlign: "middle" }} />
              {r.image && (
                <img src={r.image} alt="" onError={e => { e.currentTarget.style.display = "none"; }}
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
              )}
            </span>
            <div style={{ minWidth: 0, paddingRight: 84 }}>
              <h2 style={{ fontFamily: F_DISPLAY, fontSize: 19, fontWeight: 800, color: INK, lineHeight: 1.25, margin: 0 }}>{r.title}</h2>
              {r.subtitle && <div className="kg-ich-clamp" style={{ fontSize: 13, color: "rgba(91,71,80,.8)", marginTop: 2, fontWeight: 600 }}>{r.subtitle}</div>}
              <div style={{ fontSize: 12, color: "rgba(91,71,80,.75)", marginTop: 4, fontWeight: 700 }}>
                {lastCooked ? `Cooked ${lastCooked.count}× · last ${fmtISO(lastCooked.date)}` : "Not cooked yet"}
              </div>
            </div>
          </div>
          <button className="kg-ich-btn" onClick={onToggleFavorite} aria-pressed={!!r.favorite}
            aria-label={r.favorite ? "Unstar this recipe" : "Star this recipe as a favourite"}
            style={{ position: "absolute", top: 14, right: 60, width: 36, height: 36, borderRadius: "50%",
              background: r.favorite ? "#FFF3D1" : "rgba(255,255,255,.85)", border: "none", color: r.favorite ? "#E0A21B" : INK_SOFT,
              fontSize: 18, lineHeight: 1, fontWeight: 800, boxShadow: SHADOW_SOFT, padding: 0, display: "grid", placeItems: "center" }}><Icon name="star" size={19} stroke={1.9} fill={r.favorite ? "currentColor" : "none"} /></button>
          <div style={{ display: "flex", gap: 7, marginTop: 12, flexWrap: "wrap" }}>
            {r.cuisine && <span style={{ fontSize: 12.5, fontWeight: 800, color: ACCENT_DP, background: "rgba(255,255,255,.7)", borderRadius: R_PILL, padding: "3px 11px" }}>{r.cuisine}</span>}
            <span style={{ fontSize: 12.5, fontWeight: 800, color: INK, background: "rgba(255,255,255,.7)", borderRadius: R_PILL, padding: "3px 11px" }}><I n="users" gap="0.25em" />{viewServ} {viewServ === 1 ? "serving" : "servings"}</span>
            {(r.tags || []).map(t2 => (
              <span key={t2} style={{ fontSize: 12.5, fontWeight: 700, color: INK_SOFT, background: "rgba(255,255,255,.55)", borderRadius: R_PILL, padding: "3px 11px" }}>{t2}</span>
            ))}
          </div>
        </div>

        {/* sheet body — scrolls together with the header (one scroller above) */}
        <div style={{ flexShrink: 0, padding: "18px 20px 20px",
          display: "flex", flexDirection: "column", gap: 16 }}>

          {!editing && (<>
          {/* ── COOKING MODE ── */}
          <div style={{ fontFamily: F_DISPLAY, fontSize: 15, fontWeight: 800, color: MATCHA_DP,
            display: "flex", alignItems: "center", gap: 8 }}>
            <I n="flame" gap="0" />Cooking mode <span style={{ fontFamily: F_ROUND, fontSize: 13, fontWeight: 600, color: INK_SOFT }}>· every phase, every minute</span>
          </div>

          {/* total + split bar */}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase", color: INK_SOFT }}>Total time</div>
              <div style={{ fontFamily: F_DISPLAY, fontSize: 34, fontWeight: 800, color: ACCENT_DP, lineHeight: 1 }}>
                {t.total}<span style={{ fontFamily: F_ROUND, fontSize: 13, fontWeight: 600, color: INK_SOFT }}> min</span>
              </div>
            </div>
            <div role="img" aria-label={`${t.active} minutes active, ${t.passive} minutes waiting`}
              style={{ display: "flex", gap: 4, flex: 1, minWidth: 200, height: 40, borderRadius: R_PILL,
                overflow: "hidden", boxShadow: SHADOW_SOFT }}>
              <div style={{ flex: activeFlex, background: ACCENT, display: "flex", alignItems: "center", justifyContent: "center",
                color: "#fff", fontSize: 12.5, fontWeight: 800, whiteSpace: "nowrap" }}>{t.active}′ active</div>
              {passiveFlex > 0 && (
                <div style={{ flex: passiveFlex, background: RAMUNE, display: "flex", alignItems: "center", justifyContent: "center",
                  color: "#2E6E77", fontSize: 12.5, fontWeight: 800, whiteSpace: "nowrap" }}>{t.passive}′ waiting</div>
              )}
            </div>
          </div>

          {/* parallel-work tip */}
          {t.tip && (
            <div style={{ background: "#FFF7E6", borderRadius: R_MD, padding: "12px 15px", fontSize: 13.5, color: INK,
              boxShadow: SHADOW_SOFT, lineHeight: 1.5 }}>
              <I n="bulb" /><b style={{ color: ACCENT_DP }}>Parallel:</b> {t.tip}
            </div>
          )}

          {/* per-phase step timeline */}
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 9 }}>
            {t.steps.map((s, i) => {
              const passive = s.mode === "passive";
              return (
                <li key={i} style={{ display: "flex", alignItems: "flex-start", gap: 12, background: RICE,
                  borderRadius: R_MD, padding: "11px 13px" }}>
                  <span style={{ flex: "0 0 auto", width: 28, height: 28, borderRadius: "50%", background: MATCHA,
                    color: "#fff", fontWeight: 800, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                  <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: INK, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>{s.text}</span>
                  {s.minutes != null && (
                    <span style={{ flex: "0 0 auto", fontSize: 13, fontWeight: 800, padding: "5px 11px", borderRadius: R_PILL,
                      whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums",
                      background: passive ? "#E4F3F5" : "#DFF2E4", color: passive ? RAMUNE_DP : ACCENT_DP }}>
                      {s.minutes}′{passive ? " waiting" : ""}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <p style={{ fontSize: 13, color: INK_SOFT, margin: 0, lineHeight: 1.6 }}>
            <b style={{ color: INK }}>Pink = hands busy, blue = you're free.</b> Per-phase times are an estimate from the recipe — feel free to adjust them.
          </p>
          </>)}

          {/* ── INGREDIENTS (read-only) heading + edit toggle ── */}
          {!editing && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 2 }}>
              <div style={{ fontFamily: F_DISPLAY, fontSize: 15, fontWeight: 800, color: MATCHA_DP }}><I n="list" />Ingredients</div>
              {/* the servings the amounts below are for — a day's own number from a day card */}
              {slot && src < 0 && feeds.length ? (
                <span style={{ fontSize: 12, fontWeight: 800, color: "#C58A16", background: "#FFF5DE", borderRadius: R_PILL, padding: "4px 10px" }}>
                  for {viewServ} · incl. {feeds.map(j => DAY_ABBR[j]).join("+")}
                </span>
              ) : (
                <Stepper value={viewServ} min={1} max={MAX_SERVINGS} size={30} label="servings"
                  onChange={n => (slot ? onSlot(w => setDay(w, day, { ...slot, servings: n })) : setLibServ(n))} />
              )}
              <button className="kg-ich-btn" onClick={startEdit} aria-label="Edit recipe"
                style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, background: "#EEF8F0", border: "none",
                  borderRadius: R_PILL, color: ACCENT_DP, fontSize: 12.5, fontWeight: 800, padding: "6px 13px",
                  boxShadow: SHADOW_SOFT, cursor: "pointer" }}>
                <I n="edit" />Edit recipe
              </button>
            </div>
          )}

          {!editing ? (
            /* read view — scaled to the servings setting */
            <div>
              {(r.ingredients || []).length === 0 && (
                <div style={{ fontSize: 13.5, color: INK_SOFT, padding: "8px 0" }}>
                  No ingredients yet — tap <b style={{ color: ACCENT_DP }}>Edit recipe</b> to add them.
                </div>
              )}
              {(r.ingredients || []).map((ing, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, fontSize: 14, color: INK,
                  minHeight: 40, padding: "4px 0", borderBottom: `1px solid ${LINE}` }}>
                  <span style={{ fontWeight: 600 }}>{displayName(ing.name)}</span>
                  <span style={{ fontWeight: 800, color: ACCENT_DP, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                    {ingAmount(ing, scale)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            /* ── FULL EDITOR — recipe fields + ingredients + steps ── */
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {/* recipe fields — labels are chrome (English); the VALUES you type are
                  recipe content and stay in whatever language the recipe is in. The
                  cuisine example stays Dutch on purpose: it is a lookup key into
                  CUISINE, whose keys match the corpus' own values. */}
              <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                <div>
                  <label style={fLabel}>Title</label>
                  <input value={form.title} onChange={e => setField("title", e.target.value)}
                    placeholder="Recipe title" aria-label="Title" style={{ ...fInput, fontWeight: 800 }} />
                </div>
                <div>
                  <label style={fLabel}>Subtitle</label>
                  <input value={form.subtitle} onChange={e => setField("subtitle", e.target.value)}
                    placeholder="Short description" aria-label="Subtitle" style={fInput} />
                </div>
                <div style={{ display: "flex", gap: 9 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <label style={fLabel}>Cuisine</label>
                    <input value={form.cuisine} onChange={e => setField("cuisine", e.target.value)}
                      placeholder="e.g. Italiaans" aria-label="Cuisine" style={fInput} />
                  </div>
                  <div style={{ flexShrink: 0 }}>
                    <label style={fLabel}>Servings</label>
                    <Stepper value={form.servings} min={1} max={MAX_SERVINGS} size={34} label="recipe servings"
                      onChange={setFormServings} />
                  </div>
                </div>
                <div style={{ display: "flex", gap: 9 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <label style={fLabel}>Total time (min)</label>
                    <input value={form.totalTime} onChange={e => setField("totalTime", e.target.value)}
                      inputMode="numeric" placeholder="30" aria-label="Total time in minutes"
                      style={{ ...fInput, textAlign: "center", fontVariantNumeric: "tabular-nums" }} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <label style={fLabel}>Hands-on (min)</label>
                    <input value={form.activeTime} onChange={e => setField("activeTime", e.target.value)}
                      inputMode="numeric" placeholder="15" aria-label="Active time in minutes"
                      style={{ ...fInput, textAlign: "center", fontVariantNumeric: "tabular-nums" }} />
                  </div>
                </div>
                {/* recalculate — puts the times back on automatic and refills them from the steps */}
                <div>
                  <button className="kg-ich-btn" onClick={recalcTimes}
                    title="Recalculate the times from the steps"
                    aria-label="Recalculate the times from the steps and let them follow automatically again"
                    style={{ display: "inline-flex", alignItems: "center", gap: 7, background: "transparent",
                      border: `2px dashed ${MATCHA}`, borderRadius: R_PILL, color: MATCHA_DP, fontSize: 13.5, fontWeight: 800,
                      padding: "8px 16px", cursor: "pointer" }}>
                    <I n="timer" />Recalculate from steps
                  </button>
                  {form.steps.filter(s => s.minutes === "").length > 0 && (
                    <div style={{ fontSize: 12, color: INK_SOFT, fontWeight: 700, marginTop: 6 }}>
                      {form.steps.filter(s => s.minutes === "").length === 1
                        ? "1 step without minutes counts as 0"
                        : `${form.steps.filter(s => s.minutes === "").length} steps without minutes count as 0`}
                    </div>
                  )}
                </div>
                <div>
                  <label style={fLabel}>Tags (comma-separated)</label>
                  <input value={form.tags} onChange={e => setField("tags", e.target.value)}
                    placeholder="kip, oven, snel" aria-label="Tags" style={fInput} />
                </div>
                <div>
                  <label style={fLabel}>Parallel tip</label>
                  <textarea value={form.parallelTip} onChange={e => setField("parallelTip", e.target.value)}
                    placeholder="What can run at the same time?" aria-label="Parallel tip" rows={2}
                    style={{ ...fInput, resize: "vertical", lineHeight: 1.5 }} />
                </div>
              </div>

              {/* ingredients */}
              <div>
                <div style={{ fontFamily: F_DISPLAY, fontSize: 14, fontWeight: 800, color: MATCHA_DP, marginBottom: 4 }}><I n="list" />Ingredients</div>
                <div style={{ fontSize: 12, color: INK_SOFT, fontWeight: 700, marginBottom: 6, lineHeight: 1.5 }}>
                  Amounts for <b style={{ color: INK }}>{form.servings} {form.servings === 1 ? "serving" : "servings"}</b> — the same numbers the card showed.
                  The week list scales them to each day's servings.
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: INK_SOFT,
                  marginBottom: 10, cursor: "pointer" }}>
                  <input type="checkbox" checked={form.rescale} onChange={e => setForm(f => ({ ...f, rescale: e.target.checked }))}
                    style={{ width: 18, height: 18, accentColor: MATCHA_DP, margin: 0 }} />
                  Changing servings scales the amounts (untick to only fix the number)
                </label>
                <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                  {form.ingredients.map((row, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input value={row.name} onChange={e => setIng(i, "name", e.target.value)} placeholder="ingredient"
                        aria-label={`Name of ingredient ${i + 1}`} style={{ ...fInput, flex: 1, minWidth: 0 }} />
                      <input value={row.qty} onChange={e => setIng(i, "qty", e.target.value)} placeholder="0" inputMode="decimal"
                        aria-label={`Quantity ${i + 1}`}
                        style={{ ...fInput, width: 58, flexShrink: 0, fontWeight: 800, color: ACCENT_DP, textAlign: "right", padding: "9px 8px", fontVariantNumeric: "tabular-nums" }} />
                      <input value={row.unit} onChange={e => setIng(i, "unit", e.target.value)} placeholder="g"
                        aria-label={`Unit ${i + 1}`}
                        style={{ ...fInput, width: 62, flexShrink: 0, fontWeight: 700, padding: "9px 8px" }} />
                      <button className="kg-ich-btn" onClick={() => removeIng(i)} aria-label={`Remove ${row.name || `ingredient ${i + 1}`}`}
                        style={{ flexShrink: 0, width: 32, height: 32, borderRadius: "50%", border: "none", background: "#FFE9EC",
                          color: AZUKI, fontSize: 15, fontWeight: 800, lineHeight: 1, cursor: "pointer" }}>×</button>
                    </div>
                  ))}
                </div>
                <button className="kg-ich-btn" onClick={addIng}
                  style={{ marginTop: 9, alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 7, background: "transparent",
                    border: `2px dashed ${MATCHA}`, borderRadius: R_PILL, color: MATCHA_DP, fontSize: 13.5, fontWeight: 800,
                    padding: "8px 16px", cursor: "pointer" }}>
                  <I n="plus" />Add ingredient
                </button>
              </div>

              {/* steps */}
              <div>
                <div style={{ fontFamily: F_DISPLAY, fontSize: 14, fontWeight: 800, color: MATCHA_DP, marginBottom: 4 }}><I n="flame" />Steps</div>
                <div style={{ fontSize: 12, color: INK_SOFT, fontWeight: 700, marginBottom: 9 }}>
                  Pink = hands busy (active), blue = waiting (passive). Minutes drive the timeline.
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                  {form.steps.map((row, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, background: RICE,
                      borderRadius: R_MD, padding: "10px 11px" }}>
                      <span style={{ flex: "0 0 auto", width: 24, height: 24, borderRadius: "50%", background: MATCHA,
                        color: "#fff", fontWeight: 800, fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center", marginTop: 2 }}>{i + 1}</span>
                      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
                        <textarea value={row.text} onChange={e => setStep(i, "text", e.target.value)} placeholder="What happens in this step?"
                          aria-label={`Step ${i + 1} text`} rows={2}
                          style={{ ...fInput, background: "#fff", resize: "vertical", lineHeight: 1.45 }} />
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <input value={row.minutes} onChange={e => setStep(i, "minutes", e.target.value)} placeholder="min" inputMode="numeric"
                            aria-label={`Step ${i + 1} minutes`}
                            style={{ ...fInput, background: "#fff", width: 62, flexShrink: 0, textAlign: "center", fontWeight: 800, fontVariantNumeric: "tabular-nums" }} />
                          <button className="kg-ich-btn" onClick={() => toggleStepMode(i)}
                            aria-label={`Step ${i + 1} is ${row.mode === "passive" ? "waiting" : "active"} — switch`}
                            style={{ border: "none", borderRadius: R_PILL, fontSize: 12, fontWeight: 800, padding: "7px 13px", cursor: "pointer",
                              background: row.mode === "passive" ? "#E4F3F5" : "#DFF2E4", color: row.mode === "passive" ? RAMUNE_DP : ACCENT_DP }}>
                            {row.mode === "passive" ? <><I n="clock" gap="0.25em" />waiting</> : <><I n="hand" gap="0.25em" />active</>}
                          </button>
                          <div style={{ marginLeft: "auto", display: "flex", gap: 5 }}>
                            <button className="kg-ich-btn" onClick={() => moveStep(i, -1)} disabled={i === 0}
                              aria-label={`Move step ${i + 1} up`} style={{ ...miniBtn, opacity: i === 0 ? 0.4 : 1 }}>↑</button>
                            <button className="kg-ich-btn" onClick={() => moveStep(i, 1)} disabled={i === form.steps.length - 1}
                              aria-label={`Move step ${i + 1} down`} style={{ ...miniBtn, opacity: i === form.steps.length - 1 ? 0.4 : 1 }}>↓</button>
                            <button className="kg-ich-btn" onClick={() => removeStep(i)} aria-label={`Remove step ${i + 1}`}
                              style={{ ...miniBtn, background: "#FFE9EC", color: AZUKI }}>×</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <button className="kg-ich-btn" onClick={addStep}
                  style={{ marginTop: 9, alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 7, background: "transparent",
                    border: `2px dashed ${MATCHA}`, borderRadius: R_PILL, color: MATCHA_DP, fontSize: 13.5, fontWeight: 800,
                    padding: "8px 16px", cursor: "pointer" }}>
                  <I n="plus" />Add step
                </button>
              </div>

              {editErr && (
                <div role="alert" style={{ fontSize: 13, fontWeight: 700, color: AZUKI }}>{editErr}</div>
              )}
              <div style={{ display: "flex", gap: 10, marginTop: 2, position: "sticky", bottom: 0,
                background: CARD, paddingTop: 10, paddingBottom: 2 }}>
                <button className="kg-ich-btn" onClick={saveEdit} disabled={saving}
                  style={{ background: MATCHA, border: "none", borderRadius: R_PILL, color: "#fff", fontSize: 14, fontWeight: 800,
                    padding: "10px 22px", minHeight: 44, boxShadow: SHADOW_SOFT, cursor: saving ? "wait" : "pointer",
                    opacity: saving ? 0.7 : 1 }}>
                  {saving ? "Saving…" : "Save recipe"}
                </button>
                <button className="kg-ich-btn" onClick={cancelEdit} disabled={saving}
                  style={{ background: "transparent", border: `1px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT,
                    fontSize: 14, fontWeight: 800, padding: "10px 22px", minHeight: 44, cursor: "pointer" }}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
        </div>{/* /scroller */}

        {/* sheet footer — the day this dish is on (move / leftovers / remove),
            or, from the library, which day to put it on */}
        {!editing && (
        <div style={{ flexShrink: 0, padding: "10px 16px", paddingBottom: "max(12px, env(safe-area-inset-bottom))",
          borderTop: `1px solid ${LINE}`, display: "flex", flexDirection: "column", gap: 8, background: "#FFFDFB" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ flex: 1, fontSize: 11.5, fontWeight: 800, letterSpacing: "0.14em", color: INK_SOFT, textTransform: "uppercase" }}>
              {slot ? `On ${DAY_FULL[day].toLowerCase()} · move to` : `Put on a day · ${weekLabel}`}
            </span>
            {slot && (
              <button className="kg-ich-btn" onClick={() => onRemoveDay(day)}
                style={{ background: "#FFE9EC", border: "none", borderRadius: R_PILL, color: AZUKI, fontSize: 12.5,
                  fontWeight: 800, minHeight: 34, padding: "6px 12px" }}>
                Remove from {DAY_ABBR[day]}
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 5 }}>
            {weekDays.map((d, i) => {
              const here = slot ? i === day : onDays.includes(i);
              const other = week[i] && !(week[i].id === r.id);
              const otherTitle = other ? (byId(week[i].id)?.title || "") : "";
              return (
                <button key={i} className="kg-ich-btn" aria-pressed={here}
                  title={here ? "" : other ? `${slot ? "Swap with" : "Replace"} "${otherTitle}"` : `${DAY_FULL[i].toLowerCase()} is free`}
                  aria-label={`${slot ? "Move to" : "Put on"} ${DAY_FULL[i].toLowerCase()}${other ? ` (now: ${otherTitle})` : ""}`}
                  onClick={() => { if (here) return; slot ? onMove(day, i) : onPlace(i, libServ); }}
                  style={{ flex: 1, minWidth: 0, minHeight: 46, borderRadius: R_SM, padding: "4px 0",
                    border: here ? "none" : `2px ${other ? "solid" : "dashed"} ${other ? LINE : "#BFE3C9"}`,
                    background: here ? ACCENT : other ? "#FBF3E8" : "#fff", color: here ? "#fff" : other ? INK_SOFT : ACCENT_DP,
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1,
                    fontSize: 11, fontWeight: 800, letterSpacing: "0.04em", opacity: todayIdx >= 0 && i < todayIdx && !here ? 0.55 : 1 }}>
                  <span>{DAY_ABBR[i]}</span>
                  <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.8 }}>{here ? <Icon name="check" size={12} stroke={2.6} /> : other ? "•" : String(d.getDate()).padStart(2, "0")}</span>
                </button>
              );
            })}
          </div>
          {slot && src < 0 && day + 1 < DAYS && !week[day + 1] && (
            <button className="kg-ich-btn" onClick={() => onSlot(w => setDay(w, day + 1, { id: r.id, servings: slot.servings, leftover: true }))}
              style={{ background: "#E4F3F5", border: "none", borderRadius: R_PILL, color: RAMUNE_DP, fontSize: 13,
                fontWeight: 800, minHeight: 40, padding: "8px 14px" }}>
              <I n="reheat" />Cook extra — {DAY_FULL[day + 1].toLowerCase()} eats the leftovers
            </button>
          )}
          {slot && src >= 0 && (
            <button className="kg-ich-btn" onClick={() => onSlot(w => setDay(w, day, { id: r.id, servings: slot.servings }))}
              style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT, fontSize: 13,
                fontWeight: 800, minHeight: 40, padding: "8px 14px" }}>
              Cook it fresh on {DAY_ABBR[day]} instead of leftovers
            </button>
          )}
          {!slot && onDays.length > 0 && (
            <span style={{ fontSize: 12, fontWeight: 700, color: INK_SOFT }}>
              Already on {onDays.map(i => DAY_ABBR[i]).join(" · ")} — tap another day to add it again.
            </span>
          )}
        </div>
        )}
      </div>
    </div>
  );
}

// ─── Start-a-week-plan sheet — what the + in the tab bar opens ───────────────
// Pick the week (this one, or next — next is preselected on Sunday or when the rest of this
// week is already planned), then one tap: Surprise me fills the empty days, or "Pick dishes
// myself" opens the library with the first free day waiting.
function WeekStartSheet({ weeks, initial, hasRecipes, onStart, onClose }) {
  const [offset, setOffset] = useState(initial);
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const wk = weeks[offset];
  const full = wk.open === 0;
  const big = (bg, fg) => ({ display: "flex", alignItems: "center", gap: 14, width: "100%", textAlign: "left", border: "none",
    borderRadius: R_LG, padding: "14px 16px", minHeight: 72, background: bg, color: fg, boxShadow: SHADOW_SOFT });
  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 86, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Start a week plan" className="kg-ich-sheet"
        style={{ width: "100%", maxWidth: 520, maxHeight: "92%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        <div style={{ position: "relative", padding: "10px 20px 16px", background: `linear-gradient(150deg, ${ACCENT}, ${ACCENT_DEEP})`, color: "#fff" }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(255,255,255,.45)", margin: "0 auto 10px" }} />
          <CloseButton onClick={onClose} />
          <div style={{ display: "flex", alignItems: "center", gap: 12, paddingRight: 48 }}>
            <span style={{ width: 46, height: 46, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center", background: "rgba(255,255,255,.28)" }}>
              <Icon name="plan" size={26} stroke={2} style={{ verticalAlign: "middle" }} />
            </span>
            <div>
              <div style={{ fontFamily: F_DISPLAY, fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>Start a week plan</div>
              <div style={{ fontSize: 12.5, opacity: .95, marginTop: 2, fontWeight: 600 }}>Pick the week, then fill it in one tap</div>
            </div>
          </div>
        </div>
        <div style={{ overflowY: "auto", padding: "16px 16px calc(18px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 12 }}>
          <div role="tablist" aria-label="Which week" style={{ display: "flex", gap: 6, background: "#fff", borderRadius: R_PILL, padding: 4, boxShadow: SHADOW_SOFT }}>
            {weeks.map(w => {
              const on = w.offset === offset;
              return (
                <button key={w.offset} role="tab" aria-selected={on} className="kg-ich-btn" onClick={() => setOffset(w.offset)}
                  style={{ flex: 1, border: "none", borderRadius: R_PILL, minHeight: 48, padding: "6px 8px",
                    background: on ? ACCENT : "transparent", color: on ? "#fff" : INK_SOFT, fontWeight: 800, lineHeight: 1.2 }}>
                  <span style={{ display: "block", fontSize: 14 }}>{w.label}</span>
                  <span style={{ display: "block", fontSize: 11, opacity: .9 }}>from {w.from} · {w.planned}/7 planned</span>
                </button>
              );
            })}
          </div>
          {full ? (
            <>
              <p style={{ margin: "4px 2px", fontSize: 14, color: INK_SOFT, lineHeight: 1.5 }}>
                {wk.label} is already planned. Open it to swap a day, or pick the other week.
              </p>
              <button className="kg-ich-btn" onClick={() => onStart(offset, "open")} style={big("#fff", INK)}>
                <Icon name="next" size={26} stroke={2} style={{ color: ACCENT_DP }} />
                <span style={{ fontSize: 15.5, fontWeight: 800 }}>Open {wk.label.toLowerCase()}</span>
              </button>
            </>
          ) : (
            <>
              <button className="kg-ich-btn" onClick={() => onStart(offset, "surprise")} disabled={!hasRecipes}
                style={{ ...big(`linear-gradient(150deg, ${ACCENT}, ${ACCENT_DEEP})`, "#fff"), opacity: hasRecipes ? 1 : .55,
                  boxShadow: "0 8px 18px rgba(78,158,104,.30)" }}>
                <Icon name="dice" size={30} stroke={1.9} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 15.5, fontWeight: 800 }}>Surprise me</span>
                  <span style={{ display: "block", fontSize: 12.5, fontWeight: 600, opacity: .95 }}>
                    Fill the {wk.open} empty {wk.open === 1 ? "day" : "days"} — favourites first, nothing from the last two weeks
                  </span>
                </span>
              </button>
              <button className="kg-ich-btn" onClick={() => onStart(offset, "pick")} disabled={!hasRecipes}
                style={{ ...big("#fff", INK), opacity: hasRecipes ? 1 : .55 }}>
                <Icon name="book" size={28} stroke={1.9} style={{ color: MATCHA_DP }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 15.5, fontWeight: 800 }}>Pick dishes myself</span>
                  <span style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: INK_SOFT }}>Your recipes open with the first free day waiting</span>
                </span>
              </button>
              {!hasRecipes && <p style={{ margin: "2px", fontSize: 13, color: INK_SOFT }}>No recipes yet — add one in Recipes first.</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Add-a-recipe sheet — two ways in: a link, or a photo ────────────────────
// Same bottom-sheet / centered-modal shell as the others (position:absolute so it
// works in both mounts).
//   🔗 URL   — the server pulls the page's schema.org JSON-LD into the corpus and
//              hands the normalized recipe back, straight into the library.
//   📷 PHOTO — a snapshot of a cookbook page is only STORED (photo inbox). No AI
//              runs here and nothing lands in the library yet, so the copy must
//              not promise that: reading the page into a recipe is a separate
//              press on the queue card ("Make a recipe ✨").
function AddRecipeSheet({ url, setUrl, busy, err, dup, onSubmit, onForce, onClose,
                          photoBusy, photoErr, photoOk, onSubmitPhoto }) {
  const inputRef = useRef(null);
  const fileRef  = useRef(null);
  const [file, setFile] = useState(null);       // the chosen photo (File)
  const [pNote, setPNote] = useState("");       // optional "cookbook p. 42"
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => { if (inputRef.current) inputRef.current.focus(); }, []);

  // Clear the picker after a stored photo so a second cookbook page can go
  // straight in — the sheet stays open on purpose (pages come in pairs).
  async function submitPhoto() {
    const ok = await onSubmitPhoto(file, pNote);
    if (ok) {
      setFile(null);
      setPNote("");
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 86, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Add a recipe" className="kg-ich-sheet"
        style={{ width: "100%", maxWidth: 520, maxHeight: "92%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        {/* header — matcha banner */}
        <div style={{ position: "relative", padding: "10px 20px 16px", background: `linear-gradient(150deg, ${MATCHA}, ${RAMUNE})`, color: "#fff" }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(255,255,255,.45)", margin: "0 auto 10px" }} />
          <CloseButton onClick={onClose} />
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 46, height: 46, flexShrink: 0, borderRadius: "50%", display: "grid", placeItems: "center", background: "rgba(255,255,255,.28)" }}><Icon name="book" size={26} stroke={2} style={{ verticalAlign: "middle" }} /></span>
            <div>
              <h2 style={{ fontFamily: F_DISPLAY, fontSize: 18, fontWeight: 800, margin: 0, lineHeight: 1.2 }}>Add a recipe</h2>
              <div style={{ fontSize: 12.5, opacity: .95, marginTop: 2, fontWeight: 600 }}>Paste a link — or photograph a recipe page</div>
            </div>
          </div>
        </div>

        {/* body — scrolls, because it now carries two ways in (link + photo) */}
        <div style={{ overflowY: "auto", WebkitOverflowScrolling: "touch" }}>
        {/* ① the link field + submit */}
        <form onSubmit={onSubmit} style={{ padding: "18px 20px 4px", display: "flex", flexDirection: "column", gap: 14 }}>
          <input ref={inputRef} type="url" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
            className="kg-ich-search-input" value={url} onChange={e => setUrl(e.target.value)}
            placeholder="https://… (a recipe from any site)" disabled={busy}
            style={{ padding: "12px 16px" }} />
          {err && (
            <div role="alert" style={{ background: "#FFECEF", color: AZUKI, fontSize: 13, fontWeight: 700,
              borderRadius: R_MD, padding: "10px 13px", lineHeight: 1.5 }}>
              <I n={dup ? "book" : "alert"} />{err}
              {/* the block is a warning, not a wall — two dishes can share a name */}
              {dup && (
                <button type="button" className="kg-ich-btn" onClick={onForce} disabled={busy}
                  style={{ display: "block", marginTop: 9, background: "#fff", border: `2px solid ${AZUKI}`,
                    borderRadius: R_PILL, color: AZUKI, fontSize: 13, fontWeight: 800, minHeight: 44,
                    padding: "9px 16px", cursor: busy ? "wait" : "pointer" }}>
                  Add it anyway
                </button>
              )}
            </div>
          )}
          <p style={{ fontSize: 12.5, color: G_MUTED, margin: 0, lineHeight: 1.6 }}>
            Works with most recipe sites (HelloFresh, Colruyt, Dagelijkse Kost…). The dish lands straight in your library.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 2 }}>
            <button type="button" className="kg-ich-btn" onClick={onClose} disabled={busy}
              style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL,
                color: INK_SOFT, fontSize: 14, fontWeight: 800, minHeight: 48, padding: "11px 18px" }}>
              Cancel
            </button>
            <button type="submit" className="kg-ich-btn" disabled={busy || !url.trim()}
              style={{ background: busy || !url.trim() ? "#CDE9D5" : MATCHA_DP, border: "none", borderRadius: R_PILL,
                color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "11px 22px",
                boxShadow: busy || !url.trim() ? "none" : SHADOW_SOFT,
                cursor: busy || !url.trim() ? "not-allowed" : "pointer" }}>
              {busy ? "Fetching…" : "Add +"}
            </button>
          </div>
        </form>

        {/* ── "or" — the divide between the two ways in ── */}
        <div aria-hidden="true" style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 20px 4px" }}>
          <span style={{ flex: 1, height: 2, background: LINE, borderRadius: 2 }} />
          <span style={{ fontSize: 12.5, fontWeight: 800, color: INK_SOFT, letterSpacing: ".06em" }}>or</span>
          <span style={{ flex: 1, height: 2, background: LINE, borderRadius: 2 }} />
        </div>

        {/* ② the photo route — stored, not converted (Ichikawa does that later) */}
        <section aria-label="Photo of a recipe" style={{ padding: "12px 20px 22px", display: "flex", flexDirection: "column", gap: 12 }}>
          <h3 style={{ fontFamily: F_DISPLAY, fontSize: 15.5, fontWeight: 800, margin: 0, color: INK }}>
            <I n="camera" />Photo of a recipe
          </h3>

          {/* pick/take — hidden input under the dashed pill (no `capture`: the OS sheet offers library AND camera) */}
          <label className="kg-ich-btn"
            style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%",
              minHeight: 48, background: "#fff", border: `2px dashed ${ACCENT}`, borderRadius: R_LG,
              color: file ? INK : ACCENT_DP, fontFamily: F_DISPLAY, fontSize: 14, fontWeight: 800,
              padding: "11px 16px", textAlign: "center", boxShadow: SHADOW_SOFT,
              cursor: photoBusy ? "not-allowed" : "pointer", opacity: photoBusy ? .6 : 1 }}>
            <Icon name={file ? "image" : "camera"} size={19} stroke={2} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {file ? file.name : "Take or choose a photo"}
            </span>
            <input ref={fileRef} type="file" accept="image/*" disabled={photoBusy}
              onChange={e => { setFile(e.target.files && e.target.files[0] ? e.target.files[0] : null); }}
              style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }} />
          </label>

          <input type="text" className="kg-ich-search-input" value={pNote} disabled={photoBusy}
            onChange={e => setPNote(e.target.value)} maxLength={200}
            placeholder="Note (optional) — e.g. cookbook p. 42"
            style={{ padding: "12px 16px" }} />

          {photoErr && (
            <div role="alert" style={{ background: "#FFECEF", color: AZUKI, fontSize: 13, fontWeight: 700,
              borderRadius: R_MD, padding: "10px 13px", lineHeight: 1.5 }}>
              <I n="alert" />{photoErr}
            </div>
          )}
          {photoOk && (
            <div role="status" style={{ background: "#EAF7EE", color: MATCHA_DP, fontSize: 13, fontWeight: 700,
              borderRadius: R_MD, padding: "10px 13px", lineHeight: 1.5 }}>
              {photoOk}
            </div>
          )}

          <p style={{ fontSize: 12.5, color: G_MUTED, margin: 0, lineHeight: 1.6 }}>
            Saving only stores the photo. It waits in the queue on the recipes page, where
            “Make a recipe” reads it — pick both pages first if the dish runs over a spread.
          </p>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="button" className="kg-ich-btn" onClick={submitPhoto} disabled={photoBusy || !file}
              style={{ background: photoBusy || !file ? "#CFE8D6" : ACCENT_DP, border: "none", borderRadius: R_PILL,
                color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "11px 22px",
                boxShadow: photoBusy || !file ? "none" : SHADOW_SOFT,
                cursor: photoBusy || !file ? "not-allowed" : "pointer" }}>
              {photoBusy ? "Saving…" : <><I n="camera" />Save photo</>}
            </button>
          </div>
        </section>
        </div>
      </div>
    </div>
  );
}

// ─── Jumbo Gent floorplan SVG builder ────────────────────────────────────────
// Same rendering as the standalone _output/ichikawa/route-map artifact — kept in
// sync by hand. Builds a schematic plan: needed zones lit + numbered, the dashed
// walking path ENTRANCE → stops → Checkouts. The (tuned) store + engine are the shared sources.
const _esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function _wrapLabel(label) {
  if (label.length <= 15) return [label];
  const mid = Math.floor(label.length / 2);
  let cut = label.indexOf(" ", mid);
  if (cut < 0) cut = label.lastIndexOf(" ", mid);
  if (cut < 0) return [label];
  return [label.slice(0, cut), label.slice(cut + 1)];
}
function _zoneRect(z, active, num, count) {
  const lines = _wrapLabel(z.label);
  const ty = z.cy - (lines.length - 1) * 8 - 6;
  let out = "<g>";
  if (active) out += `<rect x="${z.x - 3}" y="${z.y - 3}" width="${z.w + 6}" height="${z.h + 6}" rx="14" fill="${z.accent}" opacity="0.16"/>`;
  out += `<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="12" fill="${active ? z.accent : "#FBF3E8"}" fill-opacity="${active ? 0.22 : 1}" stroke="${active ? z.accent : LINE}" stroke-width="${active ? 3 : 1.5}"/>`;
  out += iconMarkup(zoneIcon(z), z.cx - 11, ty - 18, 22, active ? INK : INK_SOFT, 1.9);
  lines.forEach((ln, i) => {
    out += `<text x="${z.cx}" y="${ty + 18 + i * 14}" text-anchor="middle" font-weight="700" font-size="${z.w < 130 ? 11 : 12.5}" fill="${active ? INK : INK_SOFT}">${_esc(ln)}</text>`;
  });
  if (active) {
    out += `<circle cx="${z.x + 16}" cy="${z.y + 16}" r="13" fill="${ACCENT}"/>`;
    out += `<text x="${z.x + 16}" y="${z.y + 21}" text-anchor="middle" font-size="14" font-weight="800" fill="#fff">${num}</text>`;
    out += `<g transform="translate(${z.x + z.w - 14},${z.y + 16})"><rect x="-16" y="-11" width="32" height="22" rx="11" fill="#fff" stroke="${z.accent}" stroke-width="2"/><text x="0" y="5" text-anchor="middle" font-size="12" font-weight="800" fill="${z.accent}">${count}×</text></g>`;
  }
  return out + "</g>";
}
function _endpointBox(e, color) {
  return `<g><rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="12" fill="${color}" opacity="0.92"/><text x="${e.cx}" y="${e.cy + 6}" text-anchor="middle" font-size="16" font-weight="800" fill="#fff">${_esc(e.label)}</text></g>`;
}
function buildFloorplanSVG(route, store) {
  const need = new Set(route.stops.map(s => s.zone.id));
  const numOf = {}; route.stops.forEach((s, i) => { numOf[s.zone.id] = i + 1; });
  const [vw, vh] = [store.viewBox[2], store.viewBox[3]];
  let svg = `<svg viewBox="0 0 ${vw} ${vh}" width="100%" role="img" aria-label="Floorplan of Jumbo Gent with the walking route">`;
  svg += `<defs><marker id="ichArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#3F8F5A"/></marker></defs>`;
  // the real building is a slanted trapezoid (entrance wall runs diagonally) — draw its outline
  // when the store file carries one, else the old plain rounded box
  svg += store.outline
    ? `<polygon points="${store.outline.map(p => p.join(",")).join(" ")}" fill="#fff" stroke="${LINE}" stroke-width="2.5" stroke-linejoin="round"/>`
    : `<rect x="8" y="8" width="${vw - 16}" height="${vh - 16}" rx="22" fill="#fff" stroke="${LINE}" stroke-width="2"/>`;
  // non-shopping landmarks (picnic area, service desk…) — faint, orientation only
  for (const l of store.landmarks || []) {
    svg += `<g opacity="0.8"><rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx="10" fill="none" stroke="${LINE}" stroke-width="1.5" stroke-dasharray="4 4"/>`
      + `<text x="${l.x + l.w / 2}" y="${l.y + l.h / 2 + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="${INK_SOFT}">${_esc(l.label)}</text></g>`;
  }
  for (const z of store.zones) {
    if (z.id === "overig" && !need.has("overig")) continue;
    const s = route.stops.find(st => st.zone.id === z.id);
    svg += _zoneRect(z, need.has(z.id), numOf[z.id], s ? s.items.length : 0);
  }
  svg += _endpointBox(store.endpoints.ingang, LACQUER);
  svg += _endpointBox(store.endpoints.kassa, MATCHA_DP);
  if (route.stops.length) {
    const pts = route.path.map(p => [p.cx, p.cy]);
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) d += ` L ${pts[i][0]} ${pts[i][1]}`;
    svg += `<path d="${d}" fill="none" stroke="${ACCENT}" stroke-width="4" stroke-linecap="round" stroke-dasharray="2 10" opacity="0.9" marker-end="url(#ichArrow)"/>`;
    for (let i = 1; i < pts.length; i++) {
      const mx = (pts[i - 1][0] + pts[i][0]) / 2, my = (pts[i - 1][1] + pts[i][1]) / 2;
      const ang = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) * 180 / Math.PI;
      svg += `<g transform="translate(${mx},${my}) rotate(${ang})"><path d="M-5,-5 L5,0 L-5,5 z" fill="#3F8F5A"/></g>`;
    }
    pts.forEach(p => { svg += `<circle cx="${p[0]}" cy="${p[1]}" r="4.5" fill="#fff" stroke="#3F8F5A" stroke-width="2.5"/>`; });
  }
  return svg + "</svg>";
}

// ─── No page zoom — the whole app stays at 1× ────────────────────────────────
// iOS Safari ignores user-scalable=no in the viewport meta, so pinch is also stopped here:
// Safari's own gesture events, plus any two-finger touchmove. Scoped to the app root, so an
// embedded Ichikawa never touches its host page. ZoomPane runs its own pinch on top of this.
function useNoPageZoom(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stop = e => e.preventDefault();
    const twoFinger = e => { if (e.touches && e.touches.length > 1) e.preventDefault(); };
    el.addEventListener("gesturestart", stop);
    el.addEventListener("gesturechange", stop);
    el.addEventListener("touchmove", twoFinger, { passive: false });
    return () => {
      el.removeEventListener("gesturestart", stop);
      el.removeEventListener("gesturechange", stop);
      el.removeEventListener("touchmove", twoFinger);
    };
  }, [ref]);
}

// ─── ZoomPane — the floorplan is the one thing that zooms ───────────────────
// Two fingers pinch (around the pinch centre), one finger drags once zoomed in, double-tap
// flips 1× ↔ 2.5×. At 1× a single finger still scrolls the sheet, so the map never traps you.
const ZOOM_MAX = 4;
function ZoomPane({ svg }) {
  const boxRef = useRef(null);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 }); // scale + translate (px)
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    // keep the scaled map covering the box: no dragging it off into empty space
    const clamp = v => {
      const k = Math.min(ZOOM_MAX, Math.max(1, v.k));
      const w = box.clientWidth, h = box.clientHeight;
      return { k, x: Math.min(0, Math.max(w - w * k, v.x)), y: Math.min(0, Math.max(h - h * k, v.y)) };
    };
    let g = null;       // the gesture in progress
    let lastTap = 0;
    const pt = t => { const r = box.getBoundingClientRect(); return { x: t.clientX - r.left, y: t.clientY - r.top }; };
    const onStart = e => {
      const v = viewRef.current;
      if (e.touches.length === 2) {
        const a = pt(e.touches[0]), b = pt(e.touches[1]);
        const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        g = { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, c, v };
      } else if (e.touches.length === 1) {
        const now = Date.now();
        const p = pt(e.touches[0]);
        if (now - lastTap < 300) { // double-tap: zoom in on the spot, or back out to 1×
          e.preventDefault();
          lastTap = 0; g = null;
          setView(v.k > 1 ? { k: 1, x: 0, y: 0 } : clamp({ k: 2.5, x: p.x - p.x * 2.5, y: p.y - p.y * 2.5 }));
          return;
        }
        lastTap = now;
        g = v.k > 1 ? { pinch: false, p0: p, v } : null; // at 1× let the sheet scroll
      }
    };
    const onMove = e => {
      if (!g) return;
      if (g.pinch && e.touches.length === 2) {
        e.preventDefault();
        const a = pt(e.touches[0]), b = pt(e.touches[1]);
        const k = Math.min(ZOOM_MAX, Math.max(1, g.v.k * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
        const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        // the map point under the starting pinch centre follows the fingers' centre
        const mx = (g.c.x - g.v.x) / g.v.k, my = (g.c.y - g.v.y) / g.v.k;
        setView(clamp({ k, x: c.x - mx * k, y: c.y - my * k }));
      } else if (!g.pinch && e.touches.length === 1) {
        e.preventDefault();
        const p = pt(e.touches[0]);
        setView(clamp({ k: g.v.k, x: g.v.x + p.x - g.p0.x, y: g.v.y + p.y - g.p0.y }));
      }
    };
    const onEnd = e => {
      // lifting one finger of a pinch hands over to a drag from where it stands
      if (e.touches.length === 1 && viewRef.current.k > 1) g = { pinch: false, p0: pt(e.touches[0]), v: viewRef.current };
      else if (e.touches.length === 0) g = null;
    };
    box.addEventListener("touchstart", onStart, { passive: false });
    box.addEventListener("touchmove", onMove, { passive: false });
    box.addEventListener("touchend", onEnd);
    box.addEventListener("touchcancel", onEnd);
    return () => {
      box.removeEventListener("touchstart", onStart);
      box.removeEventListener("touchmove", onMove);
      box.removeEventListener("touchend", onEnd);
      box.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  const zoomed = view.k > 1;
  return (
    <div style={{ position: "relative", background: "#fff", border: `1px solid ${LINE}`, borderRadius: R_MD, padding: 10 }}>
      <div ref={boxRef} style={{ overflow: "hidden", touchAction: zoomed ? "none" : "pan-y" }}>
        <div style={{ transformOrigin: "0 0", transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, willChange: "transform" }}
          dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      {zoomed ? (
        <button type="button" className="kg-ich-chip" onClick={() => setView({ k: 1, x: 0, y: 0 })} aria-label="Reset floorplan zoom"
          style={{ position: "absolute", right: 14, bottom: 14, background: CARD, color: INK, border: `1px solid ${LINE}`,
            borderRadius: R_PILL, fontSize: 13, fontWeight: 800, padding: "6px 12px", boxShadow: "0 4px 12px rgba(150,110,80,.25)" }}>
          1×
        </button>
      ) : null}
    </div>
  );
}

// ─── Store floorplan sheet — the shopping list along the real Jumbo Gent path ─
// Ticks are the SAME persisted set as the SHOP checklist (checked/onToggle from
// the parent), so a tick on the map survives closing the sheet AND a reload.
function RouteSheet({ store, items, pins, order, checked, onToggle, onSetup, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const route = useMemo(() => buildRoute(items, store, pins, order), [items, store, pins, order]);
  const svg = useMemo(() => buildFloorplanSVG(route, store), [route, store]);
  const overig = route.stops.find(s => s.zone.id === "overig");

  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 85, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Floorplan of Jumbo Gent" className="kg-ich-sheet"
        style={{ width: "100%", maxWidth: 640, maxHeight: "94%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        <div style={{ position: "relative", padding: "10px 20px 14px", background: `linear-gradient(150deg, ${ACCENT}, ${ACCENT_DEEP})`, color: "#fff" }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(255,255,255,.45)", margin: "0 auto 10px" }} />
          <CloseButton onClick={onClose} />
          {/* keep clear of the round close button parked at top-right: at phone width the store
              name ran underneath it and the last letters were unreadable */}
          <div style={{ fontFamily: F_DISPLAY, fontSize: 18, fontWeight: 800, paddingRight: 44 }}><I n="map" />Walking route · Jumbo Foodmarkt Gent</div>
          <div style={{ fontSize: 13, opacity: .95, marginTop: 2 }}>
            {route.total} items · {route.stops.length} {route.stops.length === 1 ? "stop" : "stops"}
            {overig ? ` · ${overig.items.length} unknown` : ""}
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14,
          padding: "16px 16px 20px" }}>
          <ZoomPane svg={svg} />
          <button className="kg-ich-btn" onClick={onSetup}
            style={{ alignSelf: "center", display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, padding: "6px 16px",
              borderRadius: R_PILL, fontSize: 13, fontWeight: 800, background: "#fff", color: MATCHA_DP, border: `2px solid ${LINE}` }}>
            <Icon name="edit" size={15} stroke={2.4} />Fine-tune the store · aisles · walk order
          </button>
          <div>
            {route.stops.map((s, i) => (
              <div key={s.zone.id} style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: "10px 13px", marginBottom: 10, background: "#FFFCF8" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 9, fontWeight: 800, fontFamily: F_DISPLAY, fontSize: 15 }}>
                  <span style={{ flex: "0 0 24px", width: 24, height: 24, borderRadius: "50%", background: ACCENT, color: "#fff",
                    fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 6px rgba(116,190,137,.5)" }}>{i + 1}</span>
                  <I n={zoneIcon(s.zone)} />{s.zone.label}
                  <span style={{ marginLeft: "auto", fontSize: 12, color: INK_SOFT, fontWeight: 700 }}>{s.items.length}×</span>
                </div>
                <ul style={{ margin: "4px 0 0", padding: 0, listStyle: "none" }}>
                  {s.items.map((it, j) => {
                    const key = keyOf(it); const on = checked.has(key);
                    return (
                      <li key={`${key}_${j}`}>
                        <label className={`kg-ich-gitem${on ? " kg-ich-gitem--on" : ""}`} style={{ minHeight: 46 }}>
                          <input type="checkbox" checked={on} onChange={() => onToggle(key)} />
                          <span className="kg-ich-gnm">{it.name}</span>
                          {it.qty ? <span style={{ fontSize: 13, fontWeight: 800, color: ACCENT_DP, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{fmtAmount(it.qty, it.unit)}</span> : null}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── 店 STORE SETUP — fine-tune the floorplan, the aisles and the walk order ─────
// Everything lands in the plan doc `layout` (src/lib/storeLayout.js), synced like
// the pins, on top of the shipped Jumbo file — "Reset" drops back to it.
//   map:   tap a box to pick it, drag to move, pull the round corner to resize;
//          the nudge pad under the map does the same in 5-unit steps (fingers are
//          wide, aisles are small). 2× zooms the map; empty floor scrolls it.
//   list:  the aisles in the order you walk them — grip drags, name renames on
//          leaving the field, the icon opens a picker, Hide sends an aisle's items
//          to Other (Show brings it back), your own aisles can be deleted.
const SETUP_ICONS = ["carrot", "cheese", "meat", "chicken", "fish", "bread", "milk", "leaf", "coffee", "pasta", "curry",
  "shaker", "candy", "wine", "bottle", "snow", "jar", "plate", "salad", "burger", "pot", "basket", "sparkle", "question"];
const NUDGE = 5;
const isEndpoint = id => id === "ingang" || id === "kassa";

// immutable patch of one box / aisle in a layout draft
function patchLayout(L, id, patch) {
  if (isEndpoint(id)) return { ...L, endpoints: { ...(L.endpoints || {}), [id]: { ...(L.endpoints?.[id] || {}), ...patch } } };
  if ((L.custom || []).some(c => c.id === id)) return { ...L, custom: L.custom.map(c => (c.id === id ? { ...c, ...patch } : c)) };
  const cur = { ...((L.zones || {})[id] || {}), ...patch };
  for (const k of Object.keys(cur)) if (cur[k] === undefined) delete cur[k];
  const zones = { ...(L.zones || {}) };
  if (Object.keys(cur).length) zones[id] = cur; else delete zones[id];
  return { ...L, zones };
}

function StoreSetupSheet({ base, layout, onSave, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [draft, setDraftState] = useState(() => layout || {});
  const draftRef = useRef(draft);
  const setDraft = L => { draftRef.current = L; setDraftState(L); };
  const commit = L => { setDraft(L); onSave(L); };
  const eff = useMemo(() => applyLayout(base, draft), [base, draft]);
  const [sel, setSel] = useState(null);      // selected zone id / "ingang" / "kassa"
  const [zoom, setZoom] = useState(1);
  const [iconFor, setIconFor] = useState(null);
  const [armReset, setArmReset] = useState(false);
  const svgRef = useRef(null);
  const [vw, vh] = [base.viewBox[2], base.viewBox[3]];

  const boxOf = id => (isEndpoint(id) ? eff.endpoints[id] : eff.zones.find(z => z.id === id)) || null;
  const labelOf = id => (id === "ingang" ? "Entrance" : id === "kassa" ? "Checkouts" : boxOf(id)?.label || "");
  const setBox = (L, id, b) => patchLayout(L, id, {
    x: Math.round(b.x), y: Math.round(b.y), w: Math.round(Math.max(MIN_W, b.w)), h: Math.round(Math.max(MIN_H, b.h)) });

  // ── map: move / resize by pointer, in viewBox units ──
  const toSvg = (cx, cy) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = svg.createSVGPoint(); p.x = cx; p.y = cy;
    const q = p.matrixTransform(m.inverse());
    return { x: q.x, y: q.y };
  };
  const startBox = (e, id, mode) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    setSel(id); setIconFor(null);
    const b0 = boxOf(id);
    if (!b0) return;
    const pid = e.pointerId;
    const p0 = toSvg(e.clientX, e.clientY);
    let movedAny = false;
    const move = ev => {
      if (ev.pointerId !== pid) return;
      ev.preventDefault();
      const p = toSvg(ev.clientX, ev.clientY);
      const dx = p.x - p0.x, dy = p.y - p0.y;
      if (!movedAny && Math.hypot(dx, dy) < 3) return; // a tap only selects
      movedAny = true;
      const b = mode === "size"
        ? { x: b0.x, y: b0.y, w: Math.min(vw - b0.x, b0.w + dx), h: Math.min(vh - b0.y, b0.h + dy) }
        : { x: Math.min(vw - b0.w, Math.max(0, b0.x + dx)), y: Math.min(vh - b0.h, Math.max(0, b0.y + dy)), w: b0.w, h: b0.h };
      setDraft(setBox(draftRef.current, id, b));
    };
    const end = ev => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (movedAny) onSave(draftRef.current);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const nudge = (dx, dy, dw, dh) => {
    const b = boxOf(sel);
    if (!b) return;
    commit(setBox(draftRef.current, sel, {
      x: Math.min(vw - b.w, Math.max(0, b.x + dx)), y: Math.min(vh - b.h, Math.max(0, b.y + dy)),
      w: Math.min(vw - b.x, b.w + dw), h: Math.min(vh - b.y, b.h + dh) }));
  };

  // ── list: walk order, rename, icon, hide / delete, add ──
  const walk = eff.walkOrder.filter(id => id !== "overig");
  const customIds = new Set((draft.custom || []).map(c => c.id));
  const hidden = base.zones.filter(z => draft.zones?.[z.id]?.hidden);
  const [wdrag, setWdrag] = useState(null); // { id, over, before, y }
  const wdragRef = useRef(null);
  const startWalkDrag = (e, id) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const pid = e.pointerId;
    const first = { id, over: null, before: true };
    wdragRef.current = first; setWdrag(first);
    const move = ev => {
      if (ev.pointerId !== pid) return;
      ev.preventDefault();
      const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.("[data-walk-id]");
      let over = null, before = true;
      if (row) {
        over = row.getAttribute("data-walk-id");
        const r = row.getBoundingClientRect();
        before = ev.clientY < r.top + r.height / 2;
      }
      const d = { ...wdragRef.current, over, before };
      wdragRef.current = d; setWdrag(d);
    };
    const end = ev => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      const d = wdragRef.current;
      wdragRef.current = null; setWdrag(null);
      if (ev.type !== "pointerup" || !d || !d.over || d.over === d.id) return;
      const rest = walk.filter(w => w !== d.id);
      rest.splice(rest.indexOf(d.over) + (d.before ? 0 : 1), 0, d.id);
      if (rest.join() !== walk.join()) commit({ ...draftRef.current, walk: rest });
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const rename = (id, v) => {
    const label = v.trim().slice(0, 40);
    const shipped = base.zones.find(z => z.id === id);
    if (!label || label === boxOf(id)?.label) return;
    commit(patchLayout(draftRef.current, id, { label: shipped && label === shipped.label ? undefined : label }));
  };
  const setIcon = (id, icon) => { commit(patchLayout(draftRef.current, id, { icon })); setIconFor(null); };
  const hide = id => { commit(patchLayout(draftRef.current, id, { hidden: true })); if (sel === id) setSel(null); };
  const show = id => commit(patchLayout(draftRef.current, id, { hidden: undefined }));
  const del = id => {
    const L = draftRef.current;
    commit({ ...L, custom: (L.custom || []).filter(c => c.id !== id), walk: (L.walk || []).filter(w => w !== id) });
    if (sel === id) setSel(null);
  };
  const addAisle = () => {
    const L = draftRef.current;
    const id = newCustomId(new Set([...base.zones.map(z => z.id), ...customIds]));
    const c = { id, label: "New aisle", icon: "basket", x: Math.round(vw / 2 - 75), y: Math.round(vh / 2 - 45), w: 150, h: 90 };
    commit({ ...L, custom: [...(L.custom || []), c] });
    setSel(id);
  };
  const reset = () => {
    if (!armReset) { setArmReset(true); setTimeout(() => setArmReset(false), 3000); return; }
    setArmReset(false); setSel(null); commit({});
  };

  // empty floor: a tap clears the pick, a drag scrolls the zoomed map
  const mapBoxRef = useRef(null);
  const panFloor = e => {
    if (e.target.closest("g")) return;
    setSel(null); setIconFor(null);
    const box = mapBoxRef.current;
    if (!box) return;
    const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY, sl = box.scrollLeft, st = box.scrollTop;
    const move = ev => { if (ev.pointerId !== pid) return; box.scrollLeft = sl - (ev.clientX - x0); box.scrollTop = st - (ev.clientY - y0); };
    const end = ev => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
  };
  const selBox = sel ? boxOf(sel) : null;
  const handleR = 26 / zoom; // finger-sized corner handle, in viewBox units
  const padBtn = { width: 40, height: 40, minHeight: 40, padding: 0, borderRadius: 12, background: "#fff", color: ACCENT_DP,
    border: `2px solid ${LINE}`, fontWeight: 800, fontSize: 15, display: "inline-flex", alignItems: "center", justifyContent: "center" };
  const sectionHd = { fontSize: 10.5, fontWeight: 800, letterSpacing: "0.16em", color: INK_SOFT, margin: "4px 2px 8px" };

  const zoneShape = (z, endpoint) => {
    const on = sel === z.id;
    const fill = endpoint ? (z.id === "ingang" ? LACQUER : MATCHA_DP) : on ? "#E8F6EC" : "#FBF3E8";
    const label = endpoint ? (z.id === "ingang" ? "ENTRANCE" : "CHECKOUTS") : z.label;
    const fs = Math.max(14, Math.min(22, z.w / 6));
    const maxCh = Math.max(3, Math.floor(z.w / (fs * 0.58)));
    return (
      <g key={z.id} style={{ cursor: "move" }} onPointerDown={e => startBox(e, z.id, "move")}>
        <rect x={z.x} y={z.y} width={z.w} height={z.h} rx="12" fill={fill} fillOpacity={endpoint ? 0.92 : 1}
          stroke={on ? ACCENT_DP : LINE} strokeWidth={on ? 5 : 2} />
        <text x={z.x + z.w / 2} y={z.y + z.h / 2 + fs / 3} textAnchor="middle" fontSize={fs} fontWeight="800"
          fill={endpoint ? "#fff" : on ? ACCENT_DP : INK_SOFT} style={{ pointerEvents: "none", userSelect: "none" }}>
          {label.length > maxCh ? label.slice(0, maxCh - 1) + "…" : label}
        </text>
      </g>
    );
  };

  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 86, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Store setup" className="kg-ich-sheet"
        style={{ width: "100%", maxWidth: 640, maxHeight: "94%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        <div style={{ position: "relative", padding: "10px 20px 14px", background: `linear-gradient(150deg, ${ACCENT}, ${ACCENT_DEEP})`, color: "#fff" }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(255,255,255,.45)", margin: "0 auto 10px" }} />
          <CloseButton onClick={onClose} />
          <div style={{ fontFamily: F_DISPLAY, fontSize: 18, fontWeight: 800, paddingRight: 44 }}><I n="edit" />Set up the store</div>
          <div style={{ fontSize: 13, opacity: .95, marginTop: 2 }}>Move and size the aisles, rename them, set the order you walk</div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "14px 14px 22px" }}>
          {/* ── the map ── */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <div style={{ ...sectionHd, margin: 0 }}>FLOORPLAN</div>
            <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6 }}>
              {[1, 2].map(zz => (
                <button key={zz} className="kg-ich-btn" onClick={() => setZoom(zz)} aria-pressed={zoom === zz}
                  style={{ minHeight: 32, padding: "4px 12px", borderRadius: R_PILL, fontSize: 12, fontWeight: 800,
                    background: zoom === zz ? MATCHA_DP : "#fff", color: zoom === zz ? "#fff" : INK_SOFT, border: `2px solid ${zoom === zz ? MATCHA_DP : LINE}` }}>
                  {zz}×
                </button>
              ))}
            </span>
          </div>
          <div ref={mapBoxRef} style={{ overflow: "auto", maxHeight: "52vh", borderRadius: 14, border: `1px solid ${LINE}`, background: "#FFFCF8" }}>
            <svg ref={svgRef} viewBox={`0 0 ${vw} ${vh}`} style={{ display: "block", width: `${zoom * 100}%`, height: "auto", touchAction: "none" }}
              onPointerDown={panFloor}>
              {base.outline
                ? <polygon points={base.outline.map(p => p.join(",")).join(" ")} fill="#fff" stroke={LINE} strokeWidth="2.5" strokeLinejoin="round" />
                : <rect x="8" y="8" width={vw - 16} height={vh - 16} rx="22" fill="#fff" stroke={LINE} strokeWidth="2" />}
              {eff.zones.map(z => zoneShape(z, false))}
              {zoneShape({ ...eff.endpoints.ingang, id: "ingang" }, true)}
              {zoneShape({ ...eff.endpoints.kassa, id: "kassa" }, true)}
              {selBox && (
                <g style={{ cursor: "nwse-resize" }} onPointerDown={e => startBox(e, sel, "size")}>
                  <circle cx={selBox.x + selBox.w} cy={selBox.y + selBox.h} r={handleR * 1.6} fill="transparent" />
                  <circle cx={selBox.x + selBox.w} cy={selBox.y + selBox.h} r={handleR / 1.6} fill="#fff" stroke={ACCENT_DP} strokeWidth={5 / zoom} />
                </g>
              )}
            </svg>
          </div>
          {/* ── nudge pad for the picked box ── */}
          {selBox ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "10px 2px 4px" }}>
              <div style={{ fontWeight: 800, fontFamily: F_DISPLAY, fontSize: 15, flex: "1 1 100%" }}>
                {!isEndpoint(sel) && <I n={zoneIcon(selBox)} />}{labelOf(sel)}
              </div>
              <span style={{ display: "inline-flex", gap: 4 }} aria-label="Move">
                <button className="kg-ich-btn" style={padBtn} aria-label="Move left" onClick={() => nudge(-NUDGE, 0, 0, 0)}>←</button>
                <button className="kg-ich-btn" style={padBtn} aria-label="Move up" onClick={() => nudge(0, -NUDGE, 0, 0)}>↑</button>
                <button className="kg-ich-btn" style={padBtn} aria-label="Move down" onClick={() => nudge(0, NUDGE, 0, 0)}>↓</button>
                <button className="kg-ich-btn" style={padBtn} aria-label="Move right" onClick={() => nudge(NUDGE, 0, 0, 0)}>→</button>
              </span>
              <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }} aria-label="Size">
                <span style={{ fontSize: 11, fontWeight: 800, color: INK_SOFT }}>W</span>
                <button className="kg-ich-btn" style={padBtn} aria-label="Narrower" onClick={() => nudge(0, 0, -NUDGE, 0)}>−</button>
                <button className="kg-ich-btn" style={padBtn} aria-label="Wider" onClick={() => nudge(0, 0, NUDGE, 0)}>+</button>
                <span style={{ fontSize: 11, fontWeight: 800, color: INK_SOFT, marginLeft: 4 }}>H</span>
                <button className="kg-ich-btn" style={padBtn} aria-label="Shorter" onClick={() => nudge(0, 0, 0, -NUDGE)}>−</button>
                <button className="kg-ich-btn" style={padBtn} aria-label="Taller" onClick={() => nudge(0, 0, 0, NUDGE)}>+</button>
              </span>
            </div>
          ) : (
            <div style={{ fontSize: 12.5, color: INK_SOFT, margin: "8px 2px 4px" }}>Tap a box to move or resize it.</div>
          )}

          {/* ── aisles in walk order ── */}
          <div style={{ ...sectionHd, marginTop: 16 }}>AISLES · THE ORDER YOU WALK</div>
          {walk.map((id, i) => {
            const z = boxOf(id);
            if (!z) return null;
            const spot = wdrag && wdrag.over === id && wdrag.id !== id;
            const dragging = wdrag && wdrag.id === id;
            return (
              <div key={id} data-walk-id={id}>
                <div onClick={() => setSel(id)}
                  style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 52, padding: "4px 6px", borderRadius: 12,
                    background: sel === id ? "#E8F6EC" : "transparent", opacity: dragging ? 0.35 : 1,
                    boxShadow: spot ? `inset 0 ${wdrag.before ? 3 : -3}px 0 ${MATCHA_DP}` : undefined }}>
                  <span role="button" tabIndex={-1} aria-label={`Drag ${z.label} to change the walk order`} className="kg-ich-grip"
                    onPointerDown={e => startWalkDrag(e, id)} onClick={e => e.stopPropagation()}>
                    <Icon name="grip" size={16} stroke={2.4} />
                  </span>
                  <span style={{ flex: "0 0 24px", width: 24, height: 24, borderRadius: "50%", background: ACCENT, color: "#fff",
                    fontSize: 12.5, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                  <button className="kg-ich-btn" aria-label={`Change the icon of ${z.label}`} onClick={e => { e.stopPropagation(); setIconFor(iconFor === id ? null : id); }}
                    style={{ ...padBtn, width: 38, height: 38, minHeight: 38, borderColor: iconFor === id ? MATCHA_DP : LINE }}>
                    <Icon name={zoneIcon(z)} size={18} stroke={2} />
                  </button>
                  <input key={`${id}:${z.label}`} defaultValue={z.label} aria-label={`Name of aisle ${i + 1}`} maxLength={40}
                    onClick={e => e.stopPropagation()} onBlur={e => rename(id, e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700, color: INK, fontFamily: F_ROUND,
                      border: `1.5px solid ${LINE}`, borderRadius: 10, padding: "7px 10px", background: "#fff" }} />
                  {customIds.has(id)
                    ? <button className="kg-ich-btn" aria-label={`Delete ${z.label}`} onClick={e => { e.stopPropagation(); del(id); }}
                        style={{ ...padBtn, color: AZUKI }}><Icon name="trash" size={16} stroke={2.2} /></button>
                    : <button className="kg-ich-btn" aria-label={`Hide ${z.label}`} onClick={e => { e.stopPropagation(); hide(id); }}
                        style={{ ...padBtn, width: "auto", padding: "0 10px", fontSize: 12, color: INK_SOFT }}>Hide</button>}
                </div>
                {iconFor === id && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "6px 6px 10px 70px" }}>
                    {SETUP_ICONS.map(n => (
                      <button key={n} className="kg-ich-btn" aria-label={n} onClick={() => setIcon(id, n)}
                        style={{ ...padBtn, width: 38, height: 38, minHeight: 38, background: zoneIcon(z) === n ? "#E8F6EC" : "#fff",
                          borderColor: zoneIcon(z) === n ? MATCHA_DP : LINE }}>
                        <Icon name={n} size={18} stroke={2} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <div style={{ fontSize: 12, color: INK_SOFT, margin: "6px 2px 0" }}>Other (things the app can't place) always comes last.</div>
          <button className="kg-ich-btn" onClick={addAisle}
            style={{ marginTop: 12, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "8px 16px",
              borderRadius: R_PILL, fontSize: 14, fontWeight: 800, background: "#fff", color: MATCHA_DP, border: `2px solid ${MATCHA_DP}` }}>
            <Icon name="plus" size={16} stroke={2.4} />Add an aisle
          </button>

          {hidden.length > 0 && (
            <>
              <div style={{ ...sectionHd, marginTop: 18 }}>HIDDEN · THEIR ITEMS GO TO OTHER</div>
              {hidden.map(z => (
                <div key={z.id} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 46, padding: "2px 6px", color: INK_SOFT }}>
                  <Icon name={zoneIcon(z)} size={18} stroke={2} />
                  <span style={{ flex: 1, fontWeight: 700 }}>{z.label}</span>
                  <button className="kg-ich-btn" onClick={() => show(z.id)}
                    style={{ ...padBtn, width: "auto", padding: "0 12px", fontSize: 12, color: MATCHA_DP }}>Show</button>
                </div>
              ))}
            </>
          )}

          <div style={{ borderTop: `1px solid ${LINE}`, marginTop: 20, paddingTop: 14, display: "flex", justifyContent: "center" }}>
            <button className="kg-ich-btn" onClick={reset}
              style={{ minHeight: 40, padding: "6px 16px", borderRadius: R_PILL, fontSize: 13, fontWeight: 800,
                background: armReset ? AZUKI : "#fff", color: armReset ? "#fff" : AZUKI, border: `2px solid ${AZUKI}` }}>
              {armReset ? "Tap again to reset everything" : "Reset to the Jumbo layout"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── 貯 PANTRY SHEET — the home stock, editable ──────────────────────────────
// Grouped by the SAME walk order the aisle checklist uses (buildRoute over the
// stock itself), because "where in the shop does this live" is also the best
// answer to "where in my kitchen does this live": fresh together, dry together,
// frozen last.
//
// Quantities move by ±steppers rather than a keyboard — this gets used
// one-thumbed with a cupboard door open. The 🫙 pill flips a line between a
// measured amount and "have some" (null): the spice-rack state, which covers a
// recipe line whatever it asks for and never depletes when you cook.
// Add-to-list — a hand-typed line for what the recipes don't cover (toothpaste,
// coffee, washing-up liquid). Collapsed to one pill button so the SHOP checklist
// stays the point; opening it reveals the same name/amount/unit trio the pantry
// uses. Amount left blank = "just grab some" (qty null).
function ShopAddForm({ onAdd, onAddMany, open, onOpenChange }) {
  const [bulk, setBulk] = useState(false); // "paste a list" mode
  const [nm, setNm] = useState("");
  const [q, setQ] = useState("");
  const [u, setU] = useState("");
  const [txt, setTxt] = useState("");
  const itemRef = useRef(null);
  const parsed = useMemo(() => (bulk ? parseBulkList(txt) : []), [bulk, txt]);
  // When the form is OPENED (closed → open), put the caret in the item field — never on a plain mount,
  // or switching to the Shop tab would pop the keyboard (13DEC26).
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) focusAboveKeyboard(itemRef.current);
    wasOpen.current = open;
  }, [open]);
  function reset() { setNm(""); setQ(""); setU(""); setTxt(""); onOpenChange(false); setBulk(false); }
  function submit(e) {
    e.preventDefault();
    if (bulk) {
      if (!parsed.length) return;
      onAddMany(parsed);
      reset();
      return;
    }
    const name = nm.trim();
    if (!name) return;
    const n = Number(q);
    onAdd({ name, unit: u.trim(), qty: q.trim() === "" || !Number.isFinite(n) ? null : n });
    reset();
  }
  const inputStyle = { minHeight: 44, borderRadius: R_SM, border: `2px solid ${LINE}`, background: "#fff",
    color: INK, fontFamily: F_ROUND, fontSize: 16, fontWeight: 700, padding: "8px 12px", minWidth: 0 }; // 16px: iOS zooms into smaller fields
  const tab = on => ({ flex: 1, minHeight: 38, borderRadius: R_PILL, fontSize: 13, fontWeight: 800, padding: "6px 12px",
    border: `2px solid ${on ? MATCHA_DP : LINE}`, background: on ? MATCHA_DP : "#fff", color: on ? "#fff" : INK_SOFT });
  const canAdd = bulk ? parsed.length > 0 : !!nm.trim();

  if (!open) {
    return (
      <button className="kg-ich-btn" onClick={() => onOpenChange(true)} aria-expanded={false}
        style={{ width: "100%", background: "#fff", border: `2px dashed ${LINE}`, borderRadius: R_PILL,
          color: MATCHA_DP, fontSize: 13.5, fontWeight: 800, minHeight: 44, padding: "10px 18px" }}>
        <I n="plus" />Add by hand
      </button>
    );
  }
  return (
    <form onSubmit={submit} style={{ background: CARD, borderRadius: R_LG, padding: 12, boxShadow: SHADOW_SOFT }}>
      <SecTag onCard k="plus" label="Add by hand" />
      <div role="tablist" style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        <button type="button" role="tab" aria-selected={!bulk} className="kg-ich-btn" onClick={() => setBulk(false)} style={tab(!bulk)}>One item</button>
        <button type="button" role="tab" aria-selected={bulk} className="kg-ich-btn" onClick={() => setBulk(true)} style={tab(bulk)}><I n="list" />Paste a list</button>
      </div>
      {bulk ? (
        <>
          <textarea value={txt} onChange={e => setTxt(e.target.value)} rows={6} autoFocus
            placeholder={["One per line — or split with commas", "500 g kip", "2 ui", "koffie, tandpasta"].join("\n")}
            aria-label="Items, one per line" style={{ ...inputStyle, width: "100%", boxSizing: "border-box", resize: "vertical", lineHeight: 1.5 }} />
          <div style={{ fontSize: 12, color: INK_SOFT, margin: "6px 2px 0", lineHeight: 1.5 }}>
            {parsed.length
              ? <>{parsed.length} {parsed.length === 1 ? "item" : "items"}: {parsed.slice(0, 6).map(l => l.name).join(", ")}{parsed.length > 6 ? "…" : ""}</>
              : "An amount at the start is read (500 g, 2, ½ l); no amount = grab some. Each lands in its own aisle."}
          </div>
        </>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input ref={itemRef} value={nm} onChange={e => setNm(e.target.value)} placeholder="Item — coffee, toothpaste…"
            aria-label="Item" style={{ ...inputStyle, flex: "1 1 100%" }} />
          <input value={q} onChange={e => setQ(e.target.value)} inputMode="decimal" placeholder="Amount — blank = grab some"
            aria-label="Amount" style={{ ...inputStyle, flex: "2 1 140px" }} />
          <input value={u} onChange={e => setU(e.target.value)} placeholder="Unit"
            aria-label="Unit" style={{ ...inputStyle, flex: "1 1 80px" }} />
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button type="submit" disabled={!canAdd} className="kg-ich-btn"
          style={{ flex: 1, background: canAdd ? MATCHA_DP : "#DFD3C8", border: "none", borderRadius: R_PILL,
            color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 20px" }}>
          <I n="plus" />{bulk && parsed.length > 1 ? `Add ${parsed.length} to the list` : "Add to the list"}
        </button>
        <button type="button" className="kg-ich-btn" onClick={reset}
          style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: INK_SOFT,
            fontSize: 13.5, fontWeight: 800, minHeight: 48, padding: "12px 18px" }}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// Focus a field and keep it in sight once the phone keyboard is up. iOS only
// resizes the visual viewport after the keyboard has animated in, so the field is
// re-centred on that resize (and once more on a timer for browsers that don't fire it).
function focusAboveKeyboard(el) {
  if (!el) return;
  el.focus({ preventScroll: true });
  const vv = window.visualViewport;
  const center = () => el.isConnected && el.scrollIntoView({ block: "center", behavior: "smooth" });
  center();
  if (vv) {
    const onResize = () => { vv.removeEventListener("resize", onResize); setTimeout(center, 30); };
    vv.addEventListener("resize", onResize);
    setTimeout(() => vv.removeEventListener("resize", onResize), 1200);
  }
  setTimeout(center, 450);
}

// Add straight into one aisle — the row the + on an aisle card opens. One field,
// read by the same parser as bulk add ("500 g kip", or "kip, rijst" for two).
// Whatever goes in here is pinned to this aisle, so it lands here next week too.
function AisleAddRow({ zone, onAdd, onCancel }) {
  const [txt, setTxt] = useState("");
  const inRef = useRef(null);
  useEffect(() => { focusAboveKeyboard(inRef.current); }, []);
  const lines = useMemo(() => parseBulkList(txt), [txt]);
  function submit(e) {
    e.preventDefault();
    if (lines.length) onAdd(lines);
  }
  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 6, margin: "8px 0 4px" }}>
      <input ref={inRef} value={txt} onChange={e => setTxt(e.target.value)}
        onKeyDown={e => { if (e.key === "Escape") onCancel(); }}
        placeholder={`Add to ${zone.label} — e.g. 500 g kip`} aria-label={`Item for ${zone.label}`}
        style={{ flex: 1, minWidth: 0, minHeight: 42, borderRadius: R_SM, border: `2px solid ${LINE}`, background: "#fff",
          color: INK, fontFamily: F_ROUND, fontSize: 16, fontWeight: 700, padding: "6px 12px" }} />
      <button type="submit" disabled={!lines.length} className="kg-ich-btn" aria-label={`Add to ${zone.label}`}
        style={{ flexShrink: 0, minHeight: 42, borderRadius: R_PILL, border: "none", padding: "6px 16px",
          background: lines.length ? MATCHA_DP : "#DFD3C8", color: "#fff", fontSize: 14, fontWeight: 800 }}>
        <I n="plus" />Add
      </button>
    </form>
  );
}

// Put-away sheet — the last word on what actually went in the bag. Each ticked
// line defaults to the week-list need; overwrite the weight to what you bought,
// or leave it blank for "have some". Confirm folds everything into the pantry.
function PutAwaySheet({ items, onConfirm, onClose }) {
  const [vals, setVals] = useState({});
  useEffect(() => {
    const seed = {};
    for (const it of items || []) seed[keyOf(it)] = it.qty == null ? "" : String(Math.round(it.qty * 100) / 100);
    setVals(seed);
  }, [items]);

  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function submit() {
    const lines = (items || []).map(it => {
      const raw = String(vals[keyOf(it)] ?? "").trim();
      const n = Number(raw);
      const qty = raw === "" || !Number.isFinite(n) || n <= 0 ? null : Math.round(n * 100) / 100;
      return { key: keyOf(it), name: it.name, unit: it.unit, qty, manual: it.manual };
    });
    onConfirm(lines);
  }

  const inputStyle = { minHeight: 44, borderRadius: R_SM, border: `2px solid ${LINE}`, background: "#fff",
    color: INK, fontFamily: F_ROUND, fontSize: 16, fontWeight: 700, padding: "8px 12px", minWidth: 0 }; // 16px: iOS zooms into smaller fields
  const total = (items || []).length;

  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 87, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Put away groceries" className="kg-ich-sheet"
        style={{ width: "100%", maxWidth: 640, maxHeight: "94%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        <div style={{ position: "relative", padding: "10px 20px 14px", background: `linear-gradient(150deg, ${MATCHA}, ${MATCHA_DP})`, color: "#fff" }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(255,255,255,.45)", margin: "0 auto 10px" }} />
          <CloseButton onClick={onClose} />
          <div style={{ fontFamily: F_DISPLAY, fontSize: 18, fontWeight: 800, paddingRight: 44 }}><I n="jar" />Put it away</div>
          <div style={{ fontSize: 13, opacity: .95, marginTop: 2 }}>Set the weight you actually bought — leave blank for "have some".</div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10,
          padding: "16px 16px 20px" }}>
          {(items || []).map((it, i) => (
            <div key={`${keyOf(it)}_${i}`} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 52,
              border: `1px solid ${LINE}`, borderRadius: 14, padding: "8px 12px", background: "#FFFCF8" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: INK, lineHeight: 1.35, overflowWrap: "anywhere" }}>{it.name}</div>
                {it.manual && <span style={{ display: "inline-block", marginTop: 3, fontSize: 9, fontWeight: 800, letterSpacing: "0.08em",
                  color: MATCHA_DP, background: "#E8F6EC", borderRadius: R_PILL, padding: "2px 6px" }}>+ ADDED</span>}
              </div>
              <input value={vals[keyOf(it)] ?? ""} onChange={e => setVals(v => ({ ...v, [keyOf(it)]: e.target.value }))}
                inputMode="decimal" placeholder="have some" aria-label={`amount of ${it.name}`}
                style={{ ...inputStyle, width: 96, flexShrink: 0, textAlign: "center" }} />
              <span style={{ flexShrink: 0, minWidth: 34, fontSize: 13, fontWeight: 700, color: INK_SOFT }}>{it.unit}</span>
            </div>
          ))}
          <button type="button" onClick={submit} className="kg-ich-btn"
            style={{ width: "100%", background: `linear-gradient(150deg, ${MATCHA}, ${MATCHA_DP})`, border: "none",
              borderRadius: R_PILL, color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 20px",
              boxShadow: "0 8px 18px rgba(95,174,119,.34)" }}>
            <I n="jar" />Put {total} away in the pantry
          </button>
        </div>
      </div>
    </div>
  );
}

// The pantry's body — the shelf groups, the "throw out stale" action and the
// add-by-hand form. Shared by the Pantry mode page (inline) and the PantrySheet
// (overlay), so the shelf job looks and works the same in both.
function PantryView({ store, items, today, pins, onSet, onRemove, onRemoveMany, onAdd, inputRef }) {
  const route = useMemo(() => buildRoute(items, store, pins), [items, store, pins]);
  const stale = useMemo(() => items.filter(it => ageOf(it, today, store, pins).stale), [items, today, store, pins]);

  const [nm, setNm] = useState("");
  const [q, setQ]   = useState("");
  const [u, setU]   = useState("");
  function submitAdd(e) {
    e.preventDefault();
    const name = nm.trim();
    if (!name) return;
    const n = Number(q);
    onAdd({ name, unit: u.trim(), qty: q.trim() === "" || !Number.isFinite(n) ? null : n });
    setNm(""); setQ(""); setU("");
  }

  // Step by the grain of the unit: weights and volumes move in 50s, countable
  // things in 1s — nobody adds a gram of flour to a cupboard.
  const stepFor = unit => {
    const s = (unit || "").toLowerCase().trim();
    if (s === "g" || s === "gr" || s === "gram" || s === "ml") return 50;
    if (s === "kg" || s === "l" || s === "liter" || s === "cl") return 0.5;
    return 1;
  };

  const inputStyle = { minHeight: 44, borderRadius: R_SM, border: `2px solid ${LINE}`, background: "#fff",
    color: INK, fontFamily: F_ROUND, fontSize: 16, fontWeight: 700, padding: "8px 12px", minWidth: 0 }; // 16px: iOS zooms into smaller fields
  const stepBtn = { width: 38, height: 38, flexShrink: 0, borderRadius: "50%", border: `2px solid ${LINE}`,
    background: "#fff", color: INK, fontSize: 17, fontWeight: 800, lineHeight: 1 };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {items.length === 0 && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12,
          padding: "24px 8px", textAlign: "center", color: INK_SOFT }}>
          <Mascot type="matcha" size={68} />
          <span style={{ fontSize: 14.5, fontWeight: 700, lineHeight: 1.6, maxWidth: "34ch" }}>
            Nothing on the shelves yet. Tick your groceries in Shop, then tap "Put away in the pantry" — from
            then on the week list only asks for what you are actually missing.
          </span>
        </div>
      )}

      {route.stops.map((s, i) => (
        <div key={s.zone.id} data-ich-pantry-zone={s.zone.id} style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: "10px 12px", background: "#FFFCF8" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 9, fontWeight: 800, fontFamily: F_DISPLAY, fontSize: 15, marginBottom: 4 }}>
            <span style={{ flex: "0 0 24px", width: 24, height: 24, borderRadius: "50%", background: MATCHA_DP, color: "#fff",
              fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
            <I n={zoneIcon(s.zone)} />{s.zone.label}
            <span style={{ marginLeft: "auto", fontSize: 12, color: INK_SOFT, fontWeight: 700 }}>{s.items.length}×</span>
          </div>
          {s.items.map((it, j) => {
            const key = stockKey(it.name, it.unit);
            const age = ageOf(it, today, store, pins);
            const step = stepFor(it.unit);
            return (
              <div key={`${key}_${j}`} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 52,
                padding: "6px 0", borderTop: j === 0 ? "none" : `1px solid ${LINE}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: INK, lineHeight: 1.35, overflowWrap: "anywhere" }}>{it.name}</div>
                  <span style={{ display: "inline-block", marginTop: 3, fontSize: 10, fontWeight: 800, letterSpacing: "0.1em",
                    borderRadius: R_PILL, padding: "2px 7px",
                    color: age.stale ? "#B4552F" : age.soon ? "#C58A16" : INK_SOFT,
                    background: age.stale ? "#FFE7D9" : age.soon ? "#FFF5DE" : RICE2 }}>
                    {age.stale ? <I n="hourglass" gap="0.25em" /> : null}{age.days === 0 ? "TODAY" : `${age.days}D`} · KEEPS {age.life}D
                  </span>
                </div>
                {it.qty == null ? (
                  <button className="kg-ich-btn" onClick={() => onSet(key, step)} title="give it a measured amount"
                    style={{ ...stepBtn, width: "auto", padding: "0 12px", fontSize: 12, letterSpacing: "0.06em",
                      color: MATCHA_DP, background: "#E8F6EC", borderColor: "#CDEBD6" }}><I n="jar" gap="0.25em" />in stock</button>
                ) : (
                  <>
                    <button className="kg-ich-btn" style={stepBtn} aria-label={`less ${it.name}`}
                      onClick={() => onSet(key, Math.max(0, (Number(it.qty) || 0) - step))}>−</button>
                    <span style={{ minWidth: 60, textAlign: "center", fontSize: 13.5, fontWeight: 800, color: MATCHA_DP,
                      fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                      {fmtQty(it.qty)} {it.unit}
                    </span>
                    <button className="kg-ich-btn" style={stepBtn} aria-label={`more ${it.name}`}
                      onClick={() => onSet(key, (Number(it.qty) || 0) + step)}>+</button>
                  </>
                )}
                <button className="kg-ich-btn" onClick={() => onRemove(key)} aria-label={`remove ${it.name}`}
                  style={{ ...stepBtn, color: INK_SOFT, fontSize: 14, display: "grid", placeItems: "center" }}><Icon name="close" size={15} stroke={2.4} /></button>
              </div>
            );
          })}
        </div>
      ))}

      {stale.length > 0 && (
        <button className="kg-ich-btn" onClick={() => onRemoveMany(stale.map(it => stockKey(it.name, it.unit)))}
          style={{ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: "#B4552F",
            fontSize: 13.5, fontWeight: 800, minHeight: 46, padding: "10px 18px" }}>
          <I n="hourglass" />Throw out the {stale.length} past their shelf life
        </button>
      )}

      {/* add by hand — for what was in the cupboard before Ichikawa ever saw it */}
      <form onSubmit={submitAdd} style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: 12, background: "#FFFCF8" }}>
        <SecTag onCard k="plus" label="Add by hand" />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input ref={inputRef} value={nm} onChange={e => setNm(e.target.value)} placeholder="Ingredient"
            aria-label="Ingredient" style={{ ...inputStyle, flex: "1 1 100%" }} />
          <input value={q} onChange={e => setQ(e.target.value)} inputMode="decimal" placeholder="Amount — blank = have some"
            aria-label="Amount" style={{ ...inputStyle, flex: "2 1 140px" }} />
          <input value={u} onChange={e => setU(e.target.value)} placeholder="Unit"
            aria-label="Unit" style={{ ...inputStyle, flex: "1 1 80px" }} />
        </div>
        <button type="submit" disabled={!nm.trim()} className="kg-ich-btn"
          style={{ width: "100%", marginTop: 10, background: nm.trim() ? MATCHA_DP : "#DFD3C8", border: "none",
            borderRadius: R_PILL, color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 20px" }}>
          <I n="plus" />Put it on the shelf
        </button>
        <p style={{ fontSize: 12, color: INK_SOFT, margin: "8px 2px 0", lineHeight: 1.55 }}>
          Leave the amount blank for what you never measure — oil, salt, spices. Those cover a recipe line whatever
          it asks for, and cooking never uses them up.
        </p>
      </form>
    </div>
  );
}

function PantrySheet({ store, items, today, pins, onSet, onRemove, onRemoveMany, onAdd, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const route = useMemo(() => buildRoute(items, store, pins), [items, store, pins]);
  const stale = useMemo(() => items.filter(it => ageOf(it, today, store, pins).stale), [items, today, store, pins]);

  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 86, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Your pantry" className="kg-ich-sheet"
        style={{ width: "100%", maxWidth: 640, maxHeight: "94%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        <div style={{ position: "relative", padding: "10px 20px 14px", background: `linear-gradient(150deg, ${MATCHA}, ${MATCHA_DP})`, color: "#fff" }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(255,255,255,.45)", margin: "0 auto 10px" }} />
          <CloseButton onClick={onClose} />
          {/* padding-right keeps the title clear of the round close button at phone width */}
          <div style={{ fontFamily: F_DISPLAY, fontSize: 18, fontWeight: 800, paddingRight: 44 }}><I n="jar" />Your pantry</div>
          <div style={{ fontSize: 13, opacity: .95, marginTop: 2 }}>
            {items.length} {items.length === 1 ? "line" : "lines"} · {route.stops.length} {route.stops.length === 1 ? "group" : "groups"}
            {stale.length ? ` · ${stale.length} past its shelf life` : ""}
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14,
          padding: "16px 16px 20px" }}>
          <PantryView store={store} items={items} today={today} pins={pins}
            onSet={onSet} onRemove={onRemove} onRemoveMany={onRemoveMany} onAdd={onAdd} />
        </div>
      </div>
    </div>
  );
}
