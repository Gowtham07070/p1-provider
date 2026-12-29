import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { quotePayload, validUntilIn } from '../services/quote-form.mjs';
import { quoteValidity } from '../services/quote-view.mjs';
import { taskDue, taskDueAt } from '../services/task-view.mjs';

// Partners are in India: due dates and validity are checked in IST, where midnight UTC is 5:30 am.
process.env.TZ = 'Asia/Kolkata';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
function screens(dir, found = []) {
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) screens(path, found);
    else if (/\.tsx?$/.test(name)) found.push(path);
  }
  return found;
}

test('the date field opens its calendar in a sheet from the bottom of the screen: never a keyboard', () => {
  const field = read('ui/DateField.tsx');
  assert.match(read('ui/index.ts'), /export \{ DateField, type DateFieldHandle \} from '\.\/DateField';/);
  assert.match(field, /from '@\/services\/calendar\.mjs'/);
  assert.doesNotMatch(field, /<TextInput\b/, 'nothing to type into');
  assert.match(field, /Keyboard\.dismiss\(\)/);
  // The user asked for the calendar to come up from the bottom, not to drop down under the field. It sits in the shared bottom sheet,
  // which slides the sheet up while the page dims in place behind it (see bottom-sheet.test.mjs).
  assert.match(field, /import \{ BottomSheet \} from '\.\/BottomSheet';/);
  assert.match(field, /<BottomSheet title=\{label\} closeLabel="Close the calendar" onClosed=\{onClosed\}>/);
  assert.doesNotMatch(field, /<Modal\b|animationType|backgroundColor: t\.scrim/, "no overlay of its own: the dimmed backdrop is the sheet's");
  const sheet = read('ui/BottomSheet.tsx');
  assert.match(sheet, /styles\.sheet/);
  assert.match(sheet, /styles\.grabber/);
  assert.match(sheet, /backgroundColor: t\.scrim/);
  assert.match(sheet, /accessibilityViewIsModal/);
  assert.doesNotMatch(field, /measureInWindow|popoverLayout|caret/, 'nothing is placed next to the field any more');
  // A day, Clear and Today all slide the sheet away first; the day is handed over once, after it has gone, and is marked meanwhile.
  assert.match(field, /const pick = \(day: string\) => \{ if \(dismiss\(\(\) => onPick\(day\)\)\) setPicked\(day\); \};/);
  assert.match(field, /isToday=\{cell\.day === now\} onPick=\{pick\} \/>/);
  assert.match(field, /<Pressable onPress=\{\(\) => pick\(''\)\}/);
  assert.match(field, /<Pressable onPress=\{\(\) => pick\(now\)\}/);
  assert.doesNotMatch(field, /onPick\(''\)|onPick\(now\)|onPick=\{onPick\}/, 'nothing is handed over before the sheet has gone');
  assert.match(field, /selected=\{cell\.day === chosen\}/);
  assert.match(field, /const chosen = picked \?\? value;/);
  // The field stops showing the sheet only once it has slid away, not as the day is picked.
  assert.match(field, /onClosed=\{\(\) => \{ if \(alive\.current\) setOpen\(false\); \}\} onPick=\{day => \{ if \(day !== value\) onChange\(day\); \}\}/);
  assert.match(field, /accessibilityLabel=\{`\$\{label\}, \$\{shown \? dayText\(value\) : 'not chosen'\}`\}/);
  assert.match(field, /accessibilityHint=\{error \? `\$\{error\} Opens a calendar\.` : 'Opens a calendar'\}/);
  for (const label of ['Previous month', 'Next month', 'Previous year', 'Next year', 'Close the calendar']) assert.ok(field.includes(`'${label}'`) || field.includes(`"${label}"`), label);
  // In the app's own theme: days outside min/max cannot be picked and are faded (no grey block); weekends use the accent colour, not red;
  // the chosen day is a filled square.
  assert.match(field, /enabled=\{inRange\(cell\.day, min, max\)\}/);
  assert.match(field, /!enabled && !selected \? \{ opacity: 0\.55 \}/);
  // No grey blocks on the days or months (the sheet's grabber is the only separator-coloured fill).
  assert.doesNotMatch(field.slice(field.indexOf('{choosing ? ('), field.indexOf('function Arrow(')), /backgroundColor: t\.separator/);
  assert.doesNotMatch(field.slice(field.indexOf('function Day(')), /backgroundColor: t\.separator/);
  assert.match(field, /isWeekend\(column\) \? t\.link : t\.secondary/);
  assert.doesNotMatch(field, /weekend \? t\.danger/);
  assert.match(field, /selected \? \{ backgroundColor: t\.action \}/);
  // An empty place (before the 1st, after the last day) is a plain view: not a button, nothing to read out.
  assert.match(field, /: <View key=\{`empty-\$\{column\}`\} style=\{styles\.cell\} \/>/);
});

test('the calendar logic never goes through UTC and needs no React Native', () => {
  const logic = read('services/calendar.mjs');
  assert.doesNotMatch(logic, /react-native|toISOString|getUTC|Date\.UTC/);
});

test('quote validity: "Pick a date" opens the calendar from tomorrow; nothing is typed', () => {
  const screen = read('app/quotations/create.tsx');
  assert.match(screen, /<Chip label="Pick a date" selected=\{customDate \|\| preset === null\} onPress=\{\(\) => \{ setCustomDate\(true\); setPickValidity\(n => n \+ 1\); \}\} \/>/);
  assert.match(screen, /useEffect\(\(\) => \{ if \(pickValidity\) validityField\.current\?\.open\(\); \}, \[pickValidity\]\);/);
  assert.match(screen, /<DateField ref=\{validityField\} label="Valid until" hideLabel value=\{validUntil\} min=\{validUntilIn\(1\)\} disabled=\{busy\}/);
  assert.match(screen, /onChange=\{edit\(\(day: string\) => \{ setValidUntil\(day\); setCustomDate\(true\); \}\)\}/);
  assert.doesNotMatch(screen, /YYYY-MM-DD|numbers-and-punctuation|Year, month and day/);
  // The presets stay.
  assert.match(screen, /VALIDITY_PRESETS\.map\(days =>/);
});

test('a quote picked to 30 Dec is sent as before and shows as 30 Dec in India, not 31 Dec', () => {
  const day = '2026-12-30';
  const body = quotePayload({ mode: 'items', items: [{ title: 'Stage decor', quantity: 1, unitPrice: '100' }], total: '', validUntil: day, tax: '', discount: '', hasPdf: false });
  assert.equal(body.validUntil, '2026-12-30T23:59:59.000Z');
  assert.equal(quoteValidity({ validUntil: body.validUntil }, Date.parse('2026-12-20T00:00:00Z')), 'Valid until 30 Dec');
  assert.equal(quoteValidity({ validUntil: body.validUntil }, Date.parse('2027-01-02T00:00:00Z')), 'Valid until 30 Dec (passed)');
  assert.equal(quoteValidity({ validUntil: 'soon' }), '');
  assert.equal(validUntilIn(1, new Date(2026, 11, 31, 22)), '2027-01-01');
});

test('task due date: picked from the calendar and sent as the end of that day', () => {
  const screen = read('app/events/[eventId]/coordination.tsx');
  assert.match(screen, /<DateField label="Task due date" hideLabel optional value=\{dueDay\} onChange=\{setDueDay\}/);
  assert.match(screen, /const dueAt = taskDueAt\(dueDay\);/);
  assert.match(screen, /\.\.\.\(dueAt \? \{ dueAt \} : \{\}\)/);
  assert.match(screen, /setDueDay\(''\)/);
  assert.doesNotMatch(screen, /ISO 8601|accessibilityLabel="Task due date"|Date\.parse\(due/);
});

test('a task due on 30 Dec is due all that day in India and overdue only after midnight', () => {
  const dueAt = taskDueAt('2026-12-30');
  assert.equal(dueAt, '2026-12-30T18:29:59.999Z');
  assert.deepEqual(taskDue({ status: 'PENDING', dueAt }, new Date(2026, 11, 30, 6, 0)), { text: 'Due today, 11:59 pm', tone: 'warn' });
  assert.deepEqual(taskDue({ status: 'PENDING', dueAt }, new Date(2026, 11, 29, 9, 0)), { text: 'Due tomorrow', tone: 'warn' });
  assert.deepEqual(taskDue({ status: 'PENDING', dueAt }, new Date(2026, 11, 31, 0, 5)), { text: 'Overdue (was due 30 Dec)', tone: 'bad' });
  // The task screen shows the day from the start of the timestamp: still 30 Dec.
  assert.equal(dueAt.slice(0, 10), '2026-12-30');
  assert.equal(taskDueAt(''), null);
  assert.equal(taskDueAt('2026-02-30'), null);
});

test('no screen asks for a date to be typed', () => {
  const offenders = [];
  for (const file of [...screens('app'), ...screens('components')]) {
    const source = read(file);
    if (/placeholder=["'{`][^>]*?(YYYY|DD\/MM|MM\/DD|ISO 8601)/i.test(source) || /numbers-and-punctuation/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});
