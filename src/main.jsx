import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import IchikawaSurface from "./IchikawaSurface.jsx";
createRoot(document.getElementById("root")).render(
  <StrictMode><IchikawaSurface /></StrictMode>
);
// Pinch-zoom is allowed (an accessibility need — the old gesture lock is gone, 02DEC26). iOS only
// auto-zooms on a focused field under 16px, and every field in the app is 16px, so nothing jumps.

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
