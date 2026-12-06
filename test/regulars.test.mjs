// The standing list: upsert replaces (a template, not a pile), preTicked skips
// what the kitchen covers and what the week already buys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeRegulars, upsertRegular, removeRegular, preTicked, regularKey } from "../src/lib/regulars.js";
import { lineKey } from "../src/lib/shopping.js";

test("upsert replaces the amount on the same line key, across units", () => {
  let l = upsertRegular([], { name: "Melk", unit: "l", qty: 1 });
  l = upsertRegular(l, { name: "melk", unit: "ml", qty: 2000 });
  assert.equal(l.length, 1);
  assert.deepEqual(l[0], { name: "melk", unit: "ml", qty: 2000 });
  l = upsertRegular(l, { name: "Koffie", unit: "", qty: "" });
  assert.equal(l[1].qty, null);
  assert.deepEqual(removeRegular(l, regularKey(l[0])).map(x => x.name), ["Koffie"]);
});

test("sanitize drops blanks and bad amounts, keeps first of a duplicate", () => {
  assert.equal(sanitizeRegulars("x"), null);
  assert.deepEqual(sanitizeRegulars([{ name: " Brood ", qty: -1 }, { name: "brood" }, null]), [{ name: "Brood", unit: "", qty: null }]);
});

test("preTicked: pantry cover and already-on-the-list start unticked", () => {
  const regs = [
    { name: "Melk", unit: "l", qty: 2 },
    { name: "Koffie", unit: "", qty: null },
    { name: "Tandpasta", unit: "", qty: null },
    { name: "Eieren", unit: "stuk", qty: 6 },
  ];
  const pantry = [{ name: "Koffie", unit: "", qty: null }, { name: "Eieren", unit: "stuk", qty: 2 }];
  const onList = new Set([lineKey("Tandpasta", "")]);
  const t = preTicked(regs, { pantry, onList });
  assert.ok(t.has(regularKey(regs[0])));   // nothing at home
  assert.ok(!t.has(regularKey(regs[1])));  // "have some" covers it
  assert.ok(!t.has(regularKey(regs[2])));  // already on this week's list
  assert.ok(t.has(regularKey(regs[3])));   // 2 of 6 at home — still short
});
