/**
 * The quote form's rules, kept free of React Native so they can be unit tested.
 *
 * A partner sends a quote one of two ways:
 * - "Enter details": priced items, with optional tax, discount and terms.
 * - "Upload PDF": their own quotation document plus the total the customer pays. Keystone still needs that amount (the customer
 *   books and pays against it), so the quote carries one line for the PDF's total and the PDF is attached to it.
 * Keystone always calculates the final totals itself; the app only shows an estimate while typing.
 */

/** The one line a PDF quote carries. The detail screens recognise a PDF quote by it. */
export const PDF_ITEM_TITLE = 'Total as per attached quotation (PDF)';

/** Quick choices for how long a quote stays valid, in days. */
export const VALIDITY_PRESETS = Object.freeze([7, 15, 30]);
export const DEFAULT_VALIDITY_DAYS = 15;

export const MAX_ITEMS = 50;
const MONEY = /^\d{1,10}(\.\d{1,2})?$/;

/** A date as YYYY-MM-DD in the phone's own calendar. */
export function isoDay(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The date `days` from today (YYYY-MM-DD). */
export function validUntilIn(days, now = new Date()) {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return isoDay(at);
}

/** Which preset (in days) a date matches, or null for a custom date. */
export function presetFor(day, now = new Date()) {
  return VALIDITY_PRESETS.find(days => validUntilIn(days, now) === day) ?? null;
}

/** "Sat, 9 Jan" for a YYYY-MM-DD day; empty when it is not a real date. */
export function dayLabel(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  if (!m) return '';
  const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (at.getMonth() !== Number(m[2]) - 1) return '';
  return at.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Keeps only what an amount can hold while typing: digits and one decimal point with at most two decimals. Commas are dropped. */
export function cleanAmount(text) {
  const raw = String(text ?? '').replace(/[,\s₹]/g, '');
  const [whole = '', ...rest] = raw.replace(/[^\d.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 2)}` : whole;
}

/** The amount as the server takes it ("12500" or "12500.5"), or null when it is not a valid amount. */
export function money(text) {
  const value = cleanAmount(text).replace(/\.$/, '');
  return MONEY.test(value) ? value : null;
}

const paise = text => { const value = money(text); return value === null ? 0 : Math.round(Number(value) * 100); };

/**
 * How the customer pays a quote. Every quote carries a structured plan, without which Keystone cannot set up the booking's payments
 * and the customer cannot pay online. The default (Keystone's default plan): 30% when the customer books, the balance 7 days before
 * the event. Partners can ask for 50%, the whole amount, or an amount of their own instead.
 */
export const PAYMENT_PLANS = [['30', '30% advance'], ['50', '50% advance'], ['full', 'Full payment'], ['custom', 'Other amount']];
export const DEFAULT_PAYMENT_PLAN = '30';
export const BALANCE_DAYS_BEFORE_EVENT = 7;
const DAY_MS = 86_400_000;

/** Paise from a money string, exactly as Keystone reads it ("1000.5" -> 100050); 0 when it is not an amount. */
function exactPaise(text) {
  const value = money(text);
  if (value === null) return 0;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** The quote's total in paise, calculated the way Keystone calculates it from what is sent. */
export function quoteTotalPaise(form) {
  if (form?.mode === 'pdf') return exactPaise(form.total);
  const lines = (form?.items ?? []).filter(item => item.title.trim() || item.unitPrice.trim());
  const subtotal = lines.reduce((sum, item) => sum + exactPaise(item.unitPrice) * (Number(item.quantity) || 0), 0);
  return Math.max(0, subtotal + exactPaise(form?.tax) - exactPaise(form?.discount));
}

/** The advance for a plan, in paise: 30% or 50% of the total rounded to whole rupees (at least 1 paisa), the whole total, or the amount typed. */
export function planAdvancePaise(plan, totalPaise, customAdvance = '') {
  if (!(totalPaise > 0)) return 0;
  if (plan === 'full') return totalPaise;
  if (plan === 'custom') return exactPaise(customAdvance);
  const exact = totalPaise * (plan === '50' ? 50 : 30) / 100;
  const rupees = Math.round(exact / 100) * 100;
  return Math.min(totalPaise, Math.max(1, rupees > 0 ? rupees : Math.round(exact)));
}

/** When the balance falls due: 7 days before the event (an ISO time), or null when the event date is unknown or that day has passed. */
export function balanceDueAt(eventDate, now = new Date()) {
  const event = eventDate ? new Date(eventDate) : null;
  if (!event || Number.isNaN(event.getTime())) return null;
  const due = new Date(event.getTime() - BALANCE_DAYS_BEFORE_EVENT * DAY_MS);
  return due > now ? due.toISOString() : null;
}

/** The structured plan sent with the quote, or null when it cannot be worked out yet (no total, or an invalid advance). */
export function paymentPolicy(form, now = new Date()) {
  const total = quoteTotalPaise(form);
  const advance = planAdvancePaise(form?.paymentPlan ?? DEFAULT_PAYMENT_PLAN, total, form?.customAdvance);
  if (!(total > 0) || !(advance > 0) || advance > total) return null;
  const due = advance < total ? balanceDueAt(form?.eventDate, now) : null;
  return { version: 1, advanceAmountPaise: advance, ...(due ? { balanceDueAt: due } : {}) };
}

/** What the customer pays and when, in rupees, for the form: the advance, the balance and its due day (YYYY-MM-DD, or null: before the event). */
export function planSummary(form, now = new Date()) {
  const policy = paymentPolicy(form, now);
  if (!policy) return null;
  const total = quoteTotalPaise(form);
  return { advance: policy.advanceAmountPaise / 100, balance: (total - policy.advanceAmountPaise) / 100,
    dueDay: policy.balanceDueAt ? isoDay(new Date(policy.balanceDueAt)) : null };
}

/** The plan a saved quote used, for revising it: the preset it matches, or "custom" with its advance. The default when it has none. */
export function planFromPolicy(policy, totalPaise) {
  const advance = Number(policy?.advanceAmountPaise);
  if (!(advance > 0) || !(totalPaise > 0)) return { paymentPlan: DEFAULT_PAYMENT_PLAN, customAdvance: '' };
  if (advance === totalPaise) return { paymentPlan: 'full', customAdvance: '' };
  for (const plan of ['30', '50']) if (planAdvancePaise(plan, totalPaise) === advance) return { paymentPlan: plan, customAdvance: '' };
  return { paymentPlan: 'custom', customAdvance: (advance / 100).toFixed(2).replace(/\.00$/, '') };
}

/** Running totals while typing (an estimate: Keystone calculates the real ones). */
export function estimate(items, tax = '', discount = '') {
  const subtotal = (items ?? []).reduce((sum, item) => sum + paise(item.unitPrice) * (Number(item.quantity) || 0), 0);
  const total = Math.max(0, subtotal + paise(tax) - paise(discount));
  return { subtotal: subtotal / 100, total: total / 100 };
}

/** Is this quote one sent as a PDF (its single line is the PDF's total)? */
export function isPdfQuote(quote) {
  return Array.isArray(quote?.items) && quote.items.length === 1 && quote.items[0]?.title === PDF_ITEM_TITLE;
}

/**
 * What is missing before the quote can be saved, as one message for the partner, or '' when it is ready.
 * `hasPdf` is whether a PDF is chosen now or already attached to the quote.
 */
export function quoteProblem(form, now = new Date()) {
  const problem = quoteFormProblem(form, now);
  if (problem) return problem;
  if (form.paymentPlan === 'custom') {
    if (!(exactPaise(form.customAdvance) > 0)) return 'Enter the advance the customer pays when booking.';
    if (exactPaise(form.customAdvance) > quoteTotalPaise(form)) return 'The advance can’t be more than the total.';
  }
  return '';
}

function quoteFormProblem(form, now) {
  const { mode, items, total, validUntil, tax, discount, hasPdf } = form;
  if (mode === 'pdf') {
    if (!hasPdf) return 'Choose your quotation PDF.';
    if (!money(total) || Number(money(total)) <= 0) return 'Enter the total the customer pays, as on your PDF.';
  } else {
    const filled = (items ?? []).filter(item => item.title.trim() || item.unitPrice.trim());
    if (!filled.length) return 'Add at least one item with a price.';
    if (filled.length > MAX_ITEMS) return `A quote can have at most ${MAX_ITEMS} items.`;
    if (filled.some(item => !item.title.trim())) return 'Give every item a name.';
    if (filled.some(item => money(item.unitPrice) === null)) return 'Give every item a price.';
    if (filled.some(item => !(Number(item.quantity) >= 1))) return 'Every item needs a quantity of at least 1.';
    if (tax && money(tax) === null) return 'Enter the tax as an amount, like 1800.';
    if (discount && money(discount) === null) return 'Enter the discount as an amount, like 500.';
    if (estimate(filled, tax, discount).total <= 0) return 'The total must be more than ₹0.';
  }
  if (!dayLabel(validUntil)) return 'Choose until when the quote is valid.';
  if (validUntil <= isoDay(now)) return 'Pick a date after today for “Valid until”.';
  return '';
}

/** The request body for creating or revising the quote. It never carries a total: Keystone calculates it from the lines. */
export function quotePayload(form) {
  const { mode, items, total, validUntil, tax, discount, inclusions, exclusions, paymentTerms, cancellationTerms } = form;
  const text = value => (value ?? '').trim();
  // The payment plan: an advance and when the balance falls due, never a total (Keystone calculates the totals).
  const policy = paymentPolicy(form);
  const lines = mode === 'pdf'
    ? [{ title: PDF_ITEM_TITLE, quantity: 1, unitPrice: money(total) }]
    : items.filter(item => item.title.trim() || item.unitPrice.trim())
      .map(item => ({ title: item.title.trim(), quantity: Number(item.quantity), unitPrice: money(item.unitPrice) }));
  return {
    validUntil: `${validUntil}T23:59:59.000Z`,
    currency: 'INR',
    items: lines,
    ...(mode !== 'pdf' && money(tax) && Number(money(tax)) > 0 ? { taxAmount: money(tax) } : {}),
    ...(mode !== 'pdf' && money(discount) && Number(money(discount)) > 0 ? { discountAmount: money(discount) } : {}),
    ...(text(inclusions) ? { inclusions: text(inclusions) } : {}),
    ...(text(exclusions) ? { exclusions: text(exclusions) } : {}),
    ...(text(paymentTerms) ? { paymentTerms: text(paymentTerms) } : {}),
    ...(text(cancellationTerms) ? { cancellationTerms: text(cancellationTerms) } : {}),
    ...(policy ? { paymentPolicy: policy } : {}),
  };
}

/** "2.4 MB" / "180 KB" for a file size in bytes; empty when unknown. */
export function fileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
