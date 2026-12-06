/**
 * RegularsSheet — the standing list of things bought most weeks (milk, coffee,
 * toothpaste). Opens from the shopping screen as a tick list: everything starts
 * ticked except what the kitchen already covers or the week already buys; the
 * ticked lines go onto this week's list in one tap. "Edit" tunes the list
 * itself — amounts, remove, add (one item or a pasted list).
 *
 * Kept out of IchikawaSurface.jsx on purpose (that file is ~5000 lines); the
 * palette below mirrors the constants at the top of it.
 */
import { useState, useEffect, useMemo } from "react";
import { Icon } from "./icons.jsx";
import { CloseButton } from "./ui.jsx";
import { fmtAmount, toBase } from "./lib/units.js";
import { parseBulkList } from "./lib/shopping.js";
import { regularKey } from "./lib/regulars.js";

const CARD = "#FFFDF9", INK = "#5B4750", INK_SOFT = "#9A8189", LINE = "#F0DFCD";
const MATCHA = "#93CFA0", MATCHA_DP = "#5FAE77", ACCENT_DP = "#3F8F5A", SAKURA_DP = "#F26D8B";
const R_LG = 26, R_SM = 12, R_PILL = 999;
const F_ROUND = "'M PLUS Rounded 1c','Baloo 2',ui-rounded,'Segoe UI',system-ui,sans-serif";
const F_DISPLAY = "'Baloo 2','M PLUS Rounded 1c',ui-rounded,system-ui,sans-serif";

const I = ({ n }) => <Icon name={n} size="1.15em" stroke={2} style={{ marginRight: "0.35em" }} />;

/**
 * items:     the regulars [{name, unit, qty|null}]
 * judge(line) → null (start ticked) | "IN THE KITCHEN" | "ON THE LIST" — why a line starts unticked
 * onAdd(lines)            put the ticked lines on this week's list
 * onUpsert(line) / onRemove(key)   edit the standing list
 */
export default function RegularsSheet({ items, judge = () => null, onAdd, onUpsert, onRemove, onClose }) {
  // reasons are read once on open (and for each line added here), so a tick
  // you change by hand is never overruled by a later re-render
  const [why, setWhy] = useState(() => {
    const w = {};
    for (const it of items || []) { const r = judge(it); if (r) w[regularKey(it)] = r; }
    return w;
  });
  const [ticked, setTicked] = useState(() => new Set((items || []).map(regularKey).filter(k => !why[k])));
  const [editing, setEditing] = useState(() => !(items || []).length); // empty list opens straight in edit
  const [txt, setTxt] = useState("");
  const [amt, setAmt] = useState({}); // key → amount being typed in edit mode
  const parsed = useMemo(() => parseBulkList(txt), [txt]);

  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const list = items || [];
  const count = list.filter(it => ticked.has(regularKey(it))).length;

  function toggle(key) {
    setTicked(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  }
  function addNew(e) {
    e.preventDefault();
    if (!parsed.length) return;
    for (const l of parsed) onUpsert(l);
    // a line added here starts ticked unless the kitchen or the week already has it
    const w = {};
    for (const l of parsed) { const r = judge(l); if (r) w[regularKey(l)] = r; }
    setWhy(prev => ({ ...prev, ...w }));
    setTicked(prev => { const n = new Set(prev); for (const l of parsed) { const k = regularKey(l); w[k] ? n.delete(k) : n.add(k); } return n; });
    setTxt("");
  }
  function commitAmt(it) {
    const key = regularKey(it);
    if (!(key in amt)) return;
    const raw = String(amt[key]).trim().replace(",", ".");
    const n = Number(raw);
    onUpsert({ ...it, qty: raw === "" || !Number.isFinite(n) || n <= 0 ? null : n });
    setAmt(a => { const c = { ...a }; delete c[key]; return c; });
  }
  function submit() {
    const lines = list.filter(it => ticked.has(regularKey(it))).map(it => ({ name: it.name, unit: it.unit, qty: it.qty }));
    if (lines.length) onAdd(lines);
  }

  const field = { minHeight: 44, borderRadius: R_SM, border: `2px solid ${LINE}`, background: "#fff", color: INK,
    fontFamily: F_ROUND, fontSize: 16, fontWeight: 700, padding: "8px 12px", minWidth: 0 }; // 16 px: no iOS auto-zoom
  const pillBtn = (on) => ({ background: "#fff", border: `2px solid ${LINE}`, borderRadius: R_PILL, color: on ? ACCENT_DP : INK_SOFT,
    fontSize: 13, fontWeight: 800, minHeight: 40, padding: "8px 14px" });

  return (
    <div onClick={onClose} className="kg-ich-overlay" style={{ position: "absolute", inset: 0, zIndex: 87, background: "rgba(75,59,66,.42)",
      display: "flex", alignItems: "flex-end", justifyContent: "center", animation: "ichFade .18s ease" }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Regulars" className="kg-ich-sheet"
        style={{ width: "100%", maxWidth: 640, maxHeight: "94%", background: CARD,
          borderRadius: `${R_LG}px ${R_LG}px 0 0`, overflow: "hidden", display: "flex", flexDirection: "column",
          animation: "ichSheet .22s ease", boxShadow: "0 -18px 60px rgba(150,110,80,.38)", fontFamily: F_ROUND, color: INK }}>
        <div style={{ position: "relative", padding: "10px 20px 14px", background: `linear-gradient(150deg, ${MATCHA}, ${MATCHA_DP})`, color: "#fff" }}>
          <div aria-hidden="true" className="kg-ich-grab" style={{ width: 44, height: 5, borderRadius: 3, background: "rgba(255,255,255,.45)", margin: "0 auto 10px" }} />
          <CloseButton onClick={onClose} />
          <div style={{ fontFamily: F_DISPLAY, fontSize: 18, fontWeight: 800, paddingRight: 44 }}><I n="repeat" />Regulars</div>
          <div style={{ fontSize: 13, opacity: .95, marginTop: 2 }}>
            {editing ? "The things you buy most weeks. Set an amount, or leave it blank for \"some\"."
              : "Tick what you need this time — the rest stays here for next week."}
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "14px 16px 20px" }}>
          {list.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {!editing && <>
                <button type="button" className="kg-ich-btn" style={pillBtn(true)} onClick={() => setTicked(new Set(list.map(regularKey)))}>All</button>
                <button type="button" className="kg-ich-btn" style={pillBtn(false)} onClick={() => setTicked(new Set())}>None</button>
              </>}
              <button type="button" className="kg-ich-btn" style={{ ...pillBtn(editing), marginLeft: "auto" }}
                onClick={() => setEditing(e => !e)}>
                <I n={editing ? "check" : "edit"} />{editing ? "Done editing" : "Edit list"}
              </button>
            </div>
          )}

          {list.length === 0 && (
            <div style={{ fontSize: 14, fontWeight: 700, color: INK_SOFT, lineHeight: 1.6, padding: "6px 2px" }}>
              No regulars yet. Add the things you pick up every week — one at a time ("2 l melk") or paste a whole list.
            </div>
          )}

          {list.map(it => {
            const key = regularKey(it);
            const on = ticked.has(key);
            const base = toBase(it.qty, it.unit); // fmtAmount reads base units (2 l → 2000 ml → "2 l")
            const amount = fmtAmount(base.qty, base.unit) || "some";
            if (editing) return (
              <div key={key} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 52,
                border: `1px solid ${LINE}`, borderRadius: 14, padding: "6px 8px 6px 12px", background: "#FFFCF8" }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, overflowWrap: "anywhere" }}>{it.name}</div>
                <input value={key in amt ? amt[key] : (it.qty == null ? "" : String(it.qty))} inputMode="decimal" placeholder="some"
                  onChange={e => setAmt(a => ({ ...a, [key]: e.target.value }))} onBlur={() => commitAmt(it)}
                  onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  aria-label={`amount of ${it.name}`} style={{ ...field, width: 78, flexShrink: 0, textAlign: "center" }} />
                <span style={{ flexShrink: 0, minWidth: 30, fontSize: 13, fontWeight: 700, color: INK_SOFT }}>{it.unit}</span>
                <button type="button" className="kg-ich-btn" onClick={() => onRemove(key)} aria-label={`Remove ${it.name} from regulars`}
                  style={{ flexShrink: 0, width: 40, height: 40, borderRadius: "50%", border: "none", background: "#FFF0F3",
                    color: SAKURA_DP, display: "grid", placeItems: "center", padding: 0 }}>
                  <Icon name="trash" size={18} stroke={2} />
                </button>
              </div>
            );
            return (
              <button key={key} type="button" className="kg-ich-btn" onClick={() => toggle(key)} aria-pressed={on}
                style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 52, width: "100%", textAlign: "left",
                  border: `${on ? 2 : 1}px solid ${on ? MATCHA : LINE}`, borderRadius: 14, padding: "8px 12px",
                  background: on ? "#F1FAF3" : "#FFFCF8", color: INK, fontFamily: F_ROUND }}>
                <span aria-hidden="true" style={{ width: 26, height: 26, flexShrink: 0, borderRadius: 8, display: "grid", placeItems: "center",
                  background: on ? MATCHA_DP : "#fff", border: on ? "none" : `2px solid ${LINE}`, color: "#fff" }}>
                  {on && <Icon name="check" size={16} stroke={2.6} />}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 700, lineHeight: 1.35, overflowWrap: "anywhere" }}>{it.name}</span>
                  {!on && why[key] && <span style={{ display: "inline-block", marginTop: 3, fontSize: 9, fontWeight: 800, letterSpacing: "0.08em",
                    color: ACCENT_DP, background: "#E8F6EC", borderRadius: R_PILL, padding: "2px 6px" }}>{why[key]}</span>}
                </span>
                <span style={{ flexShrink: 0, fontSize: 13, fontWeight: 700, color: INK_SOFT }}>{amount}</span>
              </button>
            );
          })}

          {(editing || list.length === 0) && (
            <form onSubmit={addNew} style={{ display: "flex", gap: 6, marginTop: 4 }}>
              <input value={txt} onChange={e => setTxt(e.target.value)} placeholder="Add a regular — e.g. 2 l melk, koffie"
                aria-label="New regular" style={{ ...field, flex: 1 }} />
              <button type="submit" disabled={!parsed.length} className="kg-ich-btn" aria-label="Add to regulars"
                style={{ flexShrink: 0, minHeight: 44, borderRadius: R_PILL, border: "none", padding: "8px 16px",
                  background: parsed.length ? MATCHA_DP : "#DFD3C8", color: "#fff", fontSize: 14, fontWeight: 800 }}>
                <I n="plus" />{parsed.length > 1 ? `Add ${parsed.length}` : "Add"}
              </button>
            </form>
          )}

          {!editing && list.length > 0 && (
            <button type="button" onClick={submit} disabled={!count} className="kg-ich-btn"
              style={{ width: "100%", marginTop: 6, background: count ? `linear-gradient(150deg, ${MATCHA}, ${MATCHA_DP})` : "#DFD3C8",
                border: "none", borderRadius: R_PILL, color: "#fff", fontSize: 14.5, fontWeight: 800, minHeight: 48, padding: "12px 20px",
                boxShadow: count ? "0 8px 18px rgba(95,174,119,.34)" : "none" }}>
              <I n="basket" />{count ? `Add ${count} to the list` : "Nothing ticked"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
