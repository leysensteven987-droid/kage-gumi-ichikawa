// Ichikawa 市川 — free OCR fallback for a photographed shopping list.
//
// Tesseract.js, run in the Node server: keyless, local, nothing leaves the box.
// It fetches the Dutch + English traineddata once from its default CDN and
// caches it, so "scan a list" keeps working with no Anthropic key / API account.
// Quality is below Claude's vision, so the client still shows the raw text for
// review before anything is added (the same edit-then-parse flow as a paste).
//
// tesseract.js is imported LAZILY (inside the call) so the service boots and
// serves without loading the WASM core until a scan actually happens, and a
// failed import can never take the server down.

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const LANG = 'nld+eng';  // Dutch lists, English brand names
const FALLBACK_LANG = 'eng';
// tesseract.js writes its traineddata to `${cachePath || '.'}` — pointing it at
// the OS temp dir keeps the repo root clean. The dir must already exist:
// tesseract's cache write is a plain fs.writeFile, no mkdir -p.
const CACHE_DIR = path.join(os.tmpdir(), 'tesseract-js-cache');

/**
 * Recognize one image, return the raw text (newline-joined, trimmed). Throws a
 * sentinel the server maps to a human sentence:
 *   __empty__     no text found on the image
 *   __ocr_down__  the OCR engine could not start (missing language data)
 */
export async function ocrShoppingList(buffer, mime) {
  if (!buffer || !buffer.length) throw new Error('__empty__');
  fs.mkdirSync(CACHE_DIR, { recursive: true });

  const { createWorker } = await import('tesseract.js');
  let worker;
  try {
    worker = await createWorker(LANG, 1, { logger: () => {}, cachePath: CACHE_DIR });
  } catch {
    // a missing Dutch traineddata (or a failed download) must not kill the scan —
    // fall back to English, which tesseract.js bundles by default.
    try {
      worker = await createWorker(FALLBACK_LANG, 1, { logger: () => {}, cachePath: CACHE_DIR });
    } catch {
      throw new Error('__ocr_down__');
    }
  }

  try {
    const { data } = await worker.recognize(buffer);
    const text = String(data?.text || '')
      .replace(/\r/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!text) throw new Error('__empty__');
    return text;
  } finally {
    worker.terminate().catch(() => {});
  }
}
