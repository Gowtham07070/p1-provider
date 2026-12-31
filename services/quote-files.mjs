/**
 * A PDF the partner picked in a chat (Document, then "Send as a quote"), handed to the quote form. The form's route carries only a one-time
 * key, never the file's path: a link that opens the form (from a notification, say) can't make it upload a file it names, only one picked in
 * this session. Kept in memory only, the last few. Kept free of React Native so it can be unit tested.
 */
import { documentProblem } from './chat-media.mjs';

const KEEP = 4;
const held = new Map();
let made = 0;

/** Holds a picked PDF for the quote form and returns its key; null for anything that is not a PDF the chat could send (at most 10 MB). */
export function holdQuoteFile(file) {
  if (!file || typeof file.uri !== 'string' || !file.uri || typeof file.name !== 'string' || !file.name.trim() || documentProblem(file)) return null;
  made += 1;
  const key = `pdf-${Date.now().toString(36)}-${made.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const size = Number(file.size);
  held.set(key, { uri: file.uri, name: file.name.trim(), size: Number.isFinite(size) && size > 0 ? size : null, mimeType: 'application/pdf' });
  // Only the newest few: one handed to a form that never opened is let go in time.
  while (held.size > KEEP) held.delete(held.keys().next().value);
  return key;
}

/** The PDF held under `key`, or null (none, or let go). Reading it does not let it go, so the form can be drawn again. */
export function heldQuoteFile(key) {
  return typeof key === 'string' && key ? held.get(key) ?? null : null;
}

/** Lets the PDF go once the form is done with it. */
export function releaseQuoteFile(key) {
  if (typeof key === 'string') held.delete(key);
}
