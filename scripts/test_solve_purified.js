#!/usr/bin/env node
/**
 * test_solve_purified.js - solveIvs reads the Power Up dust with the right cost multiplier: shadowPurified '1' is a Shadow (x1.2) and only '2' / 2
 * is Purified (x0.9). Before: a Shadow row without the scan's shadow flag was read as Purified, so its dust matched no level and the solve ran unnarrowed.
 *   P1 a shadowPurified '1' row is solved with the Shadow dust cost   P2 '2' and 2 are Purified   P3 '0' and no field are plain
 * USAGE: node scripts/test_solve_purified.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { loadMechanics, checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const m = loadMechanics(), t = checker();
const App = makeClass(readSrc(), ['solveIvs', 'floorCands', 'originFloorOf', 'caughtHowKey', 'caughtHowOptions', 'isPurified']);
const a = new App(); a.mechanics = m; a.state = {};
a.baseStatCandidates = p => (m.BASE_STATS[p.dex] ? [{ base: m.BASE_STATS[p.dex], form: '' }] : []);
const base = m.BASE_STATS[149];
// the dust a given status shows at a level: found by asking the table which dust values map to that level for that status
const dustFor = (lv, st) => { for (let d = 200; d <= 20000; d += 100) { const L = m.levelsForPowerUpDust(d, st); if (L && L.length && L.includes(lv)) return { d, L }; } return null; };
let case1 = null;
for (const lv of [25, 30, 35, 20]) {
  const sh = dustFor(lv, { shadow: true }), pu = dustFor(lv, { purified: true });
  if (!sh) continue;
  for (let x = 0; x < 16 && !case1; x += 2) for (let y = 0; y < 16 && !case1; y += 2) for (let z = 0; z < 16 && !case1; z++) {
    const cp = m.cpFor(base, [x, y, z], lv), hp = m.hpFor(base, z, lv);
    const nar = m.solveIVs(base, cp, hp, null, sh.L), all = m.solveIVs(base, cp, hp);
    const asPurified = m.levelsForPowerUpDust(sh.d, { purified: true });
    if (nar.length && nar.length < all.length && !(asPurified && asPurified.length && asPurified.some(l => sh.L.includes(l)))) case1 = { lv, cp, hp, dust: sh.d, narrowed: nar.length, all: all.length };
  }
}
t.ok('the fixture search found a Shadow dust that only the Shadow cost narrows', !!case1);
const solved = status => { const it = { dex: 149, name: 'Dragonite', cp: case1.cp, hp: case1.hp, ['powerUp' + 'Dust']: case1.dust, ...status }; a.solveIvs(it); return it._solvedCount; };
t.eq('P1 shadowPurified "1" narrows with the Shadow cost', solved({ shadowPurified: '1' }), case1.narrowed);
t.eq('P1 the numeric 1 too', solved({ shadowPurified: 1 }), case1.narrowed);
t.eq('P1 the scan\'s own shadow flag still works', solved({ shadow: true }), case1.narrowed);
t.eq('P3 a plain row does not narrow with a Shadow dust', solved({ shadowPurified: '0' }), case1.all);
t.eq('P3 no field is plain', solved({}), case1.all);
const pl = m.levelsForPowerUpDust(case1.dust, { purified: true }), pn0 = pl && pl.length ? m.solveIVs(base, case1.cp, case1.hp, null, pl) : [], pc = pn0.length ? pn0 : m.solveIVs(base, case1.cp, case1.hp);   // a level filter that fits nothing falls back to the plain solve
const kept = pc.filter(c => c.atkIV >= 2 && c.defIV >= 2 && c.staIV >= 2), pn = (kept.length ? kept : pc).length;   // a Purified copy has IVs of 2 or more

t.ok('P2 the fixture dust reads differently as Purified than as Shadow', pn !== case1.narrowed, [pn, case1.narrowed]);
t.eq('P2 "2" is read with the Purified cost', solved({ shadowPurified: '2' }), pn);
t.eq('P2 the numeric 2 too', solved({ shadowPurified: 2 }), pn);
t.exit();
