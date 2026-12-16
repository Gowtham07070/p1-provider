import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const loc = await import('../services/business-location.mjs');

test('the phone location becomes an address, city and pincode, street first and without repeats', () => {
  assert.deepEqual(loc.areaFromGeocode({ name: 'Domlur', streetNumber: '12', street: '3rd Cross', district: 'Domlur', city: 'Bengaluru', postalCode: '560071' }),
    { address: '12 3rd Cross, Domlur', city: 'Bengaluru', pincode: '560071' });
  assert.deepEqual(loc.areaFromGeocode({ name: 'Prestige Tower', street: 'MG Road', subregion: 'Bangalore Urban', postalCode: '5600' }),
    { address: 'MG Road, Prestige Tower', city: 'Bangalore Urban', pincode: '' });
  assert.deepEqual(loc.areaFromGeocode(null), { address: '', city: '', pincode: '' });
});

test('the pincode is kept at the end of the saved address and read back from there', () => {
  assert.equal(loc.joinAddress('12 3rd Cross, Domlur, ', '560071'), '12 3rd Cross, Domlur - 560071');
  assert.deepEqual(loc.splitSavedAddress('12 3rd Cross, Domlur - 560071'), { address: '12 3rd Cross, Domlur', pincode: '560071' });
  assert.deepEqual(loc.splitSavedAddress('12 3rd Cross, Domlur, 560071'), { address: '12 3rd Cross, Domlur', pincode: '560071' });
  assert.deepEqual(loc.splitSavedAddress('MG Road'), { address: 'MG Road', pincode: '' });
  assert.deepEqual(loc.splitSavedAddress(null), { address: '', pincode: '' });
  for (const [address, pincode] of [['12 3rd Cross, Domlur', '560071'], ['Plot 4, Sector 18', '122015']])
    assert.deepEqual(loc.splitSavedAddress(loc.joinAddress(address, pincode)), { address, pincode });
});

test('address, city and a 6-digit pincode are required', () => {
  assert.deepEqual(loc.locationProblems({ address: '12 3rd Cross', city: 'Bengaluru', pincode: '560071' }), { address: null, city: null, pincode: null });
  const empty = loc.locationProblems({ address: '', city: '', pincode: '' });
  assert.match(empty.address, /address/); assert.match(empty.city, /city/); assert.match(empty.pincode, /6-digit/);
  assert.match(loc.locationProblems({ address: 'x', city: 'Bengaluru', pincode: '060071' }).pincode, /6-digit/);
  assert.match(loc.locationProblems({ address: 'x', city: 'Bengaluru', pincode: '56007' }).pincode, /6-digit/);
});

test('a typed address is looked up with its city and pincode, and shown as one short line', () => {
  assert.equal(loc.geocodeQuery({ address: '12 3rd Cross, Domlur', city: 'Bengaluru', pincode: '560071' }), '12 3rd Cross, Domlur, Bengaluru, 560071, India');
  assert.equal(loc.placeLine({ address: '12 3rd Cross, Domlur', city: 'Bengaluru', pincode: '560071' }), 'Domlur, Bengaluru 560071');
});

test('the location screen never shows coordinates and reads the phone location only when asked', async () => {
  const screen = await readFile(new URL('../app/(onboarding)/location.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(screen, /label="Latitude|label="Longitude|Latitude \*|Longitude \*/);
  assert.doesNotMatch(screen, /\{(pin|where)\.(latitude|longitude)\}/);
  assert.match(screen, /label="Pincode"[^\n]*/);
  assert.match(screen, /Location\.reverseGeocodeAsync/);
  assert.match(screen, /Location\.geocodeAsync\(geocodeQuery\(fields\)\)/);
  assert.match(screen, /address: joinAddress\(fields\.address, fields\.pincode\)/);
});
