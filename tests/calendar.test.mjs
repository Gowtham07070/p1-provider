import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MONTHS, WEEKDAYS, dayText, displayDay, inRange, isWeekend, monthChoices, monthGrid, monthHasPickable, monthText, parseDay, popoverLayout, popoverWidth,
  shiftMonth, startMonth, today, weekdayOf, yearHasPickable,
} from '../services/calendar.mjs';

const now = new Date(2026, 11, 26, 10, 0);
const daysIn = (year, month) => new Date(year, month + 1, 0).getDate();

test('days are YYYY-MM-DD in the phone’s calendar, and only real days count', () => {
  assert.deepEqual(parseDay('2026-02-28'), { year: 2026, month: 1, day: 28 });
  assert.equal(parseDay('2026-02-30'), null);
  assert.equal(parseDay('2026-2-3'), null);
  assert.equal(parseDay(''), null);
  assert.equal(parseDay(undefined), null);
  assert.equal(today(now), '2026-12-26');
  assert.equal(today(new Date(2027, 0, 5, 23, 59)), '2027-01-05');
});

test('a month shows only its own days: the places before the 1st and after the last day are empty, never next month’s dates', () => {
  // December 2026 starts on a Tuesday and has 31 days.
  const december = monthGrid(2026, 11);
  assert.equal(december.length, 42, 'always six weeks, so the calendar never changes height');
  assert.deepEqual(december.slice(0, 2), [null, null]);
  assert.deepEqual(december[2], { day: '2026-12-01', date: 1, weekday: 2, weekend: false });
  assert.equal(december[32].day, '2026-12-31');
  assert.ok(december.slice(33).every(cell => cell === null), 'no January days after the 31st');
  // February 2026 starts on a Sunday and fills exactly four weeks; the two weeks after it stay empty.
  const february = monthGrid(2026, 1);
  assert.equal(february[0].day, '2026-02-01');
  assert.equal(february[27].day, '2026-02-28');
  assert.ok(february.slice(28).every(cell => cell === null));
  // Every month for three years: exactly its own days, each in the column of its weekday.
  for (let year = 2026; year <= 2028; year += 1) {
    for (let month = 0; month < 12; month += 1) {
      const grid = monthGrid(year, month);
      const days = grid.filter(Boolean);
      assert.equal(grid.length, 42);
      assert.equal(days.length, daysIn(year, month), `${year}-${month + 1} has all its days`);
      const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
      assert.ok(days.every(cell => cell.day.startsWith(prefix)), `${prefix} shows no day of another month`);
      assert.deepEqual(days.map(cell => cell.date), Array.from({ length: daysIn(year, month) }, (_, i) => i + 1));
      grid.forEach((cell, index) => { if (cell) assert.equal(cell.weekday, new Date(year, month, cell.date).getDay()); if (cell) assert.equal(cell.weekday, index % 7); });
    }
  }
});

test('Saturdays and Sundays are the weekend', () => {
  assert.deepEqual(WEEKDAYS, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  assert.equal(isWeekend(0), true);
  assert.equal(isWeekend(6), true);
  assert.equal(isWeekend(3), false);
  assert.equal(isWeekend('2026-12-26'), true, 'a Saturday');
  assert.equal(isWeekend('2026-12-27'), true, 'a Sunday');
  assert.equal(isWeekend('2026-12-28'), false, 'a Monday');
  assert.equal(weekdayOf('2026-02-30'), -1);
  const december = monthGrid(2026, 11).filter(Boolean);
  assert.deepEqual(december.filter(cell => cell.weekend).map(cell => cell.date), [5, 6, 12, 13, 19, 20, 26, 27]);
});

test('only days from min to max can be picked; a missing or broken bound is no bound', () => {
  assert.equal(inRange('2026-12-26', '2026-12-27'), false);
  assert.equal(inRange('2026-12-27', '2026-12-27'), true);
  assert.equal(inRange('2027-01-15', '2026-12-27', '2027-01-15'), true);
  assert.equal(inRange('2027-01-16', '2026-12-27', '2027-01-15'), false);
  assert.equal(inRange('2030-06-01'), true);
  assert.equal(inRange('2030-06-01', 'soon'), true);
  assert.equal(inRange('2026-02-30'), false);
  assert.equal(inRange(''), false);
});

test('the arrows go only to months, and years, that have a day to pick', () => {
  const min = '2026-12-27', max = '2027-02-10';
  assert.equal(monthHasPickable(2026, 10, min), false, 'November is all before the earliest day');
  assert.equal(monthHasPickable(2026, 11, min), true, 'December still has days from the 27th');
  assert.equal(monthHasPickable(2027, 0, min), true);
  assert.equal(monthHasPickable(2027, 1, min, max), true);
  assert.equal(monthHasPickable(2027, 2, min, max), false, 'March is after the latest day');
  assert.equal(monthHasPickable(2026, 11, '2027-01-01', '2026-12-01'), false, 'nothing fits when min is after max');
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
  assert.equal(yearHasPickable(2025, min), false);
  assert.equal(yearHasPickable(2026, min), true);
  assert.equal(yearHasPickable(2040, min), true, 'no latest day: every later year');
  assert.equal(yearHasPickable(2028, min, max), false);
});

test('the month chooser lists the twelve months, and only those with a day to pick can be chosen', () => {
  const months = monthChoices(2026, '2026-12-27');
  assert.deepEqual(months.map(m => m.label), MONTHS);
  assert.deepEqual(months.filter(m => m.enabled).map(m => m.label), ['Dec']);
  assert.equal(months[11].name, 'December 2026');
  assert.deepEqual(monthChoices(2027, '2026-12-27', '2027-03-01').filter(m => m.enabled).map(m => m.label), ['Jan', 'Feb', 'Mar']);
});

test('the calendar opens on the chosen day’s month, else on the nearest month with a day to pick', () => {
  assert.deepEqual(startMonth('2027-03-09', '2026-12-27', null, now), { year: 2027, month: 2 });
  assert.deepEqual(startMonth('', '2026-12-26', null, now), { year: 2026, month: 11 }, 'today can be picked');
  assert.deepEqual(startMonth('', '2027-02-14', null, now), { year: 2027, month: 1 }, 'today is too early');
  assert.deepEqual(startMonth('', '2026-01-01', '2026-10-31', now), { year: 2026, month: 9 }, 'today is too late');
});

test('the field shows DD/MM/YYYY; screen readers hear the whole date', () => {
  assert.equal(displayDay('2026-02-06'), '06/02/2026');
  assert.equal(displayDay('2026-12-31'), '31/12/2026');
  assert.equal(displayDay(''), '');
  assert.equal(displayDay('2026-02-30'), '');
  assert.equal(dayText('2026-02-06'), 'Friday, 6 February 2026');
  assert.equal(dayText('2027-02-20'), 'Saturday, 20 February 2027');
  assert.equal(dayText(''), '');
  assert.equal(monthText(2026, 1), 'February 2026');
});

test('the calendar card is about the field’s width, at least 300, and never wider than the screen less 16 a side', () => {
  assert.equal(popoverWidth(320, 360), 320);
  assert.equal(popoverWidth(200, 360), 300);
  assert.equal(popoverWidth(700, 800), 420);
  assert.equal(popoverWidth(340, 320), 288);
});

const screen = { width: 360, height: 800 };
const insets = { top: 24, bottom: 48, left: 0, right: 0 };
const field = { x: 20, y: 200, width: 320, height: 52 };

test('the card opens directly below the field, left-aligned, with the caret on the field’s calendar icon', () => {
  assert.deepEqual(popoverLayout({ anchor: field, screen, insets, cardHeight: 380 }), { left: 20, top: 262, width: 320, placement: 'below', caret: true, caretX: 24 });
});

test('near the bottom of the screen it opens above the field instead', () => {
  const low = { ...field, y: 600 };
  assert.deepEqual(popoverLayout({ anchor: low, screen, insets, cardHeight: 380 }), { left: 20, top: 210, width: 320, placement: 'above', caret: true, caretX: 24 });
});

test('a narrow field near the right edge keeps the card on screen, the caret still pointing at the field', () => {
  const layout = popoverLayout({ anchor: { x: 250, y: 200, width: 100, height: 52 }, screen, insets, cardHeight: 380 });
  assert.equal(layout.width, 300);
  assert.equal(layout.left, 44);
  assert.equal(layout.caretX, 230);
});

test('when neither side has room the card stays inside the safe area, on the roomier side, without a caret', () => {
  const short = { width: 360, height: 600 };
  const layout = popoverLayout({ anchor: { ...field, y: 250 }, screen: short, insets, cardHeight: 380 });
  assert.equal(layout.placement, 'below');
  assert.equal(layout.caret, false);
  assert.ok(layout.top >= insets.top && layout.top + 380 <= short.height - insets.bottom);
});

test('wherever the field is, the card is never off screen or under the status bar or home indicator', () => {
  for (const width of [320, 360, 412, 768]) {
    for (let y = 0; y <= 760; y += 40) {
      for (const x of [0, 16, 20, 120]) {
        const box = { x, y, width: Math.min(width - 40, 380), height: 52 };
        const layout = popoverLayout({ anchor: box, screen: { width, height: 800 }, insets, cardHeight: 400 });
        assert.ok(layout.left >= 16 && layout.left + layout.width <= width - 16, `inside the sides (${width}, ${x}, ${y})`);
        assert.ok(layout.top >= insets.top && layout.top + 400 <= 800 - insets.bottom, `inside the safe area (${width}, ${x}, ${y})`);
        assert.ok(layout.caretX > 0 && layout.caretX < layout.width);
        if (layout.caret && layout.placement === 'below') assert.ok(layout.top >= y + 52, 'below the field');
        if (layout.caret && layout.placement === 'above') assert.ok(layout.top + 400 <= y, 'above the field');
      }
    }
  }
});
