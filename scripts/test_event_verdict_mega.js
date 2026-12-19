#!/usr/bin/env node
/**
 * test_event_verdict_mega.js - a Mega or Primal in the events feed is judged from the species the owner has.
 * Before: "Mega Latios" was looked up as a species of that exact name, so an owner of Latios was told "You own none." and SKIP, and an
 * owner whose IVs were not measured read "Your best is under 90%" (a claim nobody had measured).
 *   M1 Mega / Primal names (and X / Y suffixes) find the owned base species   M2 the card still names the Mega
 *   M3 not owned: still "You own none"   M4 unmeasured IVs say so, not "under 90%"   M5 a plain name behaves as before
 * USAGE: node scripts/test_event_verdict_mega.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const App = makeClass(SRC, ['eventSpeciesVerdict']);
function mk(roster, best) {
  const a = new App();
  a.mechanics = {
    TIER_RANK: { S: 0, A: 1, B: 2, C: 3 },
    pvpTierFor: (name, _f, lg) => (lg === 'ultra' && /^(latios|charizard|kyogre)$/.test(name) ? { tier: 'A', score: 80 } : null),
    leagueOf: () => ({ name: 'Ultra League' }),
    movepoolFor: () => null
  };
  a.effectiveRosterForMatch = () => roster;
  a.pvpBest = p => (best === null ? null : { rank: best });
  a.evoInfoFor = () => null;
  a.raidProfile = () => null;
  return a;
}
const text = v => v.lines.join(' | ');
try {
  const own = [{ name: 'Latios', idx: 1 }];
  const m1 = mk(own, 95).eventSpeciesVerdict('Mega Latios');
  t.ok('M1 "Mega Latios" finds the Latios you own', !/You own none/.test(text(m1)) && /You own 1/.test(text(m1)), text(m1));
  t.ok('M1 and it is not a SKIP', m1.verdict !== 'SKIP', m1.verdict);
  t.eq('M1 Primal and X / Y forms too', ['Primal Kyogre', 'Mega Charizard X', 'mega charizard y'].map((n, i) => /You own 1/.test(text(mk([{ name: ['Kyogre', 'Charizard', 'Charizard'][i] }], 95).eventSpeciesVerdict(n)))), [true, true, true]);
  t.eq('M2 the card still names the Mega', m1.name, 'Mega Latios');
  t.ok('M2 and says what it is judged from', /Latios/.test(m1.lines[0]) && /Mega/.test(m1.lines[0]), m1.lines[0]);
  const none = mk([{ name: 'Pikachu' }], 95).eventSpeciesVerdict('Mega Latios');
  t.ok('M3 not owned: "You own none."', /You own none/.test(text(none)), text(none));
  t.eq('M3 and a good species is worth hunting', none.verdict, 'HUNT');
  const un = mk(own, null).eventSpeciesVerdict('Mega Latios');
  t.ok('M4 unmeasured IVs: says IVs not measured', /IVs not measured/.test(text(un)), text(un));
  t.ok('M4 and does not claim the best is under 90%', !/under 90%/.test(text(un)), text(un));
  const low = mk(own, 70).eventSpeciesVerdict('Latios');
  t.ok('M5 a measured 70% still says under 90%', /under 90%/.test(text(low)), text(low));
  t.ok('M5 a plain name still works', /You own 1/.test(text(mk(own, 95).eventSpeciesVerdict('Latios'))));
  t.eq('M5 "mega" inside a name is left alone', mk([{ name: 'Meganium' }], 95).eventSpeciesVerdict('Meganium').lines.some(l => /You own 1/.test(l)), true);
} catch (e) { t.ok('the checks ran without error', false, e.message); }
t.exit();
