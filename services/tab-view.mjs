/**
 * How the Leads and Messages tabs describe their rows. Kept free of React Native so it can be unit tested.
 */

/** Lead (enquiry) statuses as a partner reads them, with the tag colour. */
const LEAD_STATUS = {
  NEW: ['New', 'brand'], ASSIGNED: ['Assigned', 'brand'], AWAITING_CUSTOMER: ['Waiting for customer', 'neutral'],
  QUALIFIED: ['Qualified', 'brand'], PROVIDER_MATCHING: ['Matching', 'brand'], QUOTATION_PENDING: ['Quote pending', 'warn'],
  CONVERTED: ['Booked', 'ok'], CLOSED: ['Closed', 'neutral'],
};
export function leadStatus(status) {
  return LEAD_STATUS[status] ?? [String(status ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) || 'Unknown', 'neutral'];
}

/**
 * The stages a partner sorts leads by. Each groups the server's statuses into what it means for the partner: something to do now,
 * something moving along, work won, or a lead that ended. A status the app does not know yet counts as in progress.
 */
export const LEAD_STAGES = [
  ['ACTION', 'Needs action', ['NEW', 'QUOTATION_PENDING']],
  ['ACTIVE', 'In progress', ['QUALIFIED', 'PROVIDER_MATCHING', 'ASSIGNED', 'AWAITING_CUSTOMER']],
  ['BOOKED', 'Booked', ['CONVERTED']],
  ['CLOSED', 'Closed', ['CLOSED']],
];
/** Invitation statuses that still wait on the partner's reply. */
const AWAITING_REPLY = ['INVITED', 'VIEWED', 'CLARIFICATION_REQUESTED', 'INTERESTED'];
/** The partner's invitation to this lead, when it still waits on their reply and has not run out. */
export function replyDue(invite, now = Date.now()) {
  return !!invite && AWAITING_REPLY.includes(invite.status) && Date.parse(invite.expiresAt ?? '') > now;
}
/**
 * A lead's stage. With the partner's own invitation (`invite`), a lead still waiting on their reply needs action whatever the request's
 * overall status says: a request that was just sent reads "Matching" on the server while vendors are asked, and it belongs at the top.
 */
export function leadStage(status, invite, now = Date.now()) {
  if (status !== 'CONVERTED' && status !== 'CLOSED' && replyDue(invite, now)) return 'ACTION';
  return LEAD_STAGES.find(([, , statuses]) => statuses.includes(status))?.[0] ?? 'ACTIVE';
}

/** The filter chips on the Leads tab, in order: everything, then one per stage. */
export const LEAD_FILTERS = [['ALL', 'All'], ...LEAD_STAGES.map(([key, label]) => [key, label])];

/** How many leads sit in each filter, for the counts on the chips. */
export function leadCounts(rows, inviteOf = () => undefined) {
  const counts = Object.fromEntries(LEAD_FILTERS.map(([key]) => [key, 0]));
  for (const row of rows ?? []) { counts.ALL += 1; counts[leadStage(row?.status, inviteOf(row))] += 1; }
  return counts;
}

const receivedAt = row => { const at = Date.parse(row?.createdAt ?? ''); return Number.isNaN(at) ? null : at; };
/**
 * Leads split into stage sections, in stage order, leaving out empty ones. In every section the newest request comes first, so a lead
 * that just arrived is at the top (one without a time goes last).
 */
export function leadSections(rows, inviteOf = () => undefined) {
  return LEAD_STAGES.map(([key, label]) => {
    const items = (rows ?? []).filter(row => leadStage(row?.status, inviteOf(row)) === key).sort((a, b) => {
      const [x, y] = [receivedAt(a), receivedAt(b)];
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x;
    });
    return { key, label, rows: items };
  }).filter(section => section.rows.length);
}

/** Invitation statuses the partner can still answer. */
const OPEN_INVITATION = ['INVITED', 'VIEWED', 'CLARIFICATION_REQUESTED', 'INTERESTED'];
/** The line under "Lead invitations": how many are open and how long until the first one expires. */
export function invitationSummary(invitations, now = Date.now()) {
  const open = (invitations ?? []).filter(item => OPEN_INVITATION.includes(item?.status) && Date.parse(item?.expiresAt ?? '') > now);
  if (!open.length) return { open: 0, text: 'Nothing new right now. Past invitations are here too.' };
  const hours = Math.max(0, Math.floor((Math.min(...open.map(item => Date.parse(item.expiresAt))) - now) / 3_600_000));
  const left = hours < 1 ? 'under 1 hour' : hours === 1 ? '1 hour' : hours < 48 ? `${hours} hours` : `${Math.floor(hours / 24)} days`;
  return { open: open.length, text: `${open.length === 1 ? 'Reply' : 'First reply'} due in ${left}`, urgent: hours < 12 };
}

/** One line about a lead: who, where, when. */
export function leadSummary(item) {
  const when = item?.eventDate ? new Date(item.eventDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  return [item?.customer?.name, [item?.locality, item?.city].filter(Boolean).join(', ') || null, when].filter(Boolean).join(' · ');
}

/** What a lead is: its category, else its event type in words ("BIRTHDAY_PARTY" → "Birthday party"); partners are sent the type only. */
export function leadTitle(item) {
  const category = item?.category?.name?.trim();
  if (category) return category;
  const kind = typeof item?.eventType === 'string' ? item.eventType.trim() : '';
  return kind ? kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase().replaceAll('_', ' ') : 'Event enquiry';
}

/** Who and where, for a lead row: "Customer · Locality, City". */
export function leadWho(item) {
  return [item?.customer?.name, [item?.locality, item?.city].filter(Boolean).join(', ') || null].filter(Boolean).join(' · ');
}

/** A lead's event date, short: "9 Jan", with the year only when it is not this year. Empty when there is no date. */
export function leadWhen(item, now = new Date()) {
  const at = item?.eventDate ? new Date(item.eventDate) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  return at.toLocaleDateString('en-IN', at.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Does a lead match the search text (category, customer, place, venue or requirements)? */
export function leadMatches(item, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  return [item?.category?.name, item?.customer?.name, item?.city, item?.locality, item?.venue, item?.requirements]
    .some(value => typeof value === 'string' && value.toLowerCase().includes(q));
}

/** A conversation's kind as a partner reads it. */
const CONVERSATION_KIND = {
  BOOKING_DIRECT: 'Booking', DIRECT: 'Customer', EVENT_COORDINATION: 'Event team', CUSTOMER_SUPPORT: 'Keystone support', CUSTOMER_ADMIN: 'Keystone support',
  SHARED_EVENT: 'Shared event', INQUIRY: 'Enquiry', DISPUTE: 'Dispute',
};
export function conversationKind(type) {
  return CONVERSATION_KIND[type] ?? String(type ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase());
}

/** When a conversation last moved: the time today, "Yesterday", or a short date. */
export function conversationTime(iso, now = new Date()) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  return at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
