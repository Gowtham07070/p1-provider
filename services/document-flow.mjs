/**
 * Pure rules for sending a file to Keystone from the partner app: which purpose and document type a screen was opened for,
 * how long to wait for the security scan, and what each file state means. Kept free of React Native so it can be unit tested.
 */

export const VERIFICATION_DOCUMENT_TYPES = Object.freeze(['BUSINESS_REGISTRATION', 'GST_CERTIFICATE', 'OTHER']);

const LABELS = Object.freeze({
  BUSINESS_REGISTRATION: 'Business registration',
  GST_CERTIFICATE: 'GST certificate',
  OTHER: 'Other document',
});

/** The waits between status checks while Keystone scans a file: about half a minute in all. */
export const SCAN_WAIT_DELAYS_MS = Object.freeze([1000, 2000, 3000, 5000, 8000, 13000]);

export function documentTypeLabel(type) {
  if (typeof type !== 'string' || !type.trim()) return 'Document';
  const known = LABELS[type];
  if (known) return known;
  const words = type.trim().toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function single(value) {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Reads the route parameters a screen was opened with. Only known values are accepted, so a mistyped link opens the screen
 * with nothing chosen rather than with the wrong purpose.
 */
export function uploadIntent(params) {
  const purpose = single(params?.purpose);
  const type = single(params?.documentType);
  const context = purpose === 'verification' ? 'VERIFICATION_DOCUMENT' : purpose === 'portfolio' ? 'VENDOR_PORTFOLIO' : null;
  const documentType = context === 'VERIFICATION_DOCUMENT' && VERIFICATION_DOCUMENT_TYPES.includes(type) ? type : null;
  return { context, documentType, replacing: Boolean(documentType) };
}

/** What to do next for a file in a given state while waiting for the scan. */
export function scanStep(state) {
  switch (state) {
    case 'AVAILABLE': return 'ready';
    case 'QUARANTINED': return 'scan';
    case 'UPLOADING':
    case 'SCANNING': return 'wait';
    default: return 'failed';
  }
}

/** A message for a file Keystone will not accept, or null when the file can still be used. */
export function fileProblem(state) {
  if (state === 'REJECTED') return 'Keystone did not accept this file. Choose another file and try again.';
  if (state === 'DELETED') return 'This file was removed. Choose the file again.';
  if (scanStep(state) === 'failed') return 'Keystone returned an unknown file state. Choose the file again.';
  return null;
}

/** The verification record that already holds this file, if the earlier submit reached Keystone. */
export function findSubmission(records, mediaId) {
  if (!Array.isArray(records) || typeof mediaId !== 'string' || !mediaId) return null;
  return records.find(row => row && typeof row.id === 'string' && row.mediaId === mediaId) ?? null;
}

/** Why the send button is not available yet, or null when everything needed has been chosen. */
export function sendProblem({ context, documentType, title, file }) {
  if (!context) return 'Choose whether this is a portfolio photo or a verification document.';
  if (context === 'VERIFICATION_DOCUMENT' && !VERIFICATION_DOCUMENT_TYPES.includes(documentType)) return 'Choose the document type.';
  if (context === 'VENDOR_PORTFOLIO' && (typeof title !== 'string' || title.trim().length < 3)) return 'Enter a portfolio title of at least three characters.';
  if (!file) return 'Choose a file.';
  return null;
}

/** The most portfolio photos chosen and sent in one go. Each is uploaded, scanned and submitted in turn. */
export const MAX_PORTFOLIO_BATCH = 10;

const PHOTO_TYPES = Object.freeze({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' });

/**
 * Turns the photo picker's results into files to send. The picker does not always give a file name or type (Android often leaves
 * them out), so they are taken from the file's own path when missing. Videos and entries without a path are skipped.
 */
export function photoFiles(assets) {
  const out = [];
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (!asset || typeof asset.uri !== 'string' || !asset.uri) continue;
    if (asset.type && asset.type !== 'image') continue;
    const fromPath = decodeURIComponent(asset.uri.split(/[?#]/)[0].split('/').pop() || '');
    const name = (typeof asset.fileName === 'string' && asset.fileName.trim()) || fromPath || 'photo.jpg';
    const extension = (name.includes('.') ? name.split('.').pop() : fromPath.split('.').pop() || '').toLowerCase();
    const mimeType = (typeof asset.mimeType === 'string' && asset.mimeType) || PHOTO_TYPES[extension] || null;
    out.push({ uri: asset.uri, name, size: Number.isSafeInteger(asset.fileSize) ? asset.fileSize : null, mimeType });
  }
  return out;
}

/**
 * Adds newly picked files to those already chosen: a file picked twice (same name and size) is kept once, and the list stops at `max`.
 * Returns the merged list and how many picked files were left out because the list was full.
 */
export function mergePicked(existing, picked, max = MAX_PORTFOLIO_BATCH) {
  const out = Array.isArray(existing) ? [...existing] : [];
  const seen = new Set(out.map(file => `${file.name}|${file.size ?? ''}`));
  let dropped = 0;
  for (const file of Array.isArray(picked) ? picked : []) {
    if (!file || typeof file.uri !== 'string' || !file.uri || typeof file.name !== 'string' || !file.name) continue;
    const key = `${file.name}|${file.size ?? ''}`;
    if (seen.has(key)) continue;
    if (out.length >= max) { dropped += 1; continue; }
    seen.add(key); out.push(file);
  }
  return { files: out, dropped };
}

/** The title each portfolio photo is saved with: the title as typed for one photo, numbered ("Wedding stage 2") when several are sent together. */
export function portfolioItemTitle(base, index, count) {
  const title = typeof base === 'string' ? base.trim() : '';
  if (!(count > 1)) return title.slice(0, 140);
  const suffix = ` ${index + 1}`;
  return title.slice(0, 140 - suffix.length).trimEnd() + suffix;
}

/** The most verification documents chosen and sent in one go. Each is uploaded, scanned and submitted in turn. */
export const MAX_DOCUMENT_BATCH = 5;

/** File types Keystone accepts as verification documents, for the file picker. */
export const DOCUMENT_PICKER_TYPES = Object.freeze(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

/** The key a chosen file is known by, the same one mergePicked uses to drop a file picked twice. */
export function pickedKey(file) {
  return `${file?.name ?? ''}|${file?.size ?? ''}`;
}

/**
 * Why a set of verification documents can't be sent yet, or null when it can: at least one file, and each file's document type chosen.
 * `types` maps pickedKey(file) to the chosen type.
 */
export function documentsProblem(files, types) {
  const list = Array.isArray(files) ? files : [];
  if (!list.length) return 'Choose a document.';
  const missing = list.filter(file => !VERIFICATION_DOCUMENT_TYPES.includes(types?.[pickedKey(file)]));
  if (!missing.length) return null;
  if (list.length === 1) return 'Choose what this document is.';
  return missing.length === 1 ? `Choose what ${missing[0].name} is.` : `Choose what each document is (${missing.length} left).`;
}
