import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OTHER_AREA, areaNameProblem, areaOptions, areaRequest, catalogLabel, chosenArea, isAreaListed, pincodeDigits, pincodeProblem, servedAreaLabel, tidyAreaName,
} from '../services/area-choice.mjs';
import { filterOptions } from '../services/option-filter.mjs';

const catalog = {
  city: 'Bengaluru', wholeCityId: 'all-bengaluru',
  areas: [{ id: 'hsr-layout', name: 'HSR Layout', pincode: '560102' }, { id: 'koramangala', name: 'Koramangala', pincode: '560034' }],
};

test('the dropdown lists the whole city, every area with its pincode, then Other area', () => {
  assert.deepEqual(areaOptions(catalog).map(option => option.label), ['All of Bengaluru', 'HSR Layout · 560102', 'Koramangala · 560034', 'Other area']);
  assert.equal(areaOptions(catalog).at(-1).value, OTHER_AREA);
  assert.equal(areaOptions(catalog)[0].value, 'all-bengaluru');
  assert.deepEqual(areaOptions(undefined), []);
  assert.equal(catalogLabel(catalog.areas[1]), 'Koramangala · 560034');
});

test('searching narrows by area name or pincode, and keeps the whole city and Other area in reach', () => {
  const options = areaOptions(catalog);
  assert.deepEqual(filterOptions(options, 'kora').map(option => option.value), ['all-bengaluru', 'koramangala', OTHER_AREA]);
  assert.deepEqual(filterOptions(options, '560102').map(option => option.value), ['all-bengaluru', 'hsr-layout', OTHER_AREA]);
  assert.deepEqual(filterOptions(options, 'h.s.r').map(option => option.value), ['all-bengaluru', 'hsr-layout', OTHER_AREA]);
  assert.deepEqual(filterOptions(options, 'whitefield').map(option => option.value), ['all-bengaluru', OTHER_AREA]);
  assert.equal(filterOptions(options, '  ').length, options.length);
});

test('a listed area is sent by its id alone, and the whole city by its id', () => {
  assert.deepEqual(areaRequest({ choice: 'koramangala', catalog, name: 'ignored', pincode: '1' }), { areaId: 'koramangala' });
  assert.deepEqual(areaRequest({ choice: 'all-bengaluru', catalog, name: '', pincode: '' }), { areaId: 'all-bengaluru' });
  assert.equal(areaRequest({ choice: 'atlantis', catalog, name: '', pincode: '' }), null);
  assert.equal(areaRequest({ choice: '', catalog, name: '', pincode: '' }), null);
  assert.equal(areaRequest({ choice: 'koramangala', catalog: null, name: '', pincode: '' }), null);
});

test('Other area sends the tidied name and the pincode, and only when both are valid', () => {
  assert.deepEqual(areaRequest({ choice: OTHER_AREA, catalog, name: '  Kodichikkanahalli   Main ', pincode: '560076' }),
    { city: 'Bengaluru', locality: 'Kodichikkanahalli Main', pincode: '560076' });
  assert.equal(areaRequest({ choice: OTHER_AREA, catalog, name: 'K', pincode: '560076' }), null);
  assert.equal(areaRequest({ choice: OTHER_AREA, catalog, name: 'Kodichikkanahalli', pincode: '56007' }), null);
  assert.equal(areaRequest({ choice: OTHER_AREA, catalog, name: 'Kodichikkanahalli', pincode: '060076' }), null);
});

test('typed names and pincodes get plain messages', () => {
  assert.match(areaNameProblem(' '), /Type the area name/);
  assert.match(areaNameProblem('x'.repeat(81)), /80 characters or fewer/);
  assert.equal(areaNameProblem('Domlur'), null);
  assert.match(pincodeProblem('5600'), /6-digit pincode/);
  assert.equal(pincodeProblem('560071'), null);
  assert.equal(pincodeDigits(' 560-07a1 99'), '560071');
  assert.equal(tidyAreaName('  a   b '), 'a b');
});

test('an area already listed is spotted whatever its case or spacing, including older areas without a pincode', () => {
  const listed = [{ city: 'Bengaluru', locality: 'koramangala ' }, { city: 'bengaluru', locality: null }];
  assert.equal(isAreaListed(listed, chosenArea({ choice: 'koramangala', catalog, name: '', pincode: '' })), true);
  assert.equal(isAreaListed(listed, chosenArea({ choice: 'all-bengaluru', catalog, name: '', pincode: '' })), true);
  assert.equal(isAreaListed(listed, chosenArea({ choice: 'hsr-layout', catalog, name: '', pincode: '' })), false);
  assert.equal(isAreaListed(listed, chosenArea({ choice: OTHER_AREA, catalog, name: 'KORAMANGALA', pincode: '560034' })), true);
  assert.equal(isAreaListed(undefined, chosenArea({ choice: 'hsr-layout', catalog, name: '', pincode: '' })), false);
  assert.equal(isAreaListed(listed, null), false);
});

test('areas already served read as area and pincode, the whole city, or city and locality for older ones', () => {
  assert.equal(servedAreaLabel({ city: 'Bengaluru', locality: 'Koramangala', pincode: '560034' }), 'Koramangala · 560034');
  assert.equal(servedAreaLabel({ city: 'Bengaluru', locality: null, pincode: null }), 'All of Bengaluru');
  assert.equal(servedAreaLabel({ city: 'Mysuru', locality: 'Gokulam' }), 'Mysuru, Gokulam');
});
