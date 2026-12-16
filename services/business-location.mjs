/**
 * Address rules for the business location screen, kept free of React Native so they can be unit tested.
 *
 * The partner sees an address, city and pincode, never coordinates. Keystone stores coordinates, a city and a free-text address,
 * so the pincode is kept at the end of the saved address ("12, 3rd Cross, Domlur Layout - 560071") and split off again when it is read.
 */

const PINCODE = /^[1-9]\d{5}$/;
const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** What the phone's reverse geocoder found, as the fields the partner sees. Missing parts are left empty for the partner to fill in. */
export function areaFromGeocode(geocode) {
  if (!geocode || typeof geocode !== 'object') return { address: '', city: '', pincode: '' };
  const house = [text(geocode.streetNumber), text(geocode.street)].filter(Boolean).join(' ');
  // Street first, then the place name (a building or landmark), then the area.
  const parts = [house, text(geocode.name), text(geocode.district)].filter(Boolean);
  // The geocoder often repeats itself ("Domlur", "Domlur"); keep each part once, in order.
  const unique = parts.filter((part, index) => parts.findIndex(other => other.toLowerCase() === part.toLowerCase()) === index);
  const city = [geocode.city, geocode.subregion, geocode.region].map(text).find(Boolean) ?? '';
  const pin = text(geocode.postalCode).replace(/\s/g, '');
  return { address: unique.join(', ').slice(0, 480), city: city.slice(0, 120), pincode: PINCODE.test(pin) ? pin : '' };
}

/** A saved address split into the street part and the pincode kept at its end (if there is one). */
export function splitSavedAddress(saved) {
  const value = text(saved);
  const match = /^(.*?)(?:[\s,-]+)?([1-9]\d{5})$/.exec(value);
  if (!match) return { address: value, pincode: '' };
  return { address: match[1].replace(/[\s,-]+$/, ''), pincode: match[2] };
}

/** The address as Keystone stores it: the street part, then the pincode. */
export function joinAddress(address, pincode) {
  const street = text(address).replace(/[\s,-]+$/, '');
  const pin = text(pincode);
  return [street, pin].filter(Boolean).join(street && pin ? ' - ' : '');
}

/** What is wrong with each field, or null when it is fine. */
export function locationProblems({ address, city, pincode }) {
  const street = text(address), place = text(city), pin = text(pincode);
  return {
    address: !street ? 'Enter your business address.' : street.length > 480 ? 'Keep the address under 480 characters.' : null,
    city: place.length < 2 ? 'Enter the city.' : place.length > 120 ? 'Keep the city under 120 characters.' : null,
    pincode: !PINCODE.test(pin) ? 'Enter a 6-digit pincode.' : null,
  };
}

/** What to look up on the map when the partner typed the address instead of using the phone's location. */
export function geocodeQuery({ address, city, pincode }) {
  return [text(address), text(city), text(pincode), 'India'].filter(Boolean).join(', ');
}

/** A short, readable line for where the business is, for example "Domlur Layout, Bengaluru 560071". */
export function placeLine({ address, city, pincode }) {
  const street = text(address).split(',').map(part => part.trim()).filter(Boolean);
  const area = street.length ? street[street.length - 1] : '';
  return [area, [text(city), text(pincode)].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
