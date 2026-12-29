/**
 * The calendar behind the date field (ui/DateField.tsx), kept free of React Native so it can be unit tested.
 *
 * Days are YYYY-MM-DD in the phone's own calendar. They are never converted through UTC, so a picked day stays the day that was picked.
 * Months are 0–11, as in Date. Weeks start on Sunday. `min` and `max` are inclusive YYYY-MM-DD bounds; a missing one means no bound.
 */

export const WEEKDAYS = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = n => String(n).padStart(2, '0');

/** YYYY-MM-DD for a year, month (0–11) and day of the month. */
export const isoDay = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`;

/** A YYYY-MM-DD day as { year, month (0–11), day }, or null when it is not a real day. */
export function parseDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const at = new Date(year, month, day);
  return at.getFullYear() === year && at.getMonth() === month && at.getDate() === day ? { year, month, day } : null;
}

/** Today as YYYY-MM-DD. */
export const today = (now = new Date()) => isoDay(now.getFullYear(), now.getMonth(), now.getDate());

const daysIn = (year, month) => new Date(year, month + 1, 0).getDate();
/** A bound only counts when it is a real day. */
const bound = value => (parseDay(value) ? value : null);

/** 0 for Sunday to 6 for Saturday, or -1 when it is not a real day. */
export function weekdayOf(value) {
  const parts = parseDay(value);
  return parts ? new Date(parts.year, parts.month, parts.day).getDay() : -1;
}

/** Saturdays and Sundays (drawn in red). Takes a weekday number (0–6) or a YYYY-MM-DD day. */
export function isWeekend(dayOrWeekday) {
  const weekday = typeof dayOrWeekday === 'number' ? dayOrWeekday : weekdayOf(dayOrWeekday);
  return weekday === 0 || weekday === 6;
}

/** Whether a day can be picked: a real day, not before `min` and not after `max`. */
export function inRange(value, min, max) {
  if (!parseDay(value)) return false;
  const low = bound(min), high = bound(max);
  return (!low || value >= low) && (!high || value <= high);
}

/**
 * The six weeks shown for a month, Sunday first: 42 cells, so the calendar never changes height between months. Only the month's own
 * days are cells ({ day, date, weekday, weekend }); the places before its 1st and after its last day are null, never the days of the
 * months next to it.
 */
export function monthGrid(year, month) {
  const lead = new Date(year, month, 1).getDay();
  const count = daysIn(year, month);
  return Array.from({ length: 42 }, (_, i) => {
    const date = i - lead + 1;
    if (date < 1 || date > count) return null;
    const weekday = i % 7;
    return { day: isoDay(year, month, date), date, weekday, weekend: isWeekend(weekday) };
  });
}

/** The month before or after, as { year, month }. */
export function shiftMonth(year, month, by) {
  const at = new Date(year, month + by, 1);
  return { year: at.getFullYear(), month: at.getMonth() };
}

/** Whether a month has at least one day that can be picked (the arrows to it are greyed out when it has none). */
export function monthHasPickable(year, month, min, max) {
  const low = bound(min), high = bound(max);
  if (low && high && low > high) return false;
  return (!low || isoDay(year, month, daysIn(year, month)) >= low) && (!high || isoDay(year, month, 1) <= high);
}

/** Whether a year has at least one day that can be picked. */
export const yearHasPickable = (year, min, max) => MONTHS.some((_, month) => monthHasPickable(year, month, min, max));

/** The twelve months of a year for the month chooser: short name, full spoken name, and whether it has a day that can be picked. */
export function monthChoices(year, min, max) {
  return MONTHS.map((label, month) => ({ month, label, name: monthText(year, month), enabled: monthHasPickable(year, month, min, max) }));
}

/**
 * The month the calendar opens on: the chosen day's month; with nothing chosen, this month when today can be picked, else the month of
 * the nearest day that can (the earliest one when today is too early, the latest one when it is too late).
 */
export function startMonth(value, min, max, now = new Date()) {
  const pick = parseDay(value);
  if (pick) return { year: pick.year, month: pick.month };
  const day = today(now);
  const low = bound(min), high = bound(max);
  const target = low && day < low ? low : high && day > high ? high : day;
  const parts = parseDay(target);
  return { year: parts.year, month: parts.month };
}

/** What the field shows: "06/02/2026" (day/month/year), or empty for no day. */
export function displayDay(value) {
  const parts = parseDay(value);
  return parts ? `${pad(parts.day)}/${pad(parts.month + 1)}/${parts.year}` : '';
}

/** What a screen reader says: "Friday, 6 February 2026", or empty for no day. */
export function dayText(value) {
  const parts = parseDay(value);
  if (!parts) return '';
  return `${WEEKDAY_NAMES[weekdayOf(value)]}, ${parts.day} ${MONTH_NAMES[parts.month]} ${parts.year}`;
}

/** "February 2026". */
export const monthText = (year, month) => `${MONTH_NAMES[month]} ${year}`;

/** Where the calendar sits: this far from the screen edges (and from the safe area), and this far from the field (room for the caret). */
export const POPOVER_MARGIN = 16;
export const POPOVER_GAP = 10;
const POPOVER_MIN_WIDTH = 300;
const POPOVER_MAX_WIDTH = 420;
/** The caret points at the field's calendar icon, which sits this far in from the field's left edge. */
const CARET_AT = 24;
const CARET_INSET = 22;

/** The calendar's width: about the field's, at least 300, at most 420, and never wider than the screen less its margins. */
export function popoverWidth(fieldWidth, screenWidth) {
  return Math.max(0, Math.min(Math.max(fieldWidth, POPOVER_MIN_WIDTH), POPOVER_MAX_WIDTH, screenWidth - 2 * POPOVER_MARGIN));
}

/**
 * Where the calendar card goes for a field at `anchor` ({ x, y, width, height } in window coordinates), on a screen of `screen`
 * ({ width, height }) with safe-area `insets`, for a card `cardHeight` tall. Directly below the field, left-aligned with it; above it
 * when there is not room below; when neither side has room, on the roomier side, kept on screen (the caret is then left out, as the card
 * covers the field). Returns { left, top, width, placement: 'below' | 'above', caret, caretX } with caretX the caret's centre measured
 * from the card's left edge.
 */
export function popoverLayout({ anchor, screen, insets = {}, cardHeight }) {
  const { top: safeTop = 0, bottom: safeBottom = 0, left: safeLeft = 0, right: safeRight = 0 } = insets;
  const width = popoverWidth(anchor.width, screen.width - safeLeft - safeRight);
  const minLeft = safeLeft + POPOVER_MARGIN;
  const maxLeft = screen.width - safeRight - POPOVER_MARGIN - width;
  const left = Math.max(minLeft, Math.min(anchor.x, maxLeft));
  const caretX = Math.max(CARET_INSET, Math.min(anchor.x + CARET_AT - left, width - CARET_INSET));
  const highest = safeTop + POPOVER_MARGIN / 2;
  const lowest = screen.height - safeBottom - POPOVER_MARGIN / 2;
  const below = anchor.y + anchor.height + POPOVER_GAP;
  const above = anchor.y - POPOVER_GAP - cardHeight;
  if (below + cardHeight <= lowest) return { left, top: below, width, placement: 'below', caret: true, caretX };
  if (above >= highest) return { left, top: above, width, placement: 'above', caret: true, caretX };
  const roomBelow = lowest - below, roomAbove = anchor.y - POPOVER_GAP - highest;
  const placement = roomBelow >= roomAbove ? 'below' : 'above';
  const top = Math.max(highest, Math.min(placement === 'below' ? below : above, lowest - cardHeight));
  return { left, top, width, placement, caret: false, caretX };
}
