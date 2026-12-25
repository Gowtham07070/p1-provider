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

/** What a search that found nothing already says about a new area: six digits (or fewer) are its pincode, anything else is its name. */
export function newAreaFrom(query) {
  const text = tidyAreaName(query);
  return /^[\d\s]+$/.test(text) ? { name: '', pincode: pincodeDigits(text) } : { name: text.slice(0, CUSTOM_AREA_NAME.max), pincode: '' };
}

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

/** Bengaluru's best-known areas, in rough order of how often customers search for them: the fallback suggestions. */
export const POPULAR_AREAS = Object.freeze(['Koramangala', 'Indiranagar', 'HSR Layout', 'Whitefield', 'Jayanagar', 'J P Nagar', 'BTM Layout',
  'Marathahalli', 'Bellandur', 'Electronic City', 'Malleshwaram', 'Hebbal', 'Yelahanka', 'Rajajinagar', 'Banashankari', 'Sarjapur Road']);

/**
 * One-tap suggestions: catalogue areas the partner does not serve yet, those sharing the business's own pincode first (they really
 * are next door), then Bengaluru's popular areas. Pincode numbers are not used as distance: in Bengaluru they are not in map order.
 */
export function suggestedAreas(catalog, businessPincode, listed, limit = 8) {
  if (!catalog) return [];
  const free = catalog.areas.filter(area => !isAreaListed(listed, { city: catalog.city, locality: area.name, pincode: area.pincode }));
  const samePincode = PINCODE_PATTERN.test(String(businessPincode ?? '')) ? free.filter(area => area.pincode === String(businessPincode)) : [];
  const popular = POPULAR_AREAS.map(name => free.find(area => area.name === name)).filter(Boolean);
  const seen = new Set();
  return [...samePincode, ...popular].filter(area => (seen.has(area.id) ? false : seen.add(area.id))).slice(0, limit);
}

/**
 * Hand-checked neighbours for the main areas (Keystone's catalogue has no map positions), so picking one suggests the areas around it.
 * Every name here is a catalogue name; a test keeps it that way.
 */
export const AREA_NEIGHBOURS = Object.freeze({
  'Koramangala': ['Koramangala 1st Block', 'Koramangala 6th Block', 'HSR Layout', 'BTM Layout', 'Ejipura', 'Madivala', 'Adugodi', 'Domlur'],
  'Indiranagar': ['Domlur', 'HAL 2nd Stage', 'Old Airport Road', 'Ulsoor', 'New Thippasandra', 'C V Raman Nagar', 'Jeevan Bhima Nagar'],
  'HSR Layout': ['Koramangala', 'BTM Layout', 'Bellandur', 'Agara', 'Madivala', 'Harlur', 'Kudlu Gate'],
  'Whitefield': ['Kundalahalli', 'Brookefield', 'Marathahalli', 'Hoodi', 'Kadugodi', 'Varthur', 'EPIP Zone', 'Mahadevapura'],
  'Jayanagar': ['Jayanagar 3rd Block', 'Jayanagar 4th Block', 'Jayanagar 9th Block', 'J P Nagar', 'Basavanagudi', 'BTM Layout', 'Banashankari', 'Wilson Garden'],
  'J P Nagar': ['JP Nagar 3rd Phase', 'JP Nagar 8th Phase', 'Jayanagar', 'BTM Layout', 'Banashankari', 'Bannerghatta Road', 'Arekere', 'Hulimavu'],
  'BTM Layout': ['BTM Layout 1st Stage', 'Madivala', 'Koramangala', 'HSR Layout', 'J P Nagar', 'Jayanagar', 'Bannerghatta Road', 'Bommanahalli'],
  'Marathahalli': ['Marathahalli Colony', 'Whitefield', 'Bellandur', 'Kundalahalli', 'Brookefield', 'Mahadevapura', 'Doddanekkundi', 'HAL Airport Road'],
  'Bellandur': ['Sarjapur Road', 'HSR Layout', 'Marathahalli', 'Kadubeesanahalli', 'Agara', 'Harlur', 'Carmelaram', 'Varthur'],
  'Electronic City': ['Electronic City Phase 2', 'Bommasandra', 'Begur', 'Kudlu Gate', 'Huskur', 'Chandapura', 'Bommanahalli'],
  'Malleshwaram': ['Malleshwaram West', 'Sadashivanagar', 'Rajajinagar', 'Seshadripuram', 'Vyalikaval Extension', 'Yeshwanthpur', 'Mathikere'],
  'Hebbal': ['Hebbal Kempapura', 'R T Nagar', 'Sahakar Nagar', 'Nagawara', 'Sanjaynagar', 'Kodigehalli', 'Amruthahalli', 'Thanisandra'],
  'Yelahanka': ['Yelahanka New Town', 'Yelahanka Satellite Town', 'Kogilu', 'Jakkur', 'Attur', 'Vidyaranyapura', 'Sahakar Nagar'],
  'Rajajinagar': ['Rajajinagar 4th Block', 'Malleshwaram', 'Basaveshwaranagar', 'Vijayanagar', 'Mahalakshmi Layout', 'Yeshwanthpur'],
  'Banashankari': ['Banashankari 2nd Stage', 'Banashankari 3rd Stage', 'Padmanabhanagar', 'J P Nagar', 'Jayanagar', 'Girinagar', 'Kathriguppe'],
  'Sarjapur Road': ['Sarjapur', 'Bellandur', 'Carmelaram', 'Harlur', 'Dommasandra', 'Varthur'],
  'Domlur': ['Indiranagar', 'HAL 2nd Stage', 'Old Airport Road', 'Koramangala', 'Ejipura', 'Jeevan Bhima Nagar'],
});

const fold = name => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
/**
 * Areas related to one area, for "pick one, see what's next to it": other blocks or phases of the same name (Koramangala →
 * Koramangala 1st Block; J P Nagar → JP Nagar 3rd Phase), its known neighbours, then areas sharing its pincode.
 */
export function relatedAreas(catalog, area, limit = 6) {
  if (!catalog || !area) return [];
  const base = fold(area.name);
  const sameName = catalog.areas.filter(other => other.id !== area.id && (fold(other.name).startsWith(base) || base.startsWith(fold(other.name))));
  const neighbours = (AREA_NEIGHBOURS[area.name] ?? []).map(name => catalog.areas.find(other => other.name === name)).filter(Boolean);
  const samePincode = catalog.areas.filter(other => other.id !== area.id && other.pincode === area.pincode);
  const seen = new Set([area.id]);
  return [...sameName, ...neighbours, ...samePincode].filter(other => (seen.has(other.id) ? false : seen.add(other.id))).slice(0, limit);
}

/**
 * The "Suggested for you" chips, growing with each pick: the starting suggestions, and right after every picked area, the areas
 * related to it (which can be picked in turn). Areas already served are never suggested; picks made from search join the end with
 * their related areas.
 */
export function suggestionsFor(catalog, businessPincode, listed, picked, total = 20) {
  if (!catalog) return [];
  const served = area => isAreaListed(listed, { city: catalog.city, locality: area.name, pincode: area.pincode });
  const chosen = new Set(picked ?? []);
  const out = suggestedAreas(catalog, businessPincode, listed, 8);
  const has = area => out.some(item => item.id === area.id);
  for (const id of chosen) {
    const area = catalog.areas.find(item => item.id === id);
    if (area && !has(area) && !served(area)) out.push(area);
  }
  for (let i = 0; i < out.length && out.length < total; i += 1) {
    if (!chosen.has(out[i].id)) continue;
    const next = relatedAreas(catalog, out[i], 6).filter(area => !served(area) && !has(area));
    out.splice(i + 1, 0, ...next.slice(0, total - out.length));
  }
  return out.slice(0, total);
}
