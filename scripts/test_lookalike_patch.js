#!/usr/bin/env node
/**
 * test_lookalike_patch.js - renaming a look-alike species (Metang that is really Meltan) re-solves only what the solver guessed.
 *   O1 a typed (manual), measured or appraised spread is kept   O2 a guessed row with several fits gets the range and level span
 *   O3 a guessed row with one fit is pinned as before
 * USAGE: node scripts/test_lookalike_patch.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { loadMechanics, checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const m = loadMechanics(), t = checker();
const App = makeClass(readSrc(), ['lookalikePatch']);
const a = new App(); a.mechanics = m;
const base = m.BASE_STATS[808];
const look = { real: 'Meltan', dex: 808 };
const cp = m.cpFor(base, [10, 11, 12], 20), hp = m.hpFor(base, 12, 20);
const all = m.solveIVs(base, cp, hp);
t.ok('the fixture has several fits', all.length > 1, all.length);
const row = { idx: 1, name: 'Metang', dex: 375, cp, hp, atkIV: 10, defIV: 11, staIV: 12, ivAvg: 73, lvlMin: 20, lvlMax: 20 };
const keeps = patch => !('atkIV' in patch) && !('ivRange' in patch) && !('ivSolved' in patch) && patch.name === 'Meltan' && patch.dex === 808;
t.ok('O1 a typed spread is kept', keeps(a.lookalikePatch({ ...row, ivManual: true }, look)), a.lookalikePatch({ ...row, ivManual: true }, look));
t.ok('O1 a measured spread is kept', keeps(a.lookalikePatch({ ...row, ivMeasured: true }, look)));
t.ok('O1 an appraisal-narrowed row is kept', keeps(a.lookalikePatch({ ...row, apprStars: 3 }, look)));
const pa = a.lookalikePatch(row, look);
const lv = all.map(c => c.level);
t.eq('O2 a guessed row clears the spread and records the candidate range and level span', [pa.atkIV, pa.ivSolved, pa.ivCandidates, pa.ivRange, pa.lvlMin, pa.lvlMax], [null, false, all.length, m.candidateRange(all), Math.min(...lv), Math.max(...lv)]);
// one fit: a spread the CP/HP pins
let one = null;
for (let x = 0; x < 16 && !one; x++) for (let y = 0; y < 16 && !one; y++) for (let z = 0; z < 16 && !one; z++) { const c = m.cpFor(base, [x, y, z], 30), h = m.hpFor(base, z, 30); if (m.solveIVs(base, c, h).length === 1) one = { cp: c, hp: h, ivs: [x, y, z] }; }
if (one) { const pp = a.lookalikePatch({ ...row, cp: one.cp, hp: one.hp }, look); t.eq('O3 one fit is pinned', [pp.atkIV, pp.defIV, pp.staIV, pp.ivSolved, pp.ivCandidates], [...one.ivs, true, 1]); }
else t.ok('O3 (skipped: no single-fit spread found)', true);
t.exit();
