// Boot a real Ichikawa server on a free port against a throwaway data folder.
// ANTHROPIC_* are emptied so no test can ever reach Claude (and .env can't refill them:
// its loader only fills vars that are absent).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function boot(extraEnv = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "ichikawa-test-"));
  const proc = spawn(process.execPath, [path.join(ROOT, "server", "index.js")], {
    env: { ...process.env, ICHIKAWA_DATA_DIR: dir, ICHIKAWA_PORT: "0", LOCK_PASSPHRASE: "",
      LOCK_SESSION_SECRET: "", ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", ICHIKAWA_OCR: "off", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const base = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server did not start")), 15000);
    let buf = "";
    proc.stdout.on("data", (d) => {
      buf += d;
      const m = buf.match(/localhost:(\d{2,5})\b/);
      if (m) { clearTimeout(t); resolve(`http://127.0.0.1:${m[1]}`); }
    });
    proc.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, redirect: "manual",
      headers: { "Content-Type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, text, headers: res.headers };
  };
  const stop = () => { proc.kill(); try { rmSync(dir, { recursive: true, force: true }); } catch {} };
  return { base, dir, call, stop };
}
