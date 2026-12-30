/**
 * How the partner app describes a lead invitation (a customer request Keystone offers to a partner for a limited time). Kept free of
 * React Native so it can be unit tested.
 */

const CLOSED = ['DECLINED', 'QUOTED', 'EXPIRED', 'CLOSED'];

/** "Thu 17 Dec", or "Sun 24 Jan 2027" with the year. */
const day = (at, withYear) => {
  const part = options => at.toLocaleDateString('en-IN', options);
  return [part({ weekday: 'short' }), part({ day: 'numeric' }), part({ month: 'short' }), withYear ? part({ year: 'numeric' }) : null].filter(Boolean).join(' ');
};

/** Can the partner still answer it? Not once it is closed, or once its reply time has run out. */
export function isOpenInvite(item, now = Date.now()) {
  return !!item && !CLOSED.includes(item.status) && Date.parse(item.expiresAt ?? '') > now;
}

/** The invitation's status as a partner reads it, with the tag colour. An unanswered invitation past its time reads "Expired". */
const STATUS = {
  INVITED: ['New', 'brand'], VIEWED: ['Not answered yet', 'neutral'], INTERESTED: ['You’re interested', 'ok'],
  CLARIFICATION_REQUESTED: ['Question sent', 'warn'], DECLINED: ['Declined', 'neutral'], QUOTED: ['Quote sent', 'ok'],
  EXPIRED: ['Expired', 'neutral'], CLOSED: ['Closed', 'neutral'],
};
export function inviteStatus(item, now = Date.now()) {
  if (!CLOSED.includes(item?.status) && !(Date.parse(item?.expiresAt ?? '') > now)) return STATUS.EXPIRED;
  return STATUS[item?.status] ?? [String(item?.status ?? '').replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) || 'Unknown', 'neutral'];
}

/** Time left to reply, short ("45 min left", "5 h left", "2 days left"), red under 3 hours and amber under a day. */
export function timeLeft(expiresAt, now = Date.now()) {
  const ms = Date.parse(expiresAt ?? '') - now;
  if (!(ms > 0)) return { label: 'Time’s up', tone: 'neutral' };
  const minutes = Math.floor(ms / 60_000), hours = Math.floor(ms / 3_600_000), days = Math.floor(ms / 86_400_000);
  const label = hours < 1 ? `${Math.max(1, minutes)} min left` : hours < 48 ? `${hours} h left` : `${days} days left`;
  return { label, tone: hours < 3 ? 'bad' : hours < 24 ? 'warn' : 'brand' };
}

/** The reply deadline in words: "3:30 pm, Thu 17 Dec". */
export function deadline(expiresAt) {
  const at = new Date(expiresAt ?? '');
  if (Number.isNaN(at.getTime())) return '';
  return `${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}, ${day(at, false)}`;
}

const text = (snapshot, key) => (typeof snapshot?.[key] === 'string' && snapshot[key].trim() ? snapshot[key].trim() : '');

/** "WEDDING" or "birthday_party" → "Wedding", "Birthday party". */
/**
 * An event manager lead for a whole event: the customer posted several services together and offered them to event managers first.
 * Its services, each with its budget in words and the customer's notes; empty for any other lead.
 */
export function eventServices(snapshot) {
  if (snapshot?.groupRole !== 'MANAGER' || !Array.isArray(snapshot.bundle)) return [];
  const rupees = n => (Number.isFinite(Number(n)) && Number(n) > 0 ? `₹${Number(n).toLocaleString('en-IN')}` : '');
  return snapshot.bundle.filter(item => item && typeof item.title === 'string').map(item => {
    const [min, max] = [rupees(item.budgetMin), rupees(item.budgetMax)];
    return { title: item.title, budget: min && max ? `${min} – ${max}` : max ? `Up to ${max}` : min ? `From ${min}` : '', notes: typeof item.notes === 'string' ? item.notes.trim() : '' };
  });
}
export const isFullEvent = snapshot => eventServices(snapshot).length > 0;

export function inviteTitle(snapshot) {
  const services = eventServices(snapshot).length;
  if (services) return `Whole event · ${services === 1 ? '1 service' : `${services} services`}`;
  const raw = text(snapshot, 'eventType');
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase().replaceAll('_', ' ') : 'Event request';
}

/** Where: "Indiranagar, Bengaluru", or what part of it is known. */
export function inviteWhere(snapshot) {
  return [text(snapshot, 'locality'), text(snapshot, 'city')].filter(Boolean).join(', ');
}

/** When: the date ("Sat, 24 Jan 2027") and, if given, the time ("18:00 – 22:00"). */
export function inviteWhen(snapshot) {
  const raw = snapshot?.eventDate;
  const at = raw ? new Date(raw) : null;
  const date = at && !Number.isNaN(at.getTime()) ? day(at, true) : '';
  const [start, end] = [text(snapshot, 'startTime'), text(snapshot, 'endTime')];
  return { date, time: start && end ? `${start} – ${end}` : start ? `From ${start}` : '' };
}

/** "300 guests", or empty when unknown. */
export function inviteGuests(snapshot) {
  const n = Number(snapshot?.guestCount);
  return Number.isFinite(n) && n > 0 ? `${n.toLocaleString('en-IN')} ${n === 1 ? 'guest' : 'guests'}` : '';
}

/** The customer's budget: "₹50,000 – ₹80,000", "Up to ₹80,000" or "From ₹50,000"; empty when not given. */
export function inviteBudget(snapshot) {
  const money = value => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '';
    const code = text(snapshot, 'currency') || 'INR';
    return code === 'INR' ? `₹${n.toLocaleString('en-IN')}` : `${code} ${n.toLocaleString('en-IN')}`;
  };
  const [low, high] = [money(snapshot?.budgetMin), money(snapshot?.budgetMax)];
  if (low && high) return low === high ? low : `${low} – ${high}`;
  return high ? `Up to ${high}` : low ? `From ${low}` : '';
}

/** Newest invitation first, open or past, so one that just arrived is at the top. `open` is kept for callers; the order is the same. */
export function sortInvites(items, _open) {
  const at = item => Date.parse(item?.createdAt ?? '') || Date.parse(item?.expiresAt ?? '') || 0;
  return [...(items ?? [])].sort((a, b) => at(b) - at(a));
}

/**
 * "Priority · ₹1,000" when the customer marked the request Priority with a boost (the amount, in rupees with Indian grouping), else ''.
 * Keystone sends it with every lead, read when the lead is read, so a boost added after the invitation shows too.
 */
export function invitePriority(invite) {
  const paise = Number(invite?.boostPaise);
  if (!Number.isFinite(paise) || paise <= 0) return '';
  return `Priority · ₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}
