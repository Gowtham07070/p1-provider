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
