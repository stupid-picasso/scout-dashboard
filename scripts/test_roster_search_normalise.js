#!/usr/bin/env node
/**
 * test_roster_search_normalise.js - the roster search folds accents, case, spaces and punctuation, and a region word finds the form.
 * Before: "flabebe" (Flabébé), "farfetchd" (Farfetch'd) and "mr mime" (Mr. Mime) found nothing, and neither did "alolan" or "galarian"
 * although the row shows the form.
 *   S1 names with accents / apostrophes / dots   S2 region words find the form   S3 a whole species name still finds only that species
 *   S4 partial words, moves and types still match   S5 wiring: the roster list uses the predicate
 * USAGE: node scripts/test_roster_search_normalise.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const App = makeClass(SRC, ['searchKey', 'searchFormKey', 'rosterSearchPredicate']);
const a = new App();
a.typeOf = p => p.types || '';
const R = [
  { name: 'Flabébé', idx: 1 }, { name: "Farfetch'd", idx: 2 }, { name: 'Mr. Mime', idx: 3 }, { name: 'Mr. Mime', form: 'Galarian', idx: 4 },
  { name: 'Raichu', form: 'Alolan', idx: 5 }, { name: 'Raichu', idx: 6 }, { name: 'Pidgeot', idx: 7 }, { name: 'Pidgeotto', idx: 8 },
  { name: 'Ninetales', form: 'Alolan', idx: 9, types: 'Ice Fairy' }, { name: 'Zigzagoon', form: 'Galarian', idx: 10 }, { name: 'Growlithe', form: 'Hisuian', idx: 11 },
  { name: 'Wooper', form: 'Paldean', idx: 12, quickMove: 'Mud Shot' }, { name: 'Mew', idx: 13 }, { name: 'Mewtwo', idx: 14, chargeMove: 'Psystrike' }, { name: 'Nidoran♀', idx: 15 }
];
const find = q => { const f = typeof a.rosterSearchPredicate === 'function' ? a.rosterSearchPredicate(q, R) : (p => String(p.name).toLowerCase().includes(String(q).toLowerCase().trim())); return R.filter(p => !f || f(p)).map(p => p.idx); };
try {
  t.eq('S1 flabebe finds Flabébé', find('flabebe'), [1]);
  t.eq('S1 flabébé typed with the accent still works', find('flabébé'), [1]);
  t.eq('S1 farfetchd finds Farfetch\'d', find('farfetchd'), [2]);
  t.eq("S1 farfetch'd with the apostrophe still works", find("farfetch'd"), [2]);
  t.eq('S1 "mr mime" finds both Mr. Mime', find('mr mime'), [3, 4]);
  t.eq('S1 "MR. MIME" too', find('MR. MIME'), [3, 4]);
  t.eq('S1 nidoran finds Nidoran♀', find('nidoran'), [15]);
  t.eq('S2 alolan finds the Alolan forms', find('alolan'), [5, 9]);
  t.eq('S2 galarian finds the Galarian forms', find('galarian'), [4, 10]);
  t.eq('S2 hisuian', find('hisuian'), [11]);
  t.eq('S2 paldean', find('paldean'), [12]);
  t.eq('S2 "alola" (the region) too', find('alola'), [5, 9]);
  t.eq('S2 region + species: "alolan raichu"', find('alolan raichu'), [5]);
  t.eq('S2 region + species in any order: "mime galarian"', find('mime galarian'), [4]);
  t.eq('S3 pidgeot finds only Pidgeot', find('pidgeot'), [7]);
  t.eq('S3 mew finds only Mew', find('mew'), [13]);
  t.eq('S3 a partial word still matches by substring', find('pidgeott'), [8]);
  t.eq('S4 a move', find('mud shot'), [12]);
  t.eq('S4 a charged move without the space', find('psystrike'), [14]);
  t.eq('S4 a type', find('fairy'), [9]);
  t.eq('S4 no hit stays empty', find('zzzz'), []);
  t.eq('S4 an empty search filters nothing', typeof a.rosterSearchPredicate === 'function' ? a.rosterSearchPredicate('  ', R) : null, null);
  t.ok('S5 the roster list filters with the predicate', /const searchHit = this\.rosterSearchPredicate\(search, roster\);/.test(SRC) && /if \(searchHit && !searchHit\(p\)\) return false;/.test(SRC));
} catch (e) { t.ok('the checks ran without error', false, e.message); }
t.exit();
