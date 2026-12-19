#!/usr/bin/env node
/**
 * test_ics_all_day.js - calendar entries for date-only events and bad dates.
 *   I1 a date-only start is written DTSTART;VALUE=DATE:20261220, the end likewise   I2 a timed start is still a date-time
 *   I3 an unreadable start writes no event at all (never DTSTART:garbage)   I4 an unreadable end is left out, the event stays
 * USAGE: node scripts/test_ics_all_day.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker(), ok = t.ok;
// icsLines holds a regex with a quote in it, which the shared member extractor cannot read: take the body by braces, like test_ics_utc.js.
const m = /\n  icsLines\(([^)]*)\) \{/.exec(SRC);
let open = m.index + m[0].length - 1, depth = 0, j = open;
for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
const fn = new Function('e', SRC.slice(open + 1, j));
const L = e => fn({ id: 'x1', name: 'Event', ...e });
const allDay = L({ start: '2026-12-20', end: '2026-12-22' });
ok('I1 all-day start has VALUE=DATE', allDay.includes('DTSTART;VALUE=DATE:20261220'), allDay);
ok('I1 all-day end has VALUE=DATE', allDay.includes('DTEND;VALUE=DATE:20261222'), allDay);
const timed = L({ start: '2026-12-20T10:00:00', end: '2026-12-20T11:00:00' });
ok('I2 a timed start stays floating', timed.includes('DTSTART:20261220T100000') && timed.includes('DTEND:20261220T110000'), timed);
const utc = L({ start: '2026-12-20T10:00:00Z' });
ok('I2 a UTC time keeps its Z', utc.includes('DTSTART:20261220T100000Z'), utc);
for (const bad of ['garbage', '', '2026-13-45', '2026-02-30T99:99', null, undefined]) {
  const r = L({ start: bad });
  ok('I3 start ' + JSON.stringify(bad) + ' writes no event', !r.some(l => /^DTSTART/.test(l)) && !r.includes('BEGIN:VEVENT'), r);
}
const badEnd = L({ start: '2026-12-20', end: 'nonsense' });
ok('I4 a bad end is left out and the event stays', badEnd.includes('BEGIN:VEVENT') && !badEnd.some(l => /^DTEND/.test(l)), badEnd);
t.exit();
