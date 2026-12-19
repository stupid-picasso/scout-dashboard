#!/usr/bin/env node
/**
 * test_ics_validity.js - icsLines writes valid calendar text: seconds on every date-time, no date/time mixing, a same-day all-day event ends
 * the next day, an end before the start is dropped, and "YYYY-MM-DD HH:MM" is a timed event, not an all-day one.
 * USAGE: node scripts/test_ics_validity.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
// icsLines holds a regex with a quote in it, which the shared member extractor cannot read: take the body by braces.
const m = /\n  icsLines\(([^)]*)\) \{/.exec(SRC);
let open = m.index + m[0].length - 1, depth = 0, j = open;
for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
const fn = new Function('e', SRC.slice(open + 1, j));
const L = e => fn({ id: 'x1', name: 'Event', ...e });
const line = (r, k) => (r.find(l => l.startsWith(k)) || '');
let r = L({ start: '2026-12-20T10:00', end: '2026-12-20T11:30' });
t.eq('C1 start without seconds gets seconds', line(r, 'DTSTART'), 'DTSTART:20261220T100000');
t.eq('C1 end without seconds gets seconds', line(r, 'DTEND'), 'DTEND:20261220T113000');
r = L({ start: '2026-12-20', end: '2026-12-20' });
t.eq('C2 same-day all-day ends the next day', line(r, 'DTEND'), 'DTEND;VALUE=DATE:20261221');
r = L({ start: '2026-12-31', end: '2026-12-31' });
t.eq('C2b ... across a month and year end', line(r, 'DTEND'), 'DTEND;VALUE=DATE:20270101');
r = L({ start: '2026-12-20', end: '2026-12-20T23:00:00' });
t.eq('C3 date start, timed end: all-day, no mixing', [line(r, 'DTSTART'), line(r, 'DTEND')], ['DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261221']);
r = L({ start: '2026-12-20T10:00:00', end: '2026-12-22' });
t.eq('C3b timed start, date end: all-day, no mixing', [line(r, 'DTSTART'), line(r, 'DTEND')], ['DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261222']);
r = L({ start: '2026-12-20T10:00:00', end: '2026-12-20T09:00:00' });
t.ok('C4 an end before the start is dropped', line(r, 'DTSTART') === 'DTSTART:20261220T100000' && !line(r, 'DTEND'), r);
r = L({ start: '2026-12-20', end: '2026-12-18' });
t.ok('C4b an all-day end before the start is dropped', !line(r, 'DTEND') && line(r, 'DTSTART') === 'DTSTART;VALUE=DATE:20261220', r);
r = L({ start: '2026-12-20 18:30', end: '2026-12-20 19:30' });
t.eq('C5 "YYYY-MM-DD HH:MM" is timed', [line(r, 'DTSTART'), line(r, 'DTEND')], ['DTSTART:20261220T183000', 'DTEND:20261220T193000']);
t.exit();
