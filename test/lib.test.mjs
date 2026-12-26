// Unit tests for the pure planning / shopping / pantry maths (node --test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonUnit, toBase, fmtAmount } from "../src/lib/units.js";
import {
  emptyWeek, sanitizePlanDoc, migrateLegacyPlans, cookServings, leftoverSource, feedsDays,
  setDay, clearDay, swapDays, firstEmptyDay, surpriseWeek,
} from "../src/lib/plan.js";
import { buildWeekList, lineKey, displayName, shareText } from "../src/lib/shopping.js";
import { planShopping, addStock, takeStock, stockTaken, recipeLines } from "../src/lib/pantry.js";

const R = {
  a: { id: "a", servings: 2, ingredients: [
    { name: "Bloem", qty: 250, unit: "gram" }, { name: "(s) Ui", qty: 1, unit: "stuks" },
    { name: "Peper en zout", qty: null, unit: null }] },
  b: { id: "b", servings: 4, ingredients: [
    { name: "bloem", qty: 0.5, unit: "kg" }, { name: "Ui", qty: 2, unit: "stuk" }, { name: "Melk", qty: 0.25, unit: "l" }] },
};
const byId = (id) => R[id] || null;

test("units: mass, volume and count spellings merge", () => {
  assert.deepEqual(canonUnit("KG"), { unit: "g", factor: 1000 });
  assert.deepEqual(canonUnit("gram"), { unit: "g", factor: 1 });
  assert.deepEqual(canonUnit("cl"), { unit: "ml", factor: 10 });
  assert.equal(canonUnit("stuks").unit, "stuk");
  assert.equal(canonUnit("null").unit, "");
  assert.deepEqual(toBase(1.5, "l"), { qty: 1500, unit: "ml" });
  assert.equal(toBase(null, "g").qty, null);
});

test("units: display reads like a shopping list", () => {
  assert.equal(fmtAmount(1250, "g"), "1.25 kg");
  assert.equal(fmtAmount(300, "g"), "300 g");
  assert.equal(fmtAmount(750, "ml"), "750 ml");
  assert.equal(fmtAmount(1.5, "stuk"), "1½ stuk");
  assert.equal(fmtAmount(10.5, "stuk"), "10½ stuk");
  assert.equal(fmtAmount(12.42, "el"), "12.4 el");
  assert.equal(fmtAmount(null, "g"), "");
});

test("plan: removing a day never shifts the others", () => {
  let w = emptyWeek();
  w = setDay(w, 0, { id: "a", servings: 2 });
  w = setDay(w, 1, { id: "b", servings: 2 });
  w = setDay(w, 3, { id: "a", servings: 3 });
  w = clearDay(w, 1);
  assert.equal(w[1], null);
  assert.equal(w[0].id, "a");
  assert.equal(w[3].id, "a");
  assert.equal(w[3].servings, 3);
  assert.equal(firstEmptyDay(w), 1);
  assert.equal(firstEmptyDay(w, 4), 4);
});

test("plan: leftovers cook on the source day and orphan safely", () => {
  let w = emptyWeek();
  w = setDay(w, 1, { id: "a", servings: 2 });
  w = setDay(w, 2, { id: "a", servings: 3, leftover: true });
  assert.equal(leftoverSource(w, 2), 1);
  assert.deepEqual(feedsDays(w, 1), [2]);
  assert.deepEqual(cookServings(w).slice(0, 3), [0, 5, 0]);
  // remove the cook day → the leftover day cooks for itself again
  const w2 = clearDay(w, 1);
  assert.equal(w2[2].leftover, undefined);
  assert.equal(cookServings(w2)[2], 3);
  // move the leftover before its cook day → it can't be a leftover any more
  const w3 = swapDays(w, 2, 0);
  assert.equal(w3[0].leftover, undefined);
});

test("plan: doc sanitizer bounds, prunes old weeks, keeps cooked data", () => {
  const doc = sanitizePlanDoc({
    servingsDefault: 99,
    weeks: { "2026-11-30": [{ id: "a", servings: 0 }, "b", { id: "../x" }], "2025-01-06": [{ id: "a" }], bad: [] },
    checked: { "2026-11-30": ["k1", "k1", 5] },
    cooked: { "2026-11-30:0:a": { historyId: "h1", taken: [{ name: "Ui", unit: "stuk", qty: 1 }, { name: "", qty: 2 }] } },
  }, "2026-12-02");
  assert.equal(doc.servingsDefault, 24);
  assert.deepEqual(Object.keys(doc.weeks), ["2026-11-30"]);
  assert.equal(doc.weeks["2026-11-30"].length, 7);
  assert.equal(doc.weeks["2026-11-30"][0].servings, 24); // 0 → falls back to the (clamped) default
  assert.equal(doc.weeks["2026-11-30"][1].id, "b");
  assert.equal(doc.weeks["2026-11-30"][2], null);
  assert.deepEqual(doc.checked["2026-11-30"], ["k1"]);
  assert.deepEqual(doc.cooked["2026-11-30:0:a"], { historyId: "h1", taken: [{ name: "Ui", unit: "stuk", qty: 1 }] });
});

test("plan: legacy dense lists migrate, a repeat becomes a leftover", () => {
  const out = migrateLegacyPlans({ "2026-11-30": ["a", "b", "b", "a"] }, 2);
  const w = out["2026-11-30"];
  assert.equal(w[2].leftover, true);
  assert.equal(w[3].leftover, undefined);
  assert.equal(w[4], null);
});

test("plan: surprise fills only empty days, no repeats, skips recent", () => {
  let w = emptyWeek();
  w = setDay(w, 4, { id: "keep", servings: 2 });
  const pool = ["keep", "r1", "r2", "r3", "r4", "r5", "r6", "recent"];
  let i = 0;
  const out = surpriseWeek({ week: w, pool, recentIds: new Set(["recent"]), servings: 3, rng: () => ((i++ * 0.37) % 1) });
  assert.equal(out[4].id, "keep");
  const ids = out.filter(Boolean).map((s) => s.id);
  assert.equal(ids.length, 7);
  assert.equal(new Set(ids).size, 7);
  assert.ok(!ids.includes("recent"));
  // a fully empty week: WED eats TUE's dish
  const full = surpriseWeek({ week: emptyWeek(), pool, rng: () => 0.5 });
  assert.equal(full[2].leftover, true);
  assert.equal(full[2].id, full[1].id);
});

test("plan: next-week surprise starts blank — excludes the other week, no leftover day", () => {
  const pool = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
  const out = surpriseWeek({ week: emptyWeek(), pool, exclude: new Set(["a", "b"]), noLeftover: true, rng: () => 0.5 });
  const ids = out.map((s) => s && s.id).filter(Boolean);
  assert.equal(ids.length, 7);
  assert.equal(new Set(ids).size, 7);
  assert.ok(!ids.includes("a"));
  assert.ok(!ids.includes("b"));
  assert.ok(out.every((s) => !s.leftover));
});

test("shopping: scales per day, merges units, unmeasured stays null", () => {
  let w = emptyWeek();
  w = setDay(w, 0, { id: "a", servings: 4 });             // ×2
  w = setDay(w, 1, { id: "b", servings: 2 });             // ×0.5
  w = setDay(w, 2, { id: "b", servings: 2, leftover: true }); // TUE cooks 4 → ×1
  const list = buildWeekList(w, byId, [{ name: "Koffie", qty: 1, unit: "pak" }]);
  const get = (name, unit) => list.find((l) => l.key === lineKey(name, unit));
  assert.equal(get("bloem", "g").qty, 500 + 500);
  assert.equal(get("ui", "stuk").qty, 2 + 2);
  assert.equal(get("melk", "ml").qty, 250);
  assert.equal(get("Peper en zout", "").qty, null);
  assert.equal(get("koffie", "pak").manual, true);
  assert.deepEqual(get("bloem", "g").days, [0, 1]);
  assert.equal(displayName("(s) Ui"), "Ui");
});

test("shopping: share text lists only unticked lines", () => {
  const stops = [{ zone: { emoji: "🥬", label: "Produce" }, items: [
    { key: "a", name: "Ui", qty: 2, unit: "stuk" }, { key: "b", name: "Bloem", qty: 1250, unit: "g" }] }];
  const t = shareText(stops, "Week", (it) => it.key === "a");
  assert.match(t, /Bloem — 1\.25 kg/);
  assert.doesNotMatch(t, /Ui/);
});

test("pantry: kg stock covers g need; forced buys in full", () => {
  const stock = [{ name: "Bloem", unit: "kg", qty: 1 }, { name: "Olijfolie", unit: "el", qty: null }];
  const list = [{ name: "Bloem", unit: "g", qty: 1500 }, { name: "Olijfolie", unit: "el", qty: 2 }];
  const { toBuy, covered } = planShopping(list, stock);
  assert.equal(toBuy[0].qty, 500);
  assert.equal(covered[0].name, "Olijfolie");
  const forced = planShopping(list, stock, new Set([lineKey("Olijfolie", "el")]));
  assert.equal(forced.toBuy.find((x) => x.name === "Olijfolie").forced, true);
});

test("pantry: put away converts into the shelf's unit; cook + undo is exact", () => {
  let stock = addStock([{ name: "Bloem", unit: "kg", qty: 1 }], [{ name: "bloem", unit: "gram", qty: 300 }], "2026-12-02");
  assert.equal(stock[0].qty, 1.3);
  const lines = recipeLines(R.b, 4); // 500 g bloem, 2 ui, 250 ml melk
  const taken = stockTaken(stock, lines);
  assert.deepEqual(taken, [{ name: "bloem", unit: "g", qty: 500 }]); // ui/melk weren't on the shelf
  stock = takeStock(stock, lines);
  assert.equal(stock[0].qty, 0.8);
  stock = addStock(stock, taken, "2026-12-02");
  assert.equal(stock.length, 1);
  assert.equal(stock[0].qty, 1.3);
});

// ── 06DEC26: bulk add, aisle pins ───────────────────────────────────────────
import { parseBulkList } from "../src/lib/shopping.js";
import { classify, buildRoute } from "../src/lib/jumboRoute.js";
import { readFileSync } from "node:fs";
const STORE = JSON.parse(readFileSync(new URL("../data/jumbo-gent-store.json", import.meta.url), "utf8"));

test("bulk add: lines, commas, decimal commas, bullets, amounts", () => {
  const got = parseBulkList("- 500 g kip\n2 ui, melk; 1,5 kg aardappelen\n[ ] koffie\n\n• ½ l room\r\ntandpasta");
  assert.deepEqual(got, [
    { name: "kip", unit: "g", qty: 500 }, { name: "ui", unit: "stuk", qty: 2 }, { name: "melk", unit: "", qty: null },
    { name: "aardappelen", unit: "kg", qty: 1.5 }, { name: "koffie", unit: "", qty: null },
    { name: "room", unit: "l", qty: 0.5 }, { name: "tandpasta", unit: "", qty: null },
  ]);
  assert.deepEqual(parseBulkList("  \n , ; "), []);
});

test("aisle pins: a pin beats the lexicon, an unknown zone is ignored, the route follows", () => {
  const natural = classify("koriander", STORE);
  assert.equal(classify("koriander", STORE, { koriander: "kruiden-conserven" }), "kruiden-conserven");
  assert.equal(classify("2 bosjes Koriander", STORE, { koriander: "kruiden-conserven" }), "kruiden-conserven");
  assert.equal(classify("koriander", STORE, { koriander: "gone-zone" }), natural);
  const r = buildRoute([{ name: "koriander" }], STORE, { koriander: "kruiden-conserven" });
  assert.equal(r.stops[0].zone.id, "kruiden-conserven");
});

test("plan doc: aisle pins survive the sanitizer, junk is dropped", () => {
  const doc = sanitizePlanDoc({ aisles: { koriander: "kruiden-conserven", "": "zuivel", bad: "Not A Zone", x: 5 } }, "2026-12-06");
  assert.deepEqual(doc.aisles, { koriander: "kruiden-conserven" });
  assert.deepEqual(sanitizePlanDoc({ aisles: ["x"] }, "2026-12-06").aisles, {});
});

test("route: in-aisle order puts ranked lines first, new lines after in list order", () => {
  const items = [{ name: "melk" }, { name: "yoghurt" }, { name: "boter" }, { name: "kaas" }];
  const zid = classify("melk", STORE);
  // only items that land in the same aisle as melk take part
  const same = items.filter(it => classify(it.name, STORE) === zid).map(it => it.name);
  const order = { [zid]: [...same].reverse().slice(0, 2) };
  const r = buildRoute(items, STORE, null, order);
  const got = r.stops.find(s => s.zone.id === zid).items.map(it => it.name);
  const ranked = order[zid];
  assert.deepEqual(got.slice(0, ranked.length), ranked);
  assert.deepEqual(got.slice(ranked.length), same.filter(n => !ranked.includes(n)));
  // no order → list order untouched
  assert.deepEqual(buildRoute(items, STORE).stops.find(s => s.zone.id === zid).items.map(it => it.name), same);
});

test("plan doc: in-aisle order survives the sanitizer, junk is dropped", () => {
  const doc = sanitizePlanDoc({ order: { zuivel: ["melk", "kaas", "melk", "", 7], "Bad Zone": ["x"], brood: "nope", leeg: [] } }, "2026-12-06");
  assert.deepEqual(doc.order, { zuivel: ["melk", "kaas"] });
  assert.deepEqual(sanitizePlanDoc({ order: ["x"] }, "2026-12-06").order, {});
});

test("pantry shelf life follows an aisle pin", async () => {
  const { ageOf } = await import("../src/lib/pantry.js");
  const it = { name: "koffie", added: "2026-12-01" };
  assert.equal(ageOf(it, "2026-12-06", STORE).zone, classify("koffie", STORE));
  assert.equal(ageOf(it, "2026-12-06", STORE, { koffie: "groente-fruit" }).zone, "groente-fruit");
});

import { spokenToList } from "../src/lib/shopping.js";
test("spokenToList splits dictated speech into one item per line", () => {
  assert.equal(spokenToList("twee citroenen en verse dille plus 500 gram kip."), "2 citroenen\nverse dille\n500 gram kip");
  assert.equal(spokenToList("Een ui, melk\nhalve liter room"), "1 ui\nmelk\n½ liter room");
  assert.equal(spokenToList("  "), "");
  // the result reads cleanly through the bulk parser
  assert.equal(parseBulkList(spokenToList("drie appels en koffie")).length, 2);
  // no separators at all: one item per noun, qualifiers and units lean on the next word
  assert.equal(spokenToList("dozen zakdoeken ontbijtgranen kaas salami melk"), "dozen zakdoeken\nontbijtgranen\nkaas\nsalami\nmelk");
  assert.equal(spokenToList("mascarpone of zure room rode ui twee pakken melk", ["zure room", "rode ui"]), "mascarpone of zure room\nrode ui\n2 pakken melk");
});
