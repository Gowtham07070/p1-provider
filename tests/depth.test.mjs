import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const { tokens, shadow } = await import('../ui/tokens.ts');
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('light mode is a plain white page with white cards edged by a sharp thin teal line; dark mode a light hairline with deep shadows', () => {
  // Plain white page with no coloured wash; cards and trays white too.
  assert.equal(tokens.light.foundation, '#FFFFFF');
  assert.deepEqual([...tokens.light.pageWash], ['#FFFFFF', '#FFFFFF']);
  assert.equal(tokens.light.surface, '#FFFFFF');
  for (const key of ['elevCard', 'elevRaised', 'elevTabBar']) assert.match(tokens.light[key], /^(0px -?\d+px \d+px -?\d+px rgba\((15,110,114|17,61,63),0\.\d+\)(, )?)+$/, `${key} should be teal-tinted`);
  // Sharp, not faded: no glow all round the card (a zero-offset blurred teal shadow), only a soft shadow below.
  for (const key of ['elevCard', 'elevRaised']) assert.doesNotMatch(tokens.light[key], /0px 0px \d+px 0px rgba\(15,110,114/, `${key} still glows`);
  // The teal icon tile keeps its teal glow: it is an accent, not a surface.
  assert.match(tokens.light.elevTile, /rgba\(15,94,98,/);
  for (const key of ['elevCard', 'elevRaised', 'elevTile', 'elevTabBar']) {
    assert.match(tokens.dark[key], /rgba\(0,0,0,0\.[3-7]/, `dark ${key} should be a deep black shadow`);
  }
  // On a true-black page a shadow cannot show, so the light edge has to be clearly visible (but not a hard white line).
  assert.match(tokens.dark.edge, /^rgba\(255,255,255,0\.(1[6-9]|2[0-6])\)$/);
  // ...and every card lifts off the black page by itself: at least 1.25:1 between card and page.
  const lum = hex => [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  assert.ok((lum(tokens.dark.surface) + 0.05) / (lum(tokens.dark.foundation) + 0.05) >= 1.25, 'dark cards must stand clear of the black page');
  assert.equal(shadow('none'), undefined);
  assert.equal(tokens.light.hairline, 1);
  // Mint cards on a white page: the teal edge must be clearly there (but stay a hairline, not a hard line).
  assert.match(tokens.light.edge, /^rgba\(15,110,114,0\.(2[0-9])\)$/);
  // Same width in both themes, so switching light and dark never moves the page.
  assert.equal(tokens.dark.hairline, tokens.light.hairline);
});

test('groups, cards, the ticket, the header tile, the bell and the tab bar carry the depth', async () => {
  const [list, scaffold, tabbar, brand, card] = await Promise.all([read('ui/List.tsx'), read('ui/Scaffold.tsx'), read('ui/TabBar.tsx'), read('ui/Brand.tsx'), read('components/common/UI.tsx')]);
  // The shadow sits on an outer layer: a view that clips its content would clip its own shadow too.
  assert.match(list, /borderWidth: t\.hairline, borderColor: t\.edge, boxShadow: shadow\(t\.elevCard\) \}, style\]\}>\n    <View style=\{\{ backgroundColor: t\.surface, borderRadius: radius\.group - t\.hairline, overflow: 'hidden' \}\}>/);
  assert.match(scaffold, /boxShadow: shadow\(t\.elevTile\)/);
  assert.match(scaffold, /filled && \{[^}]*boxShadow: shadow\(t\.elevCard\)/);
  assert.match(scaffold, /<LinearGradient pointerEvents="none" colors=\{t\.pageWash\}/);
  assert.match(tabbar, /borderTopWidth: 0, boxShadow: shadow\(t\.elevTabBar\)/);
  assert.match(brand, /boxShadow: shadow\(t\.elevRaised\)/);
  assert.match(card, /borderColor:t\.edge,boxShadow:shadow\(t\.elevCard\)/);
});

test('switching light and dark never changes a size: every numeric token is the same in both themes', () => {
  for (const [key, value] of Object.entries(tokens.light)) {
    if (typeof value === 'number') assert.equal(tokens.dark[key], value, `${key} differs between light and dark, so the page would move when switching`);
  }
});

test('the Today cards (next event placeholder and at-a-glance figures) carry the same edge and shadow as every other card', async () => {
  const source = await read('app/(tabs)/dashboard.tsx');
  for (const style of ['styles.empty', 'styles.facts']) {
    assert.match(source, new RegExp(`\\[${style.replace('.', '\\.')}, \\{ backgroundColor: t\\.surface, borderWidth: t\\.hairline, borderColor: t\\.edge, boxShadow: shadow\\(t\\.elevCard\\) \\}\\]`), `${style} needs an edge`);
  }
});

test('the selected tab keeps its icon above the active pill', async () => {
  const source = await read('ui/TabBar.tsx');
  assert.match(source, /<View style=\{styles\.iconLayer\}><Icon /);
  assert.match(source, /iconLayer: \{ zIndex: 1 \}/);
});

test('Today has no "Needs you" section: it opens on the setup card, then the next event', async () => {
  const source = await read('app/(tabs)/dashboard.tsx');
  assert.doesNotMatch(source, /Needs you/);
  assert.match(source, /<SectionHeading first title="Next event"/);
});

test('the bottom navigation bar has no line along its top, only a faint shadow', async () => {
  const bar = await read('ui/TabBar.tsx');
  assert.match(bar, /borderTopWidth: 0, boxShadow: shadow\(t\.elevTabBar\)/);
  assert.doesNotMatch(bar, /borderTopColor/);
});
