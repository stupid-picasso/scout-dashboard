#!/usr/bin/env node
/**
 * test_pvp_over_cap_note.js — when the rank source drops an evolved form that is over a league's cap at the current level (a Meltan at L25 cannot be a
 * Great League Melmetal), the evolve queue still warns that evolving now would land over the cap, from the overCapForm / overCapRank the rank carries.
 * Methods are extracted from Scout Dashboard.dc.html (withEvoRanks and evolveValueOf run for real) against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_over_cap_note.js     (OVERCAP_SRC / OVERCAP_MECH run it against another copy of the page / mechanics source)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.OVERCAP_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(process.env.OVERCAP_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
  return vctx.window.PokemonMechanics;
})();
const t = checker();
function method(name) {
  const re = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm');
  const mt = re.exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
const ctx = { mechanics: m, state: { pvpMaxLevel: 50, evoTable: {} } };
['evoChainNames', 'evoChainNamesRaw', 'evoWalkOf', 'evoBranchMap', 'evoFormBase', 'evolvedFormFits', 'withEvoRanks', 'evolveBlocked', 'keepRules', 'evalLevelOf',
  'evolveValueOf', 'pvpFormName'].forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
Object.assign(ctx, {
  evoPickOf: () => null, isShadow: () => false, ivsOf: p => [p.atkIV, p.defIV, p.staIV], needsAppraisal: () => false, leagueUsable: () => true, leagueBestFor: () => [],
  pvpAssess: (p, lk) => p[lk] && Number.isFinite(p[lk].rankPct) ? { rank: p[lk].rankPct, tier: 'S', tierRank: 0 } : null
});
const dex = n => m.resolveDexByName(n);
const mon = (name, ivs, lv, o) => ({ idx: name, name, dex: dex(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], lvlMin: lv, lvlMax: lv, cp: 700, great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, ...o });
const noteFor = p => ctx.evolveValueOf(ctx.withEvoRanks(p)).capNote;

// The QA EVOLVE-02 fixture: Meltan CP 714, L25, 3/15/15, stored Great Melmetal 98. Great drops Melmetal (CP 2443 at L25), Ultra keeps it.
const meltan = mon('Meltan', [3, 15, 15], 25, { cp: 714, great: { rankPct: 98, evolvesTo: 'Melmetal' } });
const r = ctx.withEvoRanks(meltan);
t.ok('Meltan L25: the Great rank no longer names Melmetal', r.great.evolvesTo !== 'Melmetal', r.great);
t.ok('Meltan L25: the Great rank remembers the dropped form', r.great.overCapForm === 'Melmetal' && r.great.overCapRank >= 85, r.great);
t.ok('Meltan L25: Ultra still names Melmetal (2443 fits 2500) and drops nothing', r.ultra.evolvesTo === 'Melmetal' && r.ultra.overCapForm === undefined, r.ultra);
const n = noteFor(meltan);
t.ok('Meltan L25: the evolve value warns about the Great League cap', /over the Great League cap of 1500/.test(n || ''), n);
t.ok('the note gives the evolved CP', /CP 2443/.test(n || ''), n);
// Mankey: Primeape is over at L29, so Annihilape is dropped with it; the note names the best dropped form's rank
const mankey = mon('Mankey', [4, 12, 12], 29, { cp: 876, great: { rankPct: 97.9, evolvesTo: 'Annihilape' } });
t.ok('Mankey L29 is warned', /over the Great League cap/.test(noteFor(mankey) || ''), noteFor(mankey));
// no warning when nothing was dropped
t.eq('Mankey L10 (everything fits) has no note', noteFor(mon('Mankey', [4, 12, 12], 10, { cp: 300 })), null);
const unk = { ...mon('Mankey', [4, 12, 12], null), lvlMin: undefined, lvlMax: undefined };
t.eq('level unknown has no note', noteFor(unk), null);
t.eq('a final form has no note', noteFor(mon('Azumarill', [1, 15, 14], 20, { cp: 900 })), null);
t.exit();
