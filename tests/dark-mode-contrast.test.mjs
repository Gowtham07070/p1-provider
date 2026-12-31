import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const { tokens } = await import('../ui/tokens.ts');
const themeSource = await readFile(new URL('../constants/theme.tsx', import.meta.url), 'utf8');
const oldPalette = name => Object.fromEntries([...themeSource.match(new RegExp(`const ${name} = \\{([^}]*)\\}`))[1].matchAll(/(\w+):'(#[0-9A-Fa-f]{6,8})'/g)].map(m => [m[1], m[2]]));
const oldDark = oldPalette('dark');
const lum = hex => { const h = hex.replace('#', '').slice(0, 6); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('in dark mode every text and control colour is readable where the app uses it (WCAG AA)', () => {
  const t = tokens.dark, o = oldDark;
  const pairs = [
    // [what, foreground, background, minimum ratio: 4.5 for text, 3 for icons and large text]
    ['ink on page', t.ink, t.foundation, 4.5], ['ink on cards', t.ink, t.surface, 4.5],
    ['secondary on page', t.secondary, t.foundation, 4.5], ['secondary on cards', t.secondary, t.surface, 4.5],
    ['faint text (inactive tabs, placeholders) on page', t.tertiary, t.foundation, 4.5], ['faint text on cards', t.tertiary, t.surface, 4.5],
    ['links on cards', t.link, t.surface, 4.5], ['danger text on cards', t.danger, t.surface, 4.5],
    ['row icons on their tint', t.link, t.tint, 3],
    ['tag brand', t.link, t.tint, 4.5], ['tag ok', t.success, t.successBg, 4.5], ['tag warn', t.warning, t.warningBg, 4.5],
    ['tag bad', t.danger, t.dangerBg, 4.5], ['tag neutral', t.secondary, t.subtle, 4.5],
    ['button label, both ends of the gradient', t.onAction, t.buttonFace[0], 4.5], ['', t.onAction, t.buttonFace[1], 4.5],
    ['selected chip', t.foundation, t.ink, 4.5], ['badge numbers', '#FFFFFF', t.badge, 4.5],
    ['text on a teal fill (avatar, counts)', t.onLink, t.link, 4.5],
    ['switch label on thumb', t.ink, t.segThumb, 4.5], ['switch label on track', t.secondary, t.segTrack, 4.5],
    ['older screens: text on page', o.text, o.background, 4.5], ['older screens: text on cards', o.text, o.surface, 4.5],
    ['older screens: secondary on cards', o.secondary, o.surface, 4.5], ['older screens: secondary on inputs', o.secondary, o.input, 4.5],
    ['older screens: teal buttons', o.onPrimary, o.primary, 4.5], ['older screens: danger on cards', o.danger, o.surface, 4.5],
    ['older screens: warning on cards', o.warning, o.surface, 4.5], ['older screens: success on cards', o.success, o.surface, 4.5],
  ];
  const failing = pairs.filter(([, fg, bg, need]) => ratio(fg, bg) < need).map(([what, fg, bg, need]) => `${what || '(pair)'}: ${ratio(fg, bg).toFixed(2)} < ${need} (${fg} on ${bg})`);
  assert.deepEqual(failing, []);
});

test('nothing draws white text on the light dark-mode teal', async () => {
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  const [row, profile, bell] = await Promise.all([read('components/ConvoRow.tsx'), read('app/(tabs)/profile.tsx'), read('components/NotificationBell.tsx')]);
  // The unread count in a chat row (Messages and Archived).
  assert.match(row, /backgroundColor:t\.link\}\]\}><Text style=\{\[styles\.countText,\{color:t\.onLink\}\]\}>/);
  assert.match(profile, /\{ color: t\.onLink \}/);
  assert.match(bell, /backgroundColor: t\.badge/);
});

test('in light mode every text and control colour is readable where the app uses it (WCAG AA)', () => {
  const t = tokens.light, o = oldPalette('light');
  const pairs = [
    ['ink on page', t.ink, t.foundation, 4.5], ['ink on cards', t.ink, t.surface, 4.5],
    ['secondary on page', t.secondary, t.foundation, 4.5], ['secondary on cards', t.secondary, t.surface, 4.5],
    ['faint text (inactive tabs, placeholders) on page', t.tertiary, t.foundation, 4.5], ['faint text on cards', t.tertiary, t.surface, 4.5],
    ['links on cards', t.link, t.surface, 4.5], ['danger text on cards', t.danger, t.surface, 4.5],
    ['row icons on their tint', t.link, t.tint, 3],
    ['tag brand', t.link, t.tint, 4.5], ['tag ok', t.success, t.successBg, 4.5], ['tag warn', t.warning, t.warningBg, 4.5],
    ['tag bad', t.danger, t.dangerBg, 4.5], ['tag neutral', t.secondary, t.subtle, 4.5],
    ['button label, both ends of the gradient', t.onAction, t.buttonFace[0], 4.5], ['', t.onAction, t.buttonFace[1], 4.5],
    ['selected chip', t.foundation, t.ink, 4.5], ['badge numbers', '#FFFFFF', t.badge, 4.5], ['text on a teal fill', t.onLink, t.link, 4.5],
    ['switch label on thumb', t.ink, t.segThumb, 4.5], ['switch label on track', t.secondary, t.segTrack, 4.5],
    ['chip outline against the page', t.controlEdge, t.foundation, 1.4],
    ['older screens: text on cards', o.text, o.surface, 4.5], ['older screens: secondary on page', o.secondary, o.background, 4.5],
    ['older screens: teal buttons', o.onPrimary, o.primary, 4.5], ['older screens: teal text on soft teal', o.primary, o.softPrimary, 4.5],
    ['older screens: gold labels', o.goldText, o.background, 4.5], ['older screens: danger on cards', o.danger, o.surface, 4.5],
    ['older screens: warning on cards', o.warning, o.surface, 4.5], ['older screens: success on cards', o.success, o.surface, 4.5],
  ];
  const failing = pairs.filter(([, fg, bg, need]) => ratio(fg, bg) < need).map(([what, fg, bg, need]) => `${what || '(pair)'}: ${ratio(fg, bg).toFixed(2)} < ${need} (${fg} on ${bg})`);
  assert.deepEqual(failing, []);
});

test('gold is only used for text through the darker gold-text colour', async () => {
  for (const path of ['components/common/UI.tsx', 'app/assignments/[assignmentId].tsx', 'app/events/[eventId]/coordination.tsx', 'app/events/[eventId]/tasks/[taskId].tsx']) {
    const source = await readFile(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\{color:colors\.gold[,}]/, `${path} draws text in the pale gold`);
  }
});
