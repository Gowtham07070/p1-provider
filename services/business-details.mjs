/**
 * Rules for the Business details form, kept free of React Native so they can be unit tested. The limits match what Keystone accepts:
 * a business name of 2 to 120 characters, a description of up to 400, and years of experience as a whole number from 0 to 100. All three
 * are required.
 */

export const NAME_MIN = 2;
export const NAME_MAX = 120;
export const ABOUT_MAX = 400;
export const YEARS_MAX = 100;
/** With more years than this (so from 4), a business document is required. Keystone applies the same rule when it approves a partner. */
export const BUSINESS_DOCUMENT_AFTER_YEARS = 3;
/** What counts as a business document. GST is how older versions of the app named the GST certificate. */
const BUSINESS_DOCUMENT_TYPES = ['BUSINESS_REGISTRATION', 'GST_CERTIFICATE', 'GST'];

/** Years of experience as typed: digits only. An empty box means "not given" (null); anything else that is not a whole number is invalid. */
export function parseYears(text) {
  const value = typeof text === 'string' ? text.trim() : '';
  if (!value) return { ok: true, years: null };
  if (!/^\d{1,3}$/.test(value)) return { ok: false, message: 'Enter years as a whole number, for example 7.' };
  const years = Number(value);
  if (years > YEARS_MAX) return { ok: false, message: `Enter a number of years up to ${YEARS_MAX}.` };
  return { ok: true, years };
}

/** What is wrong with each field, or null when it is fine. */
export function businessDetailsProblems({ name, about, years }) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  const parsed = parseYears(years);
  return {
    name: !trimmed ? 'Enter your business name.'
      : trimmed.length < NAME_MIN ? `Use at least ${NAME_MIN} characters.`
      : trimmed.length > NAME_MAX ? `Use at most ${NAME_MAX} characters.` : null,
    about: typeof about !== 'string' || !about.trim() ? 'Tell customers what you do.' : about.trim().length > ABOUT_MAX ? `Keep this under ${ABOUT_MAX} characters.` : null,
    years: !parsed.ok ? parsed.message : parsed.years === null ? 'Enter your years of experience. Use 0 if you are just starting.' : null,
  };
}

/** True when nothing in the form needs fixing. */
export function businessDetailsValid(input) {
  const problems = businessDetailsProblems(input);
  return !problems.name && !problems.about && !problems.years;
}

/**
 * Only what changed since the last save, so saving never overwrites a field the partner did not touch.
 * `saved` holds what Keystone last confirmed; `saved.about` or `saved.years` is undefined when the backend does not report it.
 */
export function businessDetailsChanges(saved, { name, about, years }) {
  const changes = {};
  const trimmedName = name.trim();
  if (trimmedName !== saved.name) changes.businessName = trimmedName;
  const trimmedAbout = about.trim();
  if (saved.about === undefined ? trimmedAbout !== '' : trimmedAbout !== (saved.about ?? '')) changes.description = trimmedAbout;
  const parsed = parseYears(years);
  if (parsed.ok && parsed.years !== null && parsed.years !== saved.years) changes.yearsInBusiness = parsed.years;
  return changes;
}

/**
 * True when the business details step is finished: name, what you do and years of experience. A detail an older backend does not report
 * (undefined) is not held against the partner; one it reports as empty is.
 */
export function businessDetailsComplete(profile) {
  if (!profile?.businessName?.trim()) return false;
  const about = profile.description, years = profile.yearsInBusiness;
  return (about === undefined || !!about?.trim()) && (years === undefined || typeof years === 'number');
}

/** Does this much experience need a business document? */
export function needsBusinessDocument(years) {
  return typeof years === 'number' && years > BUSINESS_DOCUMENT_AFTER_YEARS;
}

/** Has the partner sent a business document that was not turned down? One still being checked counts. */
export function hasBusinessDocument(records) {
  return Array.isArray(records) && records.some(r => BUSINESS_DOCUMENT_TYPES.includes(r?.documentType) && !/REJECTED|DECLINED|SUSPENDED/i.test(r.status));
}

/** True when a business document is required and has not been sent. Unknown documents (null) are not reported as missing. */
export function businessDocumentMissing(years, records) {
  return needsBusinessDocument(years) && Array.isArray(records) && !hasBusinessDocument(records);
}
