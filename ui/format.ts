import type { IconName } from './Icon';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Event dates are calendar days. Read YYYY-MM-DD as a local date so it never shifts across time zones. */
export function calendarDate(value?: string | null): Date | null {
  const m = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dateParts(value?: string | null) {
  const d = calendarDate(value);
  return d ? { day: String(d.getDate()), month: MONTHS[d.getMonth()]!, weekday: DAYS[d.getDay()]! } : null;
}

/** "Sat 12 Dec" */
export function shortDate(value?: string | null) {
  const p = dateParts(value);
  return p ? `${p.weekday} ${p.day} ${p.month}` : null;
}

export function daysUntil(value?: string | null, now = new Date()) {
  const d = calendarDate(value);
  if (!d) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Indian grouping: 260000 → ₹2,60,000. Takes rupees (whole or decimal strings from the API). */
export function inr(value: number | string | null | undefined) {
  const n = typeof value === 'string' ? Number(value) : value;
  if (n == null || !Number.isFinite(n)) return '';
  const whole = Math.round(n).toString();
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest ? `${rest},${last3}` : last3}`;
}

const CATEGORY_ICONS: [RegExp, IconName][] = [
  [/venue|hall|banquet/i, 'venue'],
  [/decor|flor|flower/i, 'decor'],
  [/cater|food|cake|bak/i, 'food'],
  [/photo|video|film/i, 'camera'],
  [/makeup|beaut|mehendi|henna/i, 'makeup'],
  [/dj|music|band|sound|entertain/i, 'music'],
  [/wedding|engage/i, 'ring'],
  [/birthday|party|shower/i, 'cake'],
  [/corporate|conference/i, 'briefcase'],
  [/light/i, 'sparkle'],
];
export function categoryIcon(name: string): IconName {
  return CATEGORY_ICONS.find(([re]) => re.test(name))?.[1] ?? 'sparkle';
}
