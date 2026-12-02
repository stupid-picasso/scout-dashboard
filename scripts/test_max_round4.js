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

// ---- Best G-Max copy: only Gigantamax copies, the single best per species ----
let n = 1;
const mon = (name, o2) => ({ idx: n++, name, dex: M.resolveDexByName(name), form: '', ivAvg: 80, ...o2 });
const winners = (roster) => { const ctx = bind(['gmaxBestFor'], { roster }), c = { roster }; return roster.filter(p => ctx.gmaxBestFor && ctx.gmaxBestFor(p, c)).map(p => p.idx); };
{
  const r = [mon('Charizard', { ivAvg: 99 }), mon('Charizard', { ivAvg: 70, gigantamax: true }), mon('Charizard', { ivAvg: 75, gigantamax: true }), mon('Machamp', { gigantamax: true }), mon('Pidgey', { gigantamax: true })];
  eq('only Gigantamax copies; one winner per species; higher IV breaks the tie', winners(r), [r[2].idx, r[3].idx]);
}
eq('species-capable but not Gigantamax: no winner', winners([mon('Snorlax'), mon('Venusaur', { ivAvg: 99 })]), []);
{
  const r = [mon('Snorlax', { gigantamax: true, ivAvg: 95, maxAttackLevel: 1 }), mon('Snorlax', { gigantamax: true, ivAvg: 60, maxAttackLevel: 3, maxGuardLevel: 2 }), mon('Snorlax', { gigantamax: true, ivAvg: 99, maxAttackLevel: 3, maxGuardLevel: 2 })];
  eq('Max levels first, then IV', winners(r), [r[2].idx]);
}
{ const r = [mon('Lapras', { gigantamax: true }), mon('Lapras', { gigantamax: true })]; eq('a full tie goes to the lower idx', winners(r), [r[0].idx]); }

// keepFull: a hard reason for the Gigantamax winner only; top-2 Max rule untouched
{
  const FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepFull', 'gmaxBestFor', 'isShadow', 'isPurified', 'needsAppraisal'];
  const stubs = {
    memoDeps: () => 0, raidRoleTypeBest: () => ({ r: {}, s: {} }), sameDeps: (x, y) => x === y, effectiveRosterForMatch() { return this.roster; },
    sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false,
    maxTopFor: (p) => (p.top ? 'Max attacker: top 2 for Fire Max Attacks' : ''), risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null,
    sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null, megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null,
    extraCopyOf: () => null, tierStaleNote: () => null, bestRank: () => 0
  };
  const iv = { atkIV: 5, defIV: 5, staIV: 8 };
  const roster = [mon('Pikachu', { ivAvg: 40, ...iv, top: true }), mon('Pikachu', { ivAvg: 41, ...iv, gigantamax: true }), mon('Pikachu', { ivAvg: 39, ...iv, gigantamax: true }), mon('Snorlax', { ivAvg: 90, ...iv })];
  const ctx = bind(FNS, { ...stubs, roster }); ctx.state = { cutTarget: 300 };
  const c = ctx.keepContext(roster), full = roster.map(p => ctx.keepFull(p, c));
  ok('the best Gigantamax copy has Best G-Max copy as a HARD reason', full[1].hard.indexOf('Best G-Max copy') >= 0 && full[1].soft.indexOf('Best G-Max copy') < 0);
  ok('other Gigantamax copies and plain copies get none', [0, 2, 3].every(i => full[i].all.indexOf('Best G-Max copy') < 0));
  ok('a plain species-capable copy gets no new lock', full[3].hard.indexOf('Best G-Max copy') < 0);
  ok('the soft top-2 Max rule still applies to its own copy', full[0].soft.some(x => /^Max attacker/.test(x)));
  ok('the reason is not soft', !ctx.isSoftKeep('Best G-Max copy'));
}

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
