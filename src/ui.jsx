// src/ui.jsx — small shared pieces ported from Futari (02DEC26): the keyboard-safe viewport pin, one
// toast, the double-tap guard. Ichikawa's shell differs from Futari's in one way that shapes all of
// this: the whole app is ONE fixed, full-viewport root with its own scroll pane, and every sheet and
// toast is an absolute child of that root. So the page never scrolls behind a sheet (nothing to
// freeze), and pinning the ROOT to the visual viewport keeps every sheet above the iPhone keyboard.
import { useEffect, useRef, useState, useCallback } from "react";
import { Icon } from "./icons.jsx";

/**
 * Pin a fixed element to the VISUAL viewport (window.visualViewport). On the iPhone the keyboard
 * shrinks the visual viewport but not the layout one, so a `position: fixed; inset: 0` root keeps its
 * full height and the bottom of every sheet — the save button, the error — sits behind the keyboard.
 * Following the visual viewport's top and height keeps them above it. No-op without the API.
 */
export function useViewportPin(ref, enabled = true) {
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const el = ref.current;
    if (!enabled || !vv || !el) return undefined;
    const fit = () => {
      el.style.top = `${vv.offsetTop}px`;
      el.style.height = `${vv.height}px`;
      el.style.bottom = "auto";
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
      el.style.top = ""; el.style.height = ""; el.style.bottom = "";
    };
  }, [ref, enabled]);
}

/**
 * Run an async action at most once at a time: a double tap on "Put away" must not stock the shelf
 * twice. Returns [busy, run].
 */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = useCallback(async (fn) => {
    if (lock.current) return undefined;
    lock.current = true;
    setBusy(true);
    try { return await fn(); } finally { lock.current = false; setBusy(false); }
  }, []);
  return [busy, run];
}

// Light kawaii pills (no dark toast — Steven 02DEC26): cream for info + the undo offer (matcha button), matcha for
// a confirmation, blush for a failure. `btn` is the action button's fill.
const TONE = {
  info:  { bg: "#FFFDF9", fg: "#5B4750", icon: "check", accent: "#3F8F5A", border: "#F0DFCD", btn: "#74BE89" },
  ok:    { bg: "#EAF7EE", fg: "#3F7F55", icon: "check", accent: "#5FAE77", border: "#CDEBD6", btn: "#5FAE77" },
  error: { bg: "#FFECEF", fg: "#B5415E", icon: "alert", accent: "#D65B78", border: "#FFC2CE", btn: "#D65B78" },
};

/**
 * The one toast, Futari's shape: a light pill above the tab bar, an icon for its tone, and an
 * optional action (Undo). Absolute inside the app root, so it sits right in both mounts. Several can
 * be live at once (a save warning while an undo is offered): `stack` lifts each one above the last.
 */
export function Toast({ tone = "info", icon, children, action, stack = 0, bottom = 96 }) {
  const t = TONE[tone] || TONE.info;
  return (
    <div role={tone === "error" ? "alert" : "status"} className="kg-ich-toast"
      style={{ position: "absolute", left: 16, right: 16, bottom: bottom + stack * 58, zIndex: 90 + stack,
        margin: "0 auto", maxWidth: 520, display: "flex", alignItems: "center", gap: 10,
        background: t.bg, color: t.fg, fontSize: 14, fontWeight: 700, lineHeight: 1.35,
        borderRadius: 16, padding: action ? "8px 8px 8px 14px" : "11px 14px",
        border: `1.5px solid ${t.border}`, boxShadow: "0 14px 34px rgba(206,150,116,.30)", animation: "ichPop .2s ease" }}>
      <Icon name={icon || t.icon} size={18} stroke={2.1} style={{ color: t.accent, verticalAlign: "middle" }} />
      <span className="kg-ich-clamp" style={{ flex: 1, minWidth: 0 }}>{children}</span>
      {action && (
        <button type="button" className="kg-ich-btn" onClick={action.run}
          style={{ flexShrink: 0, minHeight: 38, padding: "6px 14px", border: "none", borderRadius: 999,
            background: t.btn, color: "#fff", fontSize: 13.5, fontWeight: 800,
            display: "inline-flex", alignItems: "center", gap: 6 }}>
          {action.icon && <Icon name={action.icon} size={16} stroke={2.1} />}{action.label}
        </button>
      )}
    </div>
  );
}

/** The round close button every sheet header carries (was a "✕" character). */
export function CloseButton({ onClick, style }) {
  return (
    <button type="button" className="kg-ich-btn" onClick={onClick} aria-label="Close"
      style={{ position: "absolute", top: 12, right: 12, width: 40, height: 40, borderRadius: "50%",
        background: "rgba(255,255,255,.88)", border: "none", color: "#5B4750", padding: 0,
        display: "grid", placeItems: "center", ...style }}>
      <Icon name="close" size={20} stroke={2.2} style={{ verticalAlign: "middle" }} />
    </button>
  );
}
