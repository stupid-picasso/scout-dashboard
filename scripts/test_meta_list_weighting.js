#!/usr/bin/env node
/**
 * test_meta_list_weighting.js - how scripts/build_meta_list.js scores the sim rank: the four PvPoke-like shield cases, the 250 best PvPoke
 * species as opponents weighted 1/sqrt(PvPoke rank), the Shadow Attack in the Charged Move tie-break, and the rank agreement with PvPoke
 * that this bought (measured on three PvPoke snapshots, 2026-11-23, 12-01 and 12-18: Great 0.27 -> 0.40 to 0.46, Ultra 0.37 to 0.40 ->
 * 0.42 to 0.49, little 0.66 -> 0.70, Master 0.83 -> 0.88). It does not claim more: PvPoke's own six score parts reproduce its top-150
 * Great order only to about 0.5.
 *   node scripts/test_meta_list_weighting.js
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const B = require('./build_meta_list');

const t = checker();
const m = loadMechanics();
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'meta_list_fixture.json'), 'utf8'));
const HOL = 'rankings/holiday/overall/rankings-1500.json';
const gmBy = {}; FX.gamemaster.pokemon.forEach(p => { gmBy[p.speciesId] = p; });

// ---- the scoring recipe ----
t.eq('recipe: shield cases 0v0, 1v1, 0v1, 2v1 (PvPoke closers, leads, attackers, chargers)', B.CASES, [[0, 0], [1, 1], [0, 1], [2, 1]]);
t.ok('recipe: 250 opponents, 150 ranked, weight exponent 0.5', B.OPP_MAX === 250 && B.POOL_MAX === 150 && B.OPP_EXP === 0.5, [B.OPP_MAX, B.POOL_MAX, B.OPP_EXP]);
t.ok('pool: poolRows takes a size and the default stays 150', B.poolRows(FX.rankings[HOL], gmBy, null, 1500, 5).length === 5 && B.poolRows(FX.rankings[HOL], gmBy, null, 1500).length <= 150);

// ---- roundRobin on a fake simulator with a known answer ----
// rating(a vs b) = 500 + 100 (a - b) + 10 (their shields - my shields): the two sides of a fight add up to 1000, as in the real sim.
{
  const fake = { pvpSimulate: (a, b, sa, sb) => ({ rating: 500 + 100 * (a.k - b.k) + 10 * (sb - sa) }) };
  const F = [0, 1, 2, 3].map(k => ({ k }));
  const out = B.roundRobin(fake, F, 2);
  t.ok('roundRobin: only the ranked fighters get a score (2 of 4)', out.length === 2, out.length);
  const exp = i => {
    let s = 0, w = 0;
    for (let j = 0; j < 4; j++) {
      if (j === i) continue;
      const wj = 1 / Math.sqrt(j + 1), r = B.CASES.reduce((a, [sa, sb]) => a + 500 + 100 * (i - j) + 10 * (sb - sa), 0) / B.CASES.length;
      s += wj * r; w += wj;
    }
    return s / w;
  };
  t.ok('roundRobin: weighted mean over the four cases, opponent j counts 1/sqrt(j+1), self excluded, the unranked opponents count', [0, 1].every(i => Math.abs(out[i] - exp(i)) < 1e-9), [out, exp(0), exp(1)]);
}

// ---- shadow Attack in the Charged Move tie-break (PvPoke uses the effective Attack) ----
{
  const rows = FX.rankings[HOL], sh = rows.find(r => /_shadow$/.test(r.speciesId) && r.moveset && r.stats), pl = rows.find(r => !/_shadow$/.test(r.speciesId) && r.moveset && r.stats && gmBy[r.speciesId]);
  const a = B.fighterOf(m, sh, gmBy), b = B.fighterOf(m, pl, gmBy);
  t.ok('shadow: a Shadow fighter breaks Charged Move ties with its boosted Attack, once', a && Math.abs(a.atk / sh.stats.atk - 1.2) < 1e-9 && a.cmp === a.atk, a && [a.atk, a.cmp, sh.stats.atk]);
  t.ok('shadow: a plain fighter is unchanged', b && b.cmp === b.atk && b.atk === pl.stats.atk, b && [b.atk, b.cmp]);
}

// ---- the committed list reaches the measured agreement ----
// Floors sit under the three-snapshot minimum (Great 0.40, Ultra 0.42, little 0.70, Master 0.88) and over the old recipe (0.27, 0.37 to 0.40,
// 0.66, 0.83), so a return to the plain 0v0/1v1/2v2 equal average fails here.
const D = JSON.parse(fs.readFileSync(path.join(path.dirname(__dirname), 'data', 'meta_signals.json'), 'utf8'));
const FLOOR = { great: 0.35, ultra: 0.40, little: 0.68, master: 0.86 };
Object.keys(FLOOR).forEach(k => t.ok('file: ' + k + ' rank correlation with PvPoke is at least ' + FLOOR[k], D.leagues[k] && D.leagues[k].rho >= FLOOR[k], D.leagues[k] && D.leagues[k].rho));
t.exit();
