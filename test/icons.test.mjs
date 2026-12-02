// The drawn icon set (src/iconGlyphs.js) and the no-emoji rule for the interface (ported from Futari).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./_boot.mjs";
import { GLYPHS, ICON_NAMES, shapes, iconMarkup, ZONE_ICON, zoneIcon, hasIcon } from "../src/iconGlyphs.js";

const STORE = JSON.parse(readFileSync(path.join(ROOT, "data", "jumbo-gent-store.json"), "utf8"));
const SURFACE = readFileSync(path.join(ROOT, "src", "IchikawaSurface.jsx"), "utf8");

test("icons: every glyph parses into circles, rects and paths on the 24 grid", () => {
  assert.ok(ICON_NAMES.length > 50);
  for (const name of ICON_NAMES) {
    const list = shapes(name);
    assert.ok(list.length > 0, name);
    for (const [tag, a] of list) {
      if (tag === "path") assert.match(a.d, /^[Mm]/, `${name}: path starts with a move`);
      else for (const v of Object.values(a)) assert.ok(Number.isFinite(v) && v >= 0 && v <= 24, `${name}: ${tag} ${JSON.stringify(a)}`);
    }
  }
});

test("icons: an unknown name draws the question mark, never nothing", () => {
  assert.deepEqual(shapes("no-such-icon"), shapes("question"));
});

test("icons: every store zone has its own drawn icon", () => {
  for (const z of STORE.zones) {
    assert.ok(ZONE_ICON[z.id], `zone ${z.id} has no icon`);
    assert.ok(hasIcon(zoneIcon(z)), `zone ${z.id} → ${zoneIcon(z)} is not drawn`);
  }
});

test("icons: the floorplan string form is a nested svg with the glyph's shapes", () => {
  const s = iconMarkup("carrot", 10, 20, 22, "#5B4750");
  assert.match(s, /^<svg x="10" y="20" width="22" height="22" viewBox="0 0 24 24"/);
  assert.equal((s.match(/<path /g) || []).length, GLYPHS.carrot.length);
});

test("icons: every icon the surface names is drawn", () => {
  const named = new Set([...SURFACE.matchAll(/(?:\bicon:\s*|\b(?:icon|n|name|k)=\{?\s*)"([a-z]+)"/g)].map((m) => m[1]));
  const missing = [...named].filter((n) => !hasIcon(n));
  assert.deepEqual(missing, []);
});

test("interface: no emoji or kanji glyphs left in the chrome (comments excepted)", () => {
  const code = SURFACE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const hits = code.split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /\p{Extended_Pictographic}|[㐀-鿿]/u.test(l));
  assert.deepEqual(hits.map(([n, l]) => `${n}: ${l.trim().slice(0, 80)}`), []);
});
