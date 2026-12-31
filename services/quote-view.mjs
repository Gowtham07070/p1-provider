/**
 * How the Quotes screen sorts and describes the partner's quotations. Kept free of React Native so it can be unit tested.
 */

/** Stages a partner thinks in: drafts to finish, quotes with the customer, quotes the customer approved, and quotes that ended. */
export const QUOTE_STAGES = [
  ['DRAFT', 'Drafts', ['DRAFT']],
  ['SENT', 'Sent', ['SENT', 'VIEWED']],
  ['ACCEPTED', 'Approved', ['SELECTED']],
  ['CLOSED', 'Closed', ['REJECTED', 'EXPIRED', 'SUPERSEDED', 'WITHDRAWN']],
];
export function quoteStage(status) {
  return QUOTE_STAGES.find(([, , statuses]) => statuses.includes(status))?.[0] ?? 'SENT';
}
export const QUOTE_FILTERS = [['ALL', 'All'], ...QUOTE_STAGES.map(([key, label]) => [key, label])];

/**
 * The status as a partner reads it, with the tag colour. The customer approves or declines a quote (as on its card in the chat).
 * SUPERSEDED: the customer approved another vendor's quote for the same request (a newer version of a quote keeps its status).
 */
const STATUS = {
  DRAFT: ['Draft, not sent', 'warn'], SENT: ['Sent', 'brand'], VIEWED: ['Seen by customer', 'brand'], SELECTED: ['Approved', 'ok'],
  REJECTED: ['Declined', 'neutral'], EXPIRED: ['Expired', 'neutral'], SUPERSEDED: ['Another quote chosen', 'neutral'], WITHDRAWN: ['Withdrawn', 'neutral'],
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
  // The day the partner picked is the date part (sent as that day's 23:59:59 UTC). Read it as written: converted to Indian time it would
  // land on the next day ("Valid until 31 Dec" for a quote picked to 30 Dec).
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(row?.validUntil));
  const day = (m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return at.getTime() < now ? `Valid until ${day} (passed)` : `Valid until ${day}`;
}

/** Does a quote match the search text (event, customer, place or status)? */
export function quoteMatches(row, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  return [row?.label, row?.customer, row?.place, quoteStatus(row?.status)[0]].some(value => typeof value === 'string' && value.toLowerCase().includes(q));
}

/**
 * A sent quote's payment plan as lines, in rupees: what the customer pays when booking, then the rest and when it is due (in
 * Keystone's time zone). Null when the quote has no structured plan (quotes sent before plans existed).
 */
export function quotePlanRows(policy) {
  const advance = Number(policy?.advanceAmountPaise), total = Number(policy?.totalPaise);
  if (!(advance > 0) || !(total > 0) || advance > total) return null;
  const rows = [{ label: 'When the customer books', amount: advance / 100 }];
  if (total > advance) {
    const balance = Array.isArray(policy.milestones) ? policy.milestones.find(milestone => milestone?.key === 'REMAINING_BALANCE') : null;
    const due = balance?.dueAt ? new Date(balance.dueAt) : null;
    const day = due && !Number.isNaN(due.getTime())
      ? due.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '';
    rows.push({ label: day ? `By ${day}` : 'The rest, before the event', amount: (total - advance) / 100 });
  }
  return rows;
}
