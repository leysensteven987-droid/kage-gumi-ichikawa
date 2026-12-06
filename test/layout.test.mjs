// Store fine-tuning: the plan doc `layout` on top of the shipped Jumbo file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyLayout, sanitizeLayout } from "../src/lib/storeLayout.js";
import { classify, buildRoute } from "../src/lib/jumboRoute.js";
import { sanitizePlanDoc } from "../src/lib/plan.js";

const BASE = JSON.parse(readFileSync(new URL("../data/jumbo-gent-store.json", import.meta.url), "utf8"));

test("layout: empty leaves the shipped store untouched", () => {
  assert.equal(applyLayout(BASE, {}), BASE);
  assert.equal(applyLayout(BASE, undefined), BASE);
});

test("layout: moved + renamed aisle gets a new box, centre and name", () => {
  const s = applyLayout(BASE, { zones: { kaas: { x: 100, y: 100, w: 80, h: 60, label: "Cheese wall", icon: "milk" } } });
  const z = s.zones.find((q) => q.id === "kaas");
  assert.deepEqual([z.x, z.y, z.w, z.h, z.cx, z.cy, z.label, z.icon], [100, 100, 80, 60, 140, 130, "Cheese wall", "milk"]);
  assert.ok(z.keywords.length > 0, "keywords kept");
});

test("layout: a hidden aisle sends its items to Other; Other can't be hidden", () => {
  const zid = classify("melk", BASE);
  const s = applyLayout(BASE, { zones: { [zid]: { hidden: true }, overig: { hidden: true } } });
  assert.equal(classify("melk", s), "overig");
  assert.ok(s.zones.some((z) => z.id === "overig"));
  assert.ok(!s.walkOrder.includes(zid));
});

test("layout: walk order — person's list first, the rest after, Other last", () => {
  const s = applyLayout(BASE, { walk: ["diepvries", "dranken", "nope"], custom: [{ id: "eigen-abcd", label: "Bio", icon: "leaf", x: 10, y: 10, w: 90, h: 60 }] });
  assert.deepEqual(s.walkOrder.slice(0, 2), ["diepvries", "dranken"]);
  assert.equal(s.walkOrder.at(-1), "overig");
  assert.equal(s.walkOrder.at(-2), "eigen-abcd");
  assert.equal(new Set(s.walkOrder).size, s.walkOrder.length);
  // the route follows the walk order and lands a pinned item in the custom aisle
  const r = buildRoute([{ name: "bier" }, { name: "erwten diepvries" }, { name: "tofu" }], s, { tofu: "eigen-abcd" });
  assert.equal(r.stops.at(-1).zone.id, "eigen-abcd");
});

test("layout sanitizer: junk dropped, boxes need all four numbers, ids checked", () => {
  const L = sanitizeLayout({
    zones: { kaas: { x: 1, y: 2, w: 3, h: 4 }, "Bad Id": { label: "x" }, vis: { x: 5, label: "  Fish  " }, overig: { hidden: true } },
    custom: [{ id: "eigen-abcd", x: 1, y: 1, w: 50, h: 50 }, { id: "eigen-abcd", x: 1, y: 1, w: 50, h: 50 }, { id: "evil1", x: 1, y: 1, w: 50, h: 50 }],
    walk: ["kaas", "kaas", 5, "BAD"],
    endpoints: { ingang: { x: 1, y: 2, w: 100, h: 40 }, kassa: { x: "a" } },
  });
  assert.deepEqual(L.zones, { kaas: { x: 1, y: 2, w: 36, h: 28 }, vis: { label: "Fish" } });
  assert.equal(L.custom.length, 1);
  assert.equal(L.custom[0].label, "My aisle");
  assert.deepEqual(L.walk, ["kaas"]);
  assert.deepEqual(Object.keys(L.endpoints), ["ingang"]);
  assert.deepEqual(sanitizePlanDoc({ layout: "x" }, "2026-12-06").layout, {});
  assert.deepEqual(sanitizePlanDoc({ layout: { walk: ["vis"] } }, "2026-12-06").layout, { walk: ["vis"] });
});
