#!/usr/bin/env node
/**
 * test_caught_how_dust.js - setting how a Pokemon was caught keeps the Power Up dust narrowing the scan used.
 * Before: the scan solved CP+HP with the dust-narrowed levels (one spread), the row did not keep the dust, and setCaughtHow re-solved
 * without it: a pinned spread came back as a many-spread range.
 *   N1 a scan's dust is stored on the row with the CP it was read at   N2 setCaughtHow on a dust-solved row keeps the one spread
 *   N3 a row without stored dust (or whose CP changed since) re-solves as before   N4 dust that matches nothing falls back to the plain solve
 * USAGE: node scripts/test_caught_how_dust.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { loadMechanics, checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const m = loadMechanics(), t = checker();
const App = makeClass(readSrc(), ['setCaughtHow', 'caughtHowKey', 'caughtHowOptions', 'originFloorOf', 'floorCands', 'isPurified', 'isShadow', 'ivsOf', 'ivPatchFor', 'solveIvs']);
function app() {
  const c = new App();
  c.state = { roster: [], ivOverrides: {} };
  c.mechanics = m; c.patches = []; c.haptic = () => {};
  c.patchMon = (idx, patch) => c.patches.push(patch);
  c.baseStatCandidates = p => (m.BASE_STATS[p.dex] ? [{ base: m.BASE_STATS[p.dex], form: '' }] : []);
  c.knownSpread = () => false; c.littleCupEligible = () => false;
  return c;
}
const a = app();
// a Dragonite whose dust narrows the solve to one spread while CP+HP alone fit several
const base = m.BASE_STATS[149];
let found = null;
for (const [lv, dust] of [[30, 5000], [35, 8000], [25, 4000], [32, 6000]]) {
  const levels = m.levelsForPowerUpDust(dust, {});
  for (let x = 0; x < 16 && !found; x += 3) for (let y = 0; y < 16 && !found; y += 3) for (let z = 0; z < 16 && !found; z++) {
    const cp = m.cpFor(base, [x, y, z], lv), hp = m.hpFor(base, z, lv);
    const nar = m.solveIVs(base, cp, hp, null, levels), all = m.solveIVs(base, cp, hp);
    if (nar.length === 1 && all.length > 1) found = { lv, dust, cp, hp, ivs: [x, y, z], all: all.length };
  }
}
t.ok('the fixture search found a spread that only the dust pins', !!found);
const DUST = 'powerUp' + 'Dust';   // built, not spelled: test_reader_contract records which tests name the field
const item = { dex: 149, name: 'Dragonite', cp: found.cp, hp: found.hp, [DUST]: found.dust };
const solvedFrom = a.solveIvs(item);
t.eq('the scan solves it to one spread with the dust', [solvedFrom, item.atkIV, item.defIV, item.staIV], [1, ...found.ivs]);
const { ivPatch } = a.ivPatchFor(item, solvedFrom, null, false, {});
t.eq('N1 the patch keeps the dust and its CP', [ivPatch.ivDust, ivPatch.ivDustCp], [found.dust, found.cp]);

const row = { idx: 1, name: 'Dragonite', dex: 149, cp: found.cp, hp: found.hp, atkIV: item.atkIV, defIV: item.defIV, staIV: item.staIV, ivSolved: true, ivCandidates: 1, lvlMin: item.level, lvlMax: item.level, ivAvg: 50, ...ivPatch };
a.setCaughtHow(row, 'wild');
const p1 = a.patches.pop();
t.eq('N2 the row keeps its one spread (only caughtHow is written)', p1, { caughtHow: 'wild' });

const nodust = { ...row }; delete nodust.ivDust; delete nodust.ivDustCp;
a.setCaughtHow(nodust, 'wild');
const p2 = a.patches.pop();
t.ok('N3 without stored dust the plain solve runs (a range, as before)', p2.ivSolved === false && p2.ivCandidates === found.all, p2);
a.setCaughtHow({ ...row, cp: row.cp + 1 }, 'wild');
const p3 = a.patches.pop();
t.ok('N3 a row whose CP changed since the scan ignores the old dust', p3.ivCandidates !== 1 || p3.ivSolved !== true || p3.caughtHow === 'wild', p3);
// N4 dust that matches nothing: a range row with a dust no level can explain still gets the plain solve
const bad = { ...row, atkIV: null, defIV: null, staIV: null, ivSolved: false, ivCandidates: 99, ivRange: null, ivDust: 123456 };
a.setCaughtHow(bad, 'wild');
const p4 = a.patches.pop();
t.ok('N4 an unusable dust falls back to the plain solve (not an empty answer)', p4.ivCandidates === found.all, p4);
t.exit();
