#!/usr/bin/env node
/**
 * test_cp_level_cap.js - the CP reader's candidate search covers every level the game has (up to 51 with a Best Buddy), so a real CP at
 * level 50.5 or 51 is a fit, not "CP cannot be right".
 *   M1 cpCandidatesFor fits a CP+HP at 50, 50.5 and 51   M2 a pattern with a missing digit still finds the real CP at 50.5 / 51
 *   M3 the level list it reports includes 50.5 and 51   M4 a CP that no level can make still does not fit
 * USAGE: node scripts/test_cp_level_cap.js     (MECH_SRC=<path> not supported: it uses the shared loader, run it on a checkout for the old-code proof)
 */
const { loadMechanics, checker } = require('./lib/testkit');
const m = loadMechanics(), t = checker();
const base = m.BASE_STATS[150];
for (const lv of [50, 50.5, 51]) {
  const iv = [15, 15, 15], cp = m.cpFor(base, iv, lv), hp = m.hpFor(base, 15, lv);
  const r = m.cpCandidatesFor([base], { cp, hp });
  t.eq('M1 CP ' + cp + ' / HP ' + hp + ' at level ' + lv + ' fits', r.fits, true);
  const r2 = m.cpCandidatesFor([base], { hp, pattern: String(cp).replace(/\d$/, '?') });
  t.ok('M2 level ' + lv + ': the pattern ' + String(cp).replace(/\d$/, '?') + ' finds ' + cp, r2.cps.includes(cp), r2.cps.slice(0, 8));
}
const lv = m.cpCandidatesFor([base], { cp: m.cpFor(base, [15, 15, 15], 51), hp: m.hpFor(base, 15, 51) }).levels;
t.ok('M3 the searched levels include 50.5 and 51', lv.includes(50.5) && lv.includes(51), [Math.min(...lv), Math.max(...lv)]);
t.eq('M4 an impossible CP does not fit', m.cpCandidatesFor([base], { cp: 99999, hp: 50 }).fits, false);
t.exit();
