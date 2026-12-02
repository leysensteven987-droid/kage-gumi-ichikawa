#!/usr/bin/env node
// scripts/render-icons.mjs — render public/icon.svg to the PNGs iOS and Android need (ported from Futari).
// iOS ignores SVG home-screen icons, so apple-touch-icon.png (180) is required; 512 is the maskable one.
// Run after any change to public/icon.svg, then bump the ?v= on the icon URLs (index.html, manifest, sw.js).
import { chromium } from "playwright";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Full-bleed square (iOS and Android mask the corners themselves), so drop the SVG's own corner radius.
const svg = readFileSync(path.join(ROOT, "public", "icon.svg"), "utf8").replace(/rx="112"/, 'rx="0"');
// Playwright's own Chromium first; any other downloaded Chromium build when this version's is missing.
async function launch() {
  try { return await chromium.launch(); } catch (e) {
    const dir = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
    const builds = existsSync(dir) ? readdirSync(dir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
    for (const b of builds) {
      const exe = path.join(dir, b, "chrome-win64", "chrome.exe");
      if (existsSync(exe)) return chromium.launch({ executablePath: exe });
    }
    throw e;
  }
}
const browser = await launch();
for (const [file, size] of [["apple-touch-icon.png", 180], ["icon-512.png", 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: path.join(ROOT, "public", file), omitBackground: false });
  await page.close();
  console.log(`public/${file} (${size}px)`);
}
await browser.close();
