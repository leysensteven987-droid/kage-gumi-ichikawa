// Ichikawa 市川 — photo → shopping list.
//
// Turns a photographed shopping list (a handwritten note, a screenshot of a
// note/WhatsApp list, a whiteboard) into a flat list of items in the same shape
// the shopping-list extras use ({ name, unit, qty|null }), so the result feeds
// straight into the quick-list merge (src/lib/shopping.js addShoppingLine).
//
// Like engine/photo-to-recipe.mjs this DOES call an LLM (Claude, vision), so it
// needs credentials and costs money per scan. Nothing calls it implicitly: the
// server only runs it when the user presses the scan button.

import Anthropic from '@anthropic-ai/sdk';
import { hasCredentials, VISION_MIME, MODEL } from './photo-to-recipe.mjs';

const MAX_TOKENS = 8000; // room for a long list, still non-streaming-safe

// Nullable field, spelled the way the structured-outputs schema validator accepts
// (a `type: [..., "null"]` union is not in the supported subset; `anyOf` is).
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });

// The shape Claude must answer in. Constrained server-side, so the response is
// always parseable JSON in exactly this form.
const LIST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['isList', 'items'],
  properties: {
    // The one escape hatch: a photo of a cat is not a shopping list, and the
    // model saying so is far better than it inventing plausible groceries.
    isList: { type: 'boolean' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'qty', 'unit'],
        properties: {
          name: { type: 'string' },
          qty: nullable({ type: 'number' }),
          unit: nullable({ type: 'string' }),
        },
      },
    },
  },
};

const SYSTEM = `You read a photographed shopping list and transcribe it.

Transcribe every line on the page into an item. Do not invent items that are not
there, and do not "improve" the list. Keep each item in the language it is
written in — do not translate it.

Field notes:
- One item per line on the page. Split a leading amount off into qty (a number)
  and unit (g, ml, kg, stuk, pak, fles…), leaving the rest in name. When a line
  has no clear amount, use null for qty and unit and keep the line whole in name.
- Convert fractions (½ → 0.5) and use the lower number of a range.
- A checkbox, bullet or other list marker is not part of the item — drop it.
- Fold a multiplier into qty when it is one ("2× kipfilet" → qty 2, unit null,
  name "kipfilet").
- Set isList to false when the image is not a shopping list at all; in that case
  leave items empty.`;

// Ask Claude to read the image. Mirrors photo-to-recipe.mjs askClaude, including
// the server-side fallback betas (a transcription task, not deep reasoning).
async function askClaude(client, image) {
  const body = {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: SYSTEM,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: LIST_SCHEMA } },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: image.mime, data: image.base64 } },
      { type: 'text', text: 'Transcribe the shopping list on this image.' },
    ] }],
  };

  try {
    return await client.beta.messages.create({
      ...body,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
  } catch (err) {
    const msg = String(err?.message || '');
    if (!/fallback|beta/i.test(msg)) throw err;
    return client.messages.create(body);
  }
}

// Pull the model's JSON out of the response, refusing loudly rather than
// half-parsing: a truncated or declined answer is not a list.
function readExtraction(res) {
  if (res.stop_reason === 'refusal') throw new Error('__refused__');
  if (res.stop_reason === 'max_tokens') throw new Error('__truncated__');
  const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!text.trim()) throw new Error('__empty__');
  return JSON.parse(text);
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Read one photographed list, return [{ name, unit, qty|null }]. Throws with a
 * sentinel message the server maps to a human sentence:
 *   __no_key__     no credentials configured on this host
 *   __unreadable__ the image is in a format the vision API can't read (HEIC)
 *   __not_list__   the image isn't a shopping list
 *   __refused__ / __truncated__ / __empty__  the model couldn't answer
 */
export async function scanShoppingList(image) {
  if (!image) throw new Error('__empty__');
  if (!hasCredentials()) throw new Error('__no_key__');
  if (!VISION_MIME.has(image.mime)) throw new Error('__unreadable__');

  const client = new Anthropic();
  const extracted = readExtraction(await askClaude(client, image));
  if (extracted?.isList === false) throw new Error('__not_list__');

  const items = (Array.isArray(extracted?.items) ? extracted.items : [])
    .map((it) => ({ name: str(it?.name), unit: str(it?.unit), qty: num(it?.qty) }))
    .filter((it) => it.name);
  if (!items.length) throw new Error('__not_list__');
  return items;
}
