// Amounts stuck in the ingredient name ("½ stuk(s) Ui") come back out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitLeadingAmount, fixLine, fixRecipe } from "../src/lib/ingredients.js";
import { buildWeekList, lineKey } from "../src/lib/shopping.js";
import { emptyWeek, setDay } from "../src/lib/plan.js";

test("split: HelloFresh fractions + plural markers", () => {
  assert.deepEqual(splitLeadingAmount("½ stuk(s) Ui"), { qty: 0.5, unit: "stuk", name: "Ui" });
  assert.deepEqual(splitLeadingAmount("⅔ zakje(s) BBQ-rub"), { qty: 0.667, unit: "zakje", name: "BBQ-rub" });
  assert.deepEqual(splitLeadingAmount("⅔ pak(ken) Kikkererwten"), { qty: 0.667, unit: "pak", name: "Kikkererwten" });
  assert.deepEqual(splitLeadingAmount("½ bosje(s) Lente-ui"), { qty: 0.5, unit: "bos", name: "Lente-ui" });
  assert.deepEqual(splitLeadingAmount("½ el [Plantaardige] boter"), { qty: 0.5, unit: "el", name: "[Plantaardige] boter" });
});

test("split: English measures, ranges, bare counts, unit-only", () => {
  assert.deepEqual(splitLeadingAmount("½ tsp sugar"), { qty: 0.5, unit: "tl", name: "sugar" });
  assert.deepEqual(splitLeadingAmount("½ - 1 tsp black soy sauce"), { qty: 1, unit: "tl", name: "black soy sauce" });
  assert.deepEqual(splitLeadingAmount("1 1/2 cups rice"), { qty: 1.5, unit: "cup", name: "rice" });
  assert.deepEqual(splitLeadingAmount("2 Eggs"), { qty: 2, unit: "stuk", name: "Eggs" });
  assert.deepEqual(splitLeadingAmount("stuk(s) Komkommer"), { qty: null, unit: "stuk", name: "Komkommer" });
  assert.equal(splitLeadingAmount("Peper en zout"), null);
  assert.equal(splitLeadingAmount("2"), null);
  assert.equal(splitLeadingAmount("gemalen komijn"), null); // "g" must not match inside a word
});

test("fixLine leaves clean lines alone and trusts the name over a placeholder", () => {
  const clean = { name: "Ui", qty: 1, unit: "stuk" };
  assert.equal(fixLine(clean), clean);
  assert.deepEqual(fixLine({ name: "½ tsp Sugar", qty: 1, unit: "" }), { name: "Sugar", qty: 0.5, unit: "tl" });
  assert.deepEqual(fixLine({ name: "½ stuk(s) Ui", qty: null, unit: null }), { name: "Ui", qty: 0.5, unit: "stuk" });
  // own unit disagrees with the name's unit → don't guess
  const odd = { name: "2 el Olie", qty: null, unit: "ml" };
  assert.equal(fixLine(odd), odd);
});

test("repaired lines merge on the week list", () => {
  const a = fixRecipe({ id: "a", servings: 2, ingredients: [{ name: "½ stuk(s) Ui", qty: null, unit: null }] });
  const b = { id: "b", servings: 2, ingredients: [{ name: "Ui", qty: 1, unit: "stuks" }] };
  const byId = (id) => ({ a, b })[id];
  let w = setDay(emptyWeek(), 0, { id: "a", servings: 2 });
  w = setDay(w, 1, { id: "b", servings: 2 });
  const ui = buildWeekList(w, byId).find((l) => l.key === lineKey("ui", "stuk"));
  assert.equal(ui.qty, 1.5);
});
