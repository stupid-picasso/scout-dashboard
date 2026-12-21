#!/usr/bin/env node
/**
 * test_round8_small.js - three small round 8 fixes, run on the real source.
 *   D1 searching "nidoran male / female / m / f" or typing the sex sign finds Nidoran♂ / Nidoran♀   D2 other searches are unchanged
 *   E1 a calendar entry is refused for a date that does not exist (Feb 30, month 13, 25:00), in both the local and the Z/offset form
 *   F1 the bottom-bar buttons are named by text that starts with the visible word (Recs, More, and More with a badge)
 * USAGE: node scripts/test_round8_small.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const App = makeClass(SRC, ['searchKey', 'searchFormKey', 'rosterSearchPredicate']);
const a = new App();
a.typeOf = p => p.types || '';

const R = [{ name: 'Nidoran\u2640', idx: 1 }, { name: 'Nidoran\u2642', idx: 2 }, { name: 'Nidorina', idx: 3 }, { name: 'Mew', idx: 4 }, { name: 'Farfetch\u2019d', idx: 5 }];
const find = q => { const f = a.rosterSearchPredicate(q, R); return R.filter(p => !f || f(p)).map(p => p.idx); };
t.eq('D1 nidoran female', find('nidoran female'), [1]);
t.eq('D1 nidoran male', find('nidoran male'), [2]);
t.eq('D1 nidoran f', find('nidoran f'), [1]);
t.eq('D1 Nidoran M', find('Nidoran M'), [2]);
t.eq('D1 nidoran-f', find('nidoran-f'), [1]);
t.eq('D1 the female sign itself', find('nidoran\u2640'), [1]);
t.eq('D1 the male sign itself', find('nidoran\u2642'), [2]);
t.eq('D2 nidoran alone finds both Nidorans', find('nidoran'), [1, 2]);
t.eq('D2 nidorina still finds only Nidorina', find('nidorina'), [3]);
t.eq('D2 mew and farfetchd unchanged', [find('mew'), find('farfetchd')], [[4], [5]]);
t.eq('D1 searchKey maps the signs', [a.searchKey('Nidoran\u2640'), a.searchKey('Nidoran\u2642')], ['nidoranf', 'nidoranm']);

// icsLines holds a regex with a quote in it, which the shared member extractor cannot read: take the body by braces.
const mm = /\n  icsLines\(([^)]*)\) \{/.exec(SRC);
let open = mm.index + mm[0].length - 1, depth = 0, j = open;
for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
const icsFn = new Function('e', SRC.slice(open + 1, j));
const ev = (start, end) => icsFn({ id: 'x', name: 'Event', start, end });
const has = (l, p) => l.some(x => x.startsWith(p));
t.ok('E0 a real date still works', has(ev('2026-02-28T10:00:00', '2026-02-28T12:00:00'), 'DTSTART:20260228T100000'));
t.ok('E0 a leap day works', has(ev('2028-02-29T10:00:00'), 'DTSTART:20280229T100000'));
t.eq('E1 Feb 30 start gives no entry', ev('2026-02-30T10:00:00'), []);
t.eq('E1 Feb 30 date-only start gives no entry', ev('2026-02-30'), []);
t.eq('E1 Feb 29 in a common year gives no entry', ev('2026-02-29T10:00:00'), []);
t.eq('E1 month 13 gives no entry', ev('2026-13-01T10:00:00'), []);
t.eq('E1 hour 25 gives no entry', ev('2026-03-01T25:00:00'), []);
t.eq('E1 Feb 30 with a Z gives no entry', ev('2026-02-30T10:00:00Z'), []);
t.eq('E1 Feb 30 with an offset gives no entry', ev('2026-02-30T10:00:00+02:00'), []);
{ const l = ev('2026-03-01T10:00:00', '2026-02-30T12:00:00'); t.ok('E1 an impossible END is dropped, the entry stays', has(l, 'DTSTART:20260301T100000') && !has(l, 'DTEND'), l); }

// F1: the nav labels are in the source (the screen code builds them on a live component, so read them from the source)
const bar = /\{ key: 'recommend', label: '([^']+)', navLabel: '([^']+)' \}/.exec(SRC);
t.ok('F1 the Recs button name starts with its visible text', bar && bar[1].toLowerCase().startsWith(bar[2].toLowerCase()), bar && bar.slice(1));
const more = /\{ key: 'more', label: ('More'[^,]*(?:, [^]*?)?), navLabel: 'More'/.exec(SRC);
t.ok('F1 the More button name starts with More and carries the badge count (not worded "to review": the badge own label ends that way and QA selects it)', !!more && /^'More'/.test(more[1]) && /bulkBadge\(\)/.test(more[1]) && /pending/.test(more[1]) && !/to review/.test(more[1]), more && more[1]);
t.exit();
