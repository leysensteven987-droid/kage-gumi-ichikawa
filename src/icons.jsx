// src/icons.jsx — Ichikawa's own outlined icon set (ported from Futari's approach, 02DEC26).
// One 24×24 grid, 1.8 stroke, round caps and joins, drawn in currentColor so every icon takes the
// colour of whatever it sits in. No emoji in the chrome: emoji render differently on every phone
// (and not at all on some), and clash with the line style of the rest of the app. Kanji were used as
// tab/section glyphs too — they depend on a CJK font the phone may not have, so they are drawn here.
//
// Recipe CONTENT never goes through this file: titles, steps and tags render verbatim.

import { shapes } from "./iconGlyphs.js";
export { hasIcon, ICON_NAMES, zoneIcon } from "./iconGlyphs.js";

/**
 * One outlined icon. Inline by default (sits on the text baseline like a glyph would), so it can
 * replace an emoji inside a sentence without a flex wrapper. `fill` paints the shape (a ★ that is on).
 */
export function Icon({ name, size = 18, stroke = 1.8, fill = "none", title, style, className }) {
  return (
    <svg className={className ? `kg-ich-ico ${className}` : "kg-ich-ico"} width={size} height={size} viewBox="0 0 24 24"
      fill={fill} stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden={title ? undefined : "true"} role={title ? "img" : undefined} focusable="false"
      style={{ display: "inline-block", flexShrink: 0, verticalAlign: "-0.18em", ...style }}>
      {title && <title>{title}</title>}
      {shapes(name).map(([T, a], i) => <T key={i} {...a} />)}
    </svg>
  );
}

/**
 * The brand mark: a sakura market basket with a matcha sprig and a tamago peeking out, dot-eyed and
 * blushing like the mascots. Drawn, never typed, so it is identical on every phone (the old mark was
 * the 市 kanji set in a serif font the phone might not have). public/icon.svg is the same drawing on
 * a cream ground; scripts/render-icons.mjs turns it into the PNGs iOS and Android need.
 */
export function Mark({ size = 36, style }) {
  return (
    <svg width={size} height={size} viewBox="80 80 352 352" aria-hidden="true" focusable="false" style={{ flexShrink: 0, ...style }}>
      <MarkArt />
    </svg>
  );
}

export function MarkArt() {
  return (
    <g>
      <path d="M180 238 C180 146 332 146 332 238" fill="none" stroke="#F26D8B" strokeWidth="26" strokeLinecap="round" />
      <circle cx="196" cy="226" r="40" fill="#FFCE63" />
      <circle cx="184" cy="214" r="11" fill="#FFE08A" />
      <path d="M296 238 C296 172 336 130 402 120 C402 188 360 230 296 238 Z" fill="#93CFA0" />
      <path d="M300 234 L378 148" fill="none" stroke="#5FAE77" strokeWidth="10" strokeLinecap="round" />
      <path d="M128 276 H384 L361 386 a30 30 0 0 1 -29 24 H180 a30 30 0 0 1 -29 -24 Z" fill="#FF9DB2" />
      <rect x="104" y="226" width="304" height="54" rx="27" fill="#F26D8B" />
      <ellipse cx="226" cy="330" rx="10" ry="13" fill="#5B4750" />
      <ellipse cx="286" cy="330" rx="10" ry="13" fill="#5B4750" />
      <ellipse cx="200" cy="352" rx="15" ry="9" fill="#FFC2CE" />
      <ellipse cx="312" cy="352" rx="15" ry="9" fill="#FFC2CE" />
      <path d="M243 350 Q256 362 269 350" fill="none" stroke="#5B4750" strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}
