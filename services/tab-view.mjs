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

/** The filter chips on the Leads tab, in order. */
export const LEAD_FILTERS = [
  ['ALL', 'All'], ['NEW', 'New'], ['QUOTATION_PENDING', 'Quote pending'], ['QUALIFIED', 'Qualified'], ['PROVIDER_MATCHING', 'Matching'],
  ['ASSIGNED', 'Assigned'], ['CONVERTED', 'Booked'], ['CLOSED', 'Closed'],
];

/** One line about a lead: who, where, when. */
export function leadSummary(item) {
  const when = item?.eventDate ? new Date(item.eventDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  return [item?.customer?.name, [item?.locality, item?.city].filter(Boolean).join(', ') || null, when].filter(Boolean).join(' · ');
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
  BOOKING_DIRECT: 'Booking', EVENT_COORDINATION: 'Event team', CUSTOMER_SUPPORT: 'Keystone support', CUSTOMER_ADMIN: 'Keystone support',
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
