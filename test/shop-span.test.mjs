// Shop spans — the Saturday→Friday shop window across two plan weeks (node --test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyWeek, sanitizePlanDoc, shopSpanDays, spanEntries, shopListKey, SHOP_SPANS } from "../src/lib/plan.js";
import { buildDaysList, buildWeekList, lineKey } from "../src/lib/shopping.js";

const R = {
  pasta: { id: "pasta", servings: 2, ingredients: [{ name: "spaghetti", qty: 200, unit: "g" }] },
  soep: { id: "soep", servings: 2, ingredients: [{ name: "ui", qty: 1, unit: "stuk" }] },
};
const byId = (id) => R[id];
const week = (slots) => { const w = emptyWeek(); for (const [i, s] of Object.entries(slots)) w[i] = s; return w; };

test("window = this week's SAT+SUN, then next week's MON..FRI", () => {
  assert.deepEqual(shopSpanDays("window").map(({ week: w, day }) => `${w}:${day}`),
    ["0:5", "0:6", "1:0", "1:1", "1:2", "1:3", "1:4"]);
  assert.equal(shopSpanDays("both").length, 14);
  assert.equal(shopSpanDays("next")[0].week, 1);
  assert.deepEqual(SHOP_SPANS, ["window", "this", "next", "both"]);
});

test("window pulls from both weeks and leaves out the rest", () => {
  const thisW = week({ 1: { id: "soep", servings: 2 }, 5: { id: "pasta", servings: 2 } });   // TUE soep, SAT pasta
  const nextW = week({ 2: { id: "pasta", servings: 2 }, 5: { id: "soep", servings: 2 } });   // WED pasta, next SAT soep
  const list = buildDaysList(spanEntries([thisW, nextW], "window"), byId);
  const spag = list.find((l) => l.key === lineKey("spaghetti", "g"));
  assert.equal(spag.qty, 400);                // SAT (this) + WED (next)
  assert.deepEqual(spag.days, [0, 4]);        // span index: SAT=0, WED=4
  assert.equal(list.find((l) => l.key === lineKey("ui", "stuk")), undefined); // TUE + next SAT are outside
  const both = buildDaysList(spanEntries([thisW, nextW], "both"), byId);
  assert.equal(both.find((l) => l.key === lineKey("ui", "stuk")).qty, 2);
});

test("a leftover fed from before the window buys nothing; one fed inside counts on the cook day", () => {
  // FRI cooks for SAT (leftover): FRI is before the window, so SAT adds nothing
  const thisW = week({ 4: { id: "pasta", servings: 2 }, 5: { id: "pasta", servings: 2, leftover: true },
    6: { id: "soep", servings: 2 } });
  const nextW = week({ 0: { id: "soep", servings: 2, leftover: true } }); // leftovers never cross weeks → cooks itself
  const list = buildDaysList(spanEntries([thisW, nextW], "window"), byId);
  assert.equal(list.find((l) => l.key === lineKey("spaghetti", "g")), undefined);
  assert.equal(list.find((l) => l.key === lineKey("ui", "stuk")).qty, 2);
});

test("buildWeekList still equals the one-week span", () => {
  const w = week({ 0: { id: "pasta", servings: 4 }, 3: { id: "soep", servings: 2 } });
  assert.deepEqual(buildWeekList(w, byId), buildDaysList(spanEntries([w, emptyWeek()], "this"), byId));
});

test("span keys survive the plan-doc gate; junk keys do not", () => {
  assert.equal(shopListKey("window", "2026-11-30", "2026-12-07", "2026-12-05"), "2026-12-05");
  assert.equal(shopListKey("both", "2026-11-30", "2026-12-07", "2026-12-05"), "2026-11-30~both");
  assert.equal(shopListKey("next", "2026-11-30", "2026-12-07", "2026-12-05"), "2026-12-07");
  const d = sanitizePlanDoc({
    checked: { "2026-12-05": ["a"], "2026-11-30~both": ["b"], "2026-11-30~../x": ["c"], "nope": ["d"] },
    forced: { "2026-11-30~both": ["e"] },
  }, "2026-12-06");
  assert.deepEqual(Object.keys(d.checked).sort(), ["2026-11-30~both", "2026-12-05"]);
  assert.deepEqual(d.forced, { "2026-11-30~both": ["e"] });
  assert.deepEqual(Object.keys(sanitizePlanDoc({ weeks: { "2026-11-30~both": [] } }).weeks), []); // weeks stay Monday-only
});
