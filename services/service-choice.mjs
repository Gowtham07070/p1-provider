/**
 * How a partner picks the service they offer: one of Keystone's categories from a dropdown, or "Other" with their own name for it when theirs is
 * not listed. Plain JavaScript so the rules can be tested with node alone; the screen imports it through service-choice.d.mts.
 */

/** The slug of the catch-all category; matches the backend's OTHER_SERVICE_CATEGORY_SLUG. */
export const OTHER_CATEGORY_SLUG = 'other';

/** Length limits for a service named under Other; match the backend's CUSTOM_SERVICE_NAME. */
export const CUSTOM_SERVICE_NAME = Object.freeze({ min: 2, max: 80 });

export const isOtherCategory = category => Boolean(category) && String(category.slug ?? '').toLowerCase() === OTHER_CATEGORY_SLUG;

/** The categories in the order the dropdown shows them: by name, with Other last (older servers sort Other in among the rest). */
export function dropdownCategories(categories) {
  const byName = [...categories].sort((a, b) => a.name.localeCompare(b.name));
  return [...byName.filter(category => !isOtherCategory(category)), ...byName.filter(isOtherCategory)];
}

/** Trims a typed service name and collapses inner spaces, as the server does. */
export const tidyServiceName = value => String(value ?? '').trim().replace(/\s+/g, ' ');

/** Why a service name typed under Other cannot be saved, or null when it can. */
export function customNameProblem(value) {
  const name = tidyServiceName(value);
  if (name.length < CUSTOM_SERVICE_NAME.min) return `Type the name of your service (at least ${CUSTOM_SERVICE_NAME.min} characters).`;
  if (name.length > CUSTOM_SERVICE_NAME.max) return `Keep the service name to ${CUSTOM_SERVICE_NAME.max} characters or fewer.`;
  return null;
}

/**
 * The request body for saving a service. The custom name goes only with Other, because the server refuses it with any other category.
 * Returns null when the choice is incomplete (nothing picked, or Other without a usable name).
 */
export function serviceRequest({ category, customName, basePrice, description }) {
  if (!category?.id) return null;
  const body = { categoryId: category.id };
  if (isOtherCategory(category)) {
    if (customNameProblem(customName)) return null;
    body.customName = tidyServiceName(customName);
  }
  const price = String(basePrice ?? '').trim();
  const about = String(description ?? '').trim();
  if (price) body.basePrice = price;
  if (about) body.description = about;
  return body;
}

/** The name a saved service goes by: the partner's own name under Other, otherwise the category's. */
export const serviceLabel = (service, category) => (service?.customName ? service.customName : category?.name ?? 'Service');
