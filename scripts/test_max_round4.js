#!/usr/bin/env node
/**
 * test_max_round4.js - Max round 4: the hand-kept MAX_GMAX list checked against the generated MAX_MOVE_IDS block (the game master has
 * G-Max move templates but no species list, so species stay hand-curated), the "Best G-Max copy" keep rule, the "can Gigantamax" evolve
 * note, and Max Guard / Max Spirit levels in maxRating. R4_SRC=<path> and R4_MECH=<path> point it at older copies (to prove it fails there).
 *
 * USAGE: node scripts/test_max_round4.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.R4_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const MECH = fs.readFileSync(process.env.R4_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8');
const mctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
vm.createContext(mctx); vm.runInContext(MECH, mctx);
const M = mctx.window.PokemonMechanics;
const t = checker(), eq = t.eq, ok = t.ok;

function methodOf(name) {
  const m = new RegExp('\\n  (?:async )?' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return undefined;   // an older source without the method: the checks below then fail instead of the file crashing
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const bind = (names, extra) => { const ctx = { mechanics: M, state: {}, ...extra }; names.forEach(n => { const f = methodOf(n); if (f) ctx[n] = f.bind(ctx); }); return ctx; };

// ---- block integrity: every hand-listed G-Max move is a G-Max template of the generated MAX_MOVE_IDS block, with the same type ----
const slug = s => String(s).toLowerCase().replace(/^g-?max\s+/, '').replace(/[^a-z]/g, '');
const gm = M.MAX_MOVE_IDS.gmax;
const bySlug = {}; gm.forEach(r => { bySlug[slug(String(r[2]).replace(/^gmax_/, ''))] = r; });
const species = Object.keys(M.MAX_GMAX);
ok('MAX_GMAX has species', species.length >= 17);
eq('every MAX_GMAX move is a G-Max template of the game master block', species.filter(s => !bySlug[slug(M.MAX_GMAX[s][0])]), []);
eq('and has the template\'s type', species.filter(s => { const r = bySlug[slug(M.MAX_GMAX[s][0])]; return r && r[1] !== M.MAX_GMAX[s][1]; }), []);
eq('no two species share a move', new Set(species.map(s => M.MAX_GMAX[s][0])).size, species.length);
eq('every G-Max species is also on the Dynamax list', species.filter(s => !M.isMaxSeedSpecies(s)), []);
eq('maxBaseName is exported', typeof M.maxBaseName, 'function');

// ---- maxRating: Guard and Spirit levels, modestly ----
const base = [186, 179, 186], ivs = [10, 10, 10];
const o = { moveType: 'Fire', ownTypes: ['Fire'], defenderTypes: ['Grass'], attackLevel: 3, incoming: 1 };
const r0 = M.maxRating(base, ivs, 40, o), rSame = M.maxRating(base, ivs, 40, { ...o, guardLevel: 0, spiritLevel: 0 });
eq('no Guard / Spirit levels leaves the score as it was', rSame.score, r0.score);
const rG = M.maxRating(base, ivs, 40, { ...o, guardLevel: 3 }), rS = M.maxRating(base, ivs, 40, { ...o, spiritLevel: 3 }), rB = M.maxRating(base, ivs, 40, { ...o, guardLevel: 3, spiritLevel: 3 });
ok('Guard 3 raises the score', rG.score > r0.score);
ok('Spirit 3 raises the score', rS.score > r0.score);
ok('both raise it more', rB.score > rG.score && rB.score > rS.score);
ok('but modestly (under 10%)', rB.score / r0.score < 1.1);
ok('damage is untouched', rB.damage === r0.damage);
const a = M.maxRating(base, [15, 15, 15], 40, { ...o, guardLevel: 0 }), b = M.maxRating(base, [0, 0, 0], 40, { ...o, guardLevel: 3, spiritLevel: 3 });
ok('a 15/15/15 against 0/0/0 outweighs full Guard + Spirit', a.score > b.score);
eq('equal levels keep the order', M.maxRating(base, [15, 15, 15], 40, { ...o, guardLevel: 2, spiritLevel: 2 }).score > M.maxRating(base, [14, 14, 14], 40, { ...o, guardLevel: 2, spiritLevel: 2 }).score, true);
ok('levels are clamped', M.maxRating(base, ivs, 40, { ...o, guardLevel: 99, spiritLevel: 99 }).score === rB.score);

// ---- Best G-Max copy ----
let n = 1;
const mon = (name, o2) => ({ idx: n++, name, dex: M.resolveDexByName(name), form: '', ivAvg: 80, ...o2 });
const ctxFor = (roster) => bind(['gmaxBestFor'], { roster });
{
  const roster = [mon('Charizard', { ivAvg: 90 }), mon('Charizard', { ivAvg: 70, gigantamax: true }), mon('Charizard', { ivAvg: 99 }), mon('Machamp'), mon('Pidgey')];
  const ctx = ctxFor(roster), c = { roster };
  const w = roster.filter(p => ctx.gmaxBestFor && ctx.gmaxBestFor(p, c)).map(p => p.idx);
  eq('Gigantamax copy beats a higher-IV plain copy; one winner per species', w, [roster[1].idx, roster[3].idx]);
  eq('a species without a G-Max Move never wins', ctx.gmaxBestFor && ctx.gmaxBestFor(roster[4], c), false);
}
{
  const roster = [mon('Snorlax', { ivAvg: 95, maxAttackLevel: 1 }), mon('Snorlax', { ivAvg: 60, maxAttackLevel: 3, maxGuardLevel: 2 }), mon('Snorlax', { ivAvg: 99, maxAttackLevel: 3, maxGuardLevel: 2 })];
  const ctx = ctxFor(roster), c = { roster };
  eq('then Max levels, then IV', roster.filter(p => ctx.gmaxBestFor && ctx.gmaxBestFor(p, c)).map(p => p.idx), [roster[2].idx]);
}
{
  const roster = [mon('Lapras', { ivAvg: 80 }), mon('Lapras', { ivAvg: 80 })];
  const ctx = ctxFor(roster), c = { roster };
  eq('a full tie goes to the lower idx', roster.filter(p => ctx.gmaxBestFor && ctx.gmaxBestFor(p, c)).map(p => p.idx), [roster[0].idx]);
}

// NOTE: the 'Best G-Max copy' hard keep reason is deliberately not wired into keepFull (it breaks KEEP-03 / WHY-02 in qa_e2e_b.js; owner decision).
ok('gmaxBestFor is not a keep reason yet (existing QA rosters unchanged)', !/Best G-Max copy'\)/.test(SRC));

// ---- can Gigantamax note ----
{
  const ctx = bind(['gmaxEvolveNote']);
  const f = ctx.gmaxEvolveNote;
  eq('target that can Gigantamax', f && f({ name: 'Charmander' }, 'Charizard'), 'Charizard can Gigantamax (G-Max Wildfire)');
  eq('current form that can Gigantamax', f && f({ name: 'Pikachu' }, 'Raichu'), 'can Gigantamax (G-Max Volt Crash)');
  eq('neither', f && f({ name: 'Pidgey' }, 'Pidgeotto'), null);
  eq('no evolution target, current form can', f && f({ name: 'Snorlax' }, null), 'can Gigantamax (G-Max Replenish)');
}
ok('the app passes Guard / Spirit levels to maxRating', /guardLevel: info\.guard, spiritLevel: info\.spirit/.test(SRC));
ok('the evolve row and the detail carry the note', /this\.gmaxEvolveNote\(row\.p, row\.evo\.to\)/.test(SRC) && /gmaxNote: this\.gmaxEvolveNote\(p, evoInfo\.to\)/.test(SRC));

t.exit(t.pass + ' passed, ' + t.fail + ' failed');
