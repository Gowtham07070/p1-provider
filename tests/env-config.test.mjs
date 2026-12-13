import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveApiBaseUrl } from '../services/api-url.ts';

const TEST_API = 'https://keystone-sg.onrender.com/api/v1';
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const value = (text, key) => text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  .map(line => line.split('=')).find(([name]) => name === key)?.slice(1).join('=');

test('development builds point at the shared test backend', async () => {
  assert.equal(resolveApiBaseUrl(value(await read('.env.development'), 'EXPO_PUBLIC_API_BASE_URL')), TEST_API);
});

test('the EAS preview build uses the test backend and production stays unset', async () => {
  const { build } = JSON.parse(await read('eas.json'));
  assert.equal(resolveApiBaseUrl(build.preview.env.EXPO_PUBLIC_API_BASE_URL), TEST_API);
  assert.equal(build.preview.android.buildType, 'apk');
  assert.equal(build.production.env?.EXPO_PUBLIC_API_BASE_URL, undefined);
});

test('only the public example and development files are tracked; local and production env stay ignored', async () => {
  const ignore = (await read('.gitignore')).split('\n').map(line => line.trim());
  for (const line of ['.env', '.env.*', '!.env.example', '!.env.development']) assert.ok(ignore.includes(line), line);
  assert.ok(!ignore.includes('!.env.production'));
  assert.ok(!ignore.includes('!.env.local'));
});
