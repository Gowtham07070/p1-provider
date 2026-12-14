/**
 * How a partner picks the areas they serve: a Bengaluru area from a dropdown that shows each area with its pincode, the whole city, or "Other area"
 * with the area's name and pincode typed in when theirs is not listed. Plain JavaScript so the rules can be tested with node alone; the screen
 * imports it through area-choice.d.mts.
 */

/** The dropdown value for "Other area". Never a catalogue id, which are lower-case words joined by dashes. */
export const OTHER_AREA = '__other__';

/** An Indian pincode: six digits, not starting with 0. Matches the backend's PINCODE_PATTERN. */
export const PINCODE_PATTERN = /^[1-9]\d{5}$/;

/** Length limits for an area name typed under Other area; match the backend's CUSTOM_AREA_NAME. */
export const CUSTOM_AREA_NAME = Object.freeze({ min: 2, max: 80 });

/** Trims a typed area name and collapses inner spaces, as the server does. */
export const tidyAreaName = value => String(value ?? '').trim().replace(/\s+/g, ' ');

/** Keeps only the digits of a typed pincode, at most six. */
export const pincodeDigits = value => String(value ?? '').replace(/\D/g, '').slice(0, 6);

/** The label a catalogue area goes by in the dropdown and in the list of areas served. */
export const catalogLabel = area => `${area.name} · ${area.pincode}`;

/** The dropdown's choices: the whole city first, then every area by name with its pincode, then Other area. */
export function areaOptions(catalog) {
  if (!catalog) return [];
  return [
    { value: catalog.wholeCityId, label: `All of ${catalog.city}`, hint: `Any area in ${catalog.city}`, always: true },
    ...catalog.areas.map(area => ({ value: area.id, label: catalogLabel(area) })),
    { value: OTHER_AREA, label: 'Other area', hint: 'Not listed? Type the area name and its pincode', always: true },
  ];
}

/** Why an area name typed under Other area cannot be saved, or null when it can. */
export function areaNameProblem(value) {
  const name = tidyAreaName(value);
  if (name.length < CUSTOM_AREA_NAME.min) return `Type the area name (at least ${CUSTOM_AREA_NAME.min} characters).`;
  if (name.length > CUSTOM_AREA_NAME.max) return `Keep the area name to ${CUSTOM_AREA_NAME.max} characters or fewer.`;
  return null;
}

/** Why a typed pincode cannot be saved, or null when it can. */
export const pincodeProblem = value => PINCODE_PATTERN.test(String(value ?? '').trim()) ? null : 'Enter the 6-digit pincode, like 560034.';

/** The city, area and pincode a choice stands for, used to spot an area that is already listed. Null when the choice is incomplete. */
export function chosenArea({ choice, catalog, name, pincode }) {
  if (!catalog || !choice) return null;
  if (choice === catalog.wholeCityId) return { city: catalog.city, locality: null, pincode: null };
  if (choice === OTHER_AREA) {
    if (areaNameProblem(name) || pincodeProblem(pincode)) return null;
    return { city: catalog.city, locality: tidyAreaName(name), pincode: String(pincode).trim() };
  }
  const area = catalog.areas.find(item => item.id === choice);
  return area ? { city: catalog.city, locality: area.name, pincode: area.pincode } : null;
}

/**
 * The request body for adding the chosen area. A listed area (or the whole city) is sent by its id alone, because the server fills in the name and
 * pincode; Other area sends the typed name and pincode. Null when the choice is incomplete.
 */
export function areaRequest({ choice, catalog, name, pincode }) {
  const area = chosenArea({ choice, catalog, name, pincode });
  if (!area) return null;
  if (choice === OTHER_AREA) return { city: area.city, locality: area.locality, pincode: area.pincode };
  return { areaId: choice };
}

/** True when the partner already lists this city and area (case and spacing ignored), as the server would refuse it. */
export function isAreaListed(listed, area) {
  if (!area) return false;
  const key = (city, locality) => `${tidyAreaName(city).toLowerCase()}|${tidyAreaName(locality ?? '').toLowerCase()}`;
  const wanted = key(area.city, area.locality);
  return (listed ?? []).some(item => key(item.city, item.locality) === wanted);
}

/** How an area the partner already serves is shown: "Koramangala · 560034", "All of Bengaluru", or "Mysuru, Gokulam" for older areas. */
export function servedAreaLabel(area) {
  const locality = tidyAreaName(area.locality ?? '');
  if (!locality) return `All of ${area.city}`;
  if (area.pincode) return `${locality} · ${area.pincode}`;
  return `${area.city}, ${locality}`;
}
