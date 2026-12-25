/**
 * How the Quotes screen sorts and describes the partner's quotations. Kept free of React Native so it can be unit tested.
 */

/** Stages a partner thinks in: drafts to finish, quotes with the customer, quotes accepted, and quotes that ended. */
export const QUOTE_STAGES = [
  ['DRAFT', 'Drafts', ['DRAFT']],
  ['SENT', 'Sent', ['SENT', 'VIEWED']],
  ['ACCEPTED', 'Accepted', ['SELECTED']],
  ['CLOSED', 'Closed', ['REJECTED', 'EXPIRED', 'SUPERSEDED', 'WITHDRAWN']],
];
export function quoteStage(status) {
  return QUOTE_STAGES.find(([, , statuses]) => statuses.includes(status))?.[0] ?? 'SENT';
}
export const QUOTE_FILTERS = [['ALL', 'All'], ...QUOTE_STAGES.map(([key, label]) => [key, label])];

/** The status as a partner reads it, with the tag colour. */
const STATUS = {
  DRAFT: ['Draft, not sent', 'warn'], SENT: ['Sent', 'brand'], VIEWED: ['Seen by customer', 'brand'], SELECTED: ['Accepted', 'ok'],
  REJECTED: ['Declined', 'neutral'], EXPIRED: ['Expired', 'neutral'], SUPERSEDED: ['Replaced by a newer version', 'neutral'], WITHDRAWN: ['Withdrawn', 'neutral'],
};
export function quoteStatus(status) {
  return STATUS[status] ?? [String(status ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) || 'Unknown', 'neutral'];
}

/** How many quotes sit in each filter. */
export function quoteCounts(rows) {
  const counts = Object.fromEntries(QUOTE_FILTERS.map(([key]) => [key, 0]));
  for (const row of rows ?? []) { counts.ALL += 1; counts[quoteStage(row?.status)] += 1; }
  return counts;
}

/** Quotes split into stage sections in stage order, newest first within each, leaving out empty ones. */
export function quoteSections(rows) {
  const at = row => row?.updatedAt || row?.createdAt || '';
  return QUOTE_STAGES.map(([key, label]) => ({
    key, label, rows: (rows ?? []).filter(row => quoteStage(row?.status) === key).sort((a, b) => at(b).localeCompare(at(a))),
  })).filter(section => section.rows.length);
}

/** "Valid until 12 Jan" (or "Expired 3 Jan" once past), for an open quote; empty for drafts without a date. */
export function quoteValidity(row, now = Date.now()) {
  const at = new Date(row?.validUntil ?? '');
  if (Number.isNaN(at.getTime())) return '';
  const day = at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return at.getTime() < now ? `Valid until ${day} (passed)` : `Valid until ${day}`;
}

/** Does a quote match the search text (event, customer, place or status)? */
export function quoteMatches(row, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  return [row?.label, row?.customer, row?.place, quoteStatus(row?.status)[0]].some(value => typeof value === 'string' && value.toLowerCase().includes(q));
}
