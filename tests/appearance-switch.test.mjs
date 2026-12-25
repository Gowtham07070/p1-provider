import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('the appearance switch slides its thumb, ticks, then applies the theme once the slide lands', async () => {
  const [controls, profile] = await Promise.all([read('ui/Controls.tsx'), read('app/(tabs)/profile.tsx')]);
  // The thumb slides to the option's measured position, so it always sits exactly under its label.
  assert.match(controls, /Animated\.spring\(slide, \{ toValue: target\.x, useNativeDriver: true/);
  assert.match(controls, /if \(!animate \|\| reduceMotion\(\)\) slide\.setValue\(target\.x\);/);
  assert.match(controls, /onLayout=\{e => measure\(index, e\.nativeEvent\.layout\.x, e\.nativeEvent\.layout\.width\)\}/);
  assert.match(controls, /selectionTick\(\);\n    setShown\(next\);\n    moveTo\(next\);/);
  assert.match(controls, /if \(commitDelay > 0 && !reduceMotion\(\)\) pending\.current = setTimeout\(/);
  // A change from outside moves the thumb as well.
  assert.match(controls, /useEffect\(\(\) => \{ if \(value !== shown\) \{ setShown\(value\); moveTo\(value\); \} \}, \[value\]\);/);
  assert.match(profile, /<Segmented options=\{APPEARANCE\} value=\{preference\} onChange=\{setPreference\} commitDelay=\{220\} \/>/);
});

test('the switch thumb stands out from its track in dark mode, where no shadow can carry it', async () => {
  const { tokens } = await import('../ui/tokens.ts');
  const lum = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  assert.ok(ratio(tokens.dark.segThumb, tokens.dark.segTrack) >= 1.8, `dark thumb/track contrast ${ratio(tokens.dark.segThumb, tokens.dark.segTrack).toFixed(2)} is too low`);
  // Light mode keeps its original look: a white thumb on the light grey track.
  assert.equal(tokens.light.segThumb, '#FFFFFF');
  assert.equal(tokens.light.segTrack, tokens.light.subtle);
  const controls = await readFile(new URL('../ui/Controls.tsx', import.meta.url), 'utf8');
  assert.match(controls, /backgroundColor: t\.segThumb, borderWidth: 1, borderColor: t\.segThumbEdge/);
});
