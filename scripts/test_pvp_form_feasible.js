#!/usr/bin/env node
/**
 * test_pvp_form_feasible.js — a league rank and the "Power up or evolve" plan only name an evolved form that still fits under the league's CP cap at
 * the level the Pokemon is at now. A Mankey CP 876 at L29 is a CP 1769 Primeape already, so it can never be a Great League Annihilape; levels do not go down.
 * Over-cap forms are dropped from that league only (Ultra and Master keep them when they fit). Unknown level, same-form rows, Little and Master behave as before.
 * Methods are extracted from Scout Dashboard.dc.html and run against the real pokemon-mechanics.js tables.
 *   node scripts/test_pvp_form_feasible.js     (FEASIBLE_SRC / FEASIBLE_MECH run it against another copy of the page / mechanics source)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.FEASIBLE_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(process.env.FEASIBLE_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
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
// The one-line methods (evolveBlocked has a body of its own; the rest are stubbed).
const NAMES = ['evoChainNames', 'evoChainNamesRaw', 'evoWalkOf', 'evoBranchMap', 'evoFormBase', 'evolvedFormFits', 'withEvoRanks', 'evolveBlocked', 'keepRules',
  'evalLevelOf', 'powerUpPlanFor', 'pvpFormName', 'baseStatsOf'];
function makeCtx() {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, evoTable: {} } };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, { evoPickOf: () => null, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], baseStatsOf: p => m.BASE_STATS[p.dex] });
  // Against a page without the new methods (origin/main) the checks must fail on behaviour, not crash: these stand in for what that page did.
  if (!ctx.evolvedFormFits) ctx.evolvedFormFits = () => true;
  if (!ctx.evoFormBase) ctx.evoFormBase = (p, name) => m.BASE_STATS[String(name).toLowerCase() === String(p.name).toLowerCase() ? p.dex : m.resolveDexByName(name)];
  if (!ctx.powerUpPlanFor) ctx.powerUpPlanFor = (p, lk, band, cupRule) => {
    const form = ctx.pvpFormName(p, lk), same = form.toLowerCase() === p.name.toLowerCase();
    const base = same ? m.BASE_STATS[p.dex] : m.BASE_STATS[m.resolveDexByName(form)], ivs = ctx.ivsOf(p);
    const target = m.maxLevelUnderCap(base, ivs, band.cap), cp = m.cpFor(base, ivs, target);
    return same && cp <= p.cp ? null : { form, sameForm: same, target, cpAt: cp, lv: p.lvlMin };
  };
  return ctx;
}
const ctx = makeCtx();
const dexOf = n => m.resolveDexByName(n);
const mon = (name, ivs, lv, o) => ({ idx: name + ivs.join('/') + lv, name, dex: dexOf(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], lvlMin: lv, lvlMax: lv, cp: 800, ...o });
// A copy as the importers write it: every league rank is the Pokemon's own species (a placeholder) or the trusted export's evolved form.
const withStored = (p, g, u) => ({ ...p, great: { rankPct: 50, evolvesTo: g || p.name }, ultra: { rankPct: 50, evolvesTo: u || p.name } });
const cpAt = (name, ivs, lv, form) => m.cpFor(ctx.evoFormBase({ name: 'x', dex: dexOf(name), form }, name), ivs, lv);

// ---- The owner's wrongly listed rows: (species, IVs, level) -> the form that is over the Great cap at that level
const GREAT = [['Mankey', [4, 12, 12], 29, 'Annihilape'], ['Piplup', null, 30, 'Empoleon'], ['Mudkip', null, 27, 'Swampert'], ['Flabebe', null, 24, 'Florges'],
  ['Meltan', null, 19, 'Melmetal'], ['Wingull', [4, 13, 13], 28, 'Pelipper'], ['Clefairy', null, 25, 'Clefable'], ['Jangmo-o', null, 18, 'Kommo-o']];
const ULTRA = [['Pawniard', [10, 14, 14], 30, 'Kingambit'], ['Pawniard', [10, 14, 14], 29, 'Kingambit'], ['Pawniard', [10, 14, 14], 26, 'Kingambit']];
GREAT.forEach(([name, ivs, lv, form]) => {
  const p = mon(name, ivs || [8, 13, 13], lv);
  const over = cpAt(form, [p.atkIV, p.defIV, p.staIV], lv);
  t.ok(name + ' L' + lv + ' as ' + form + ' is over 1500 (test data sanity)', over > 1500, over);
  t.ok(name + ' L' + lv + ': ' + form + ' does not fit Great', ctx.evolvedFormFits(p, form, 'great') === false);
  t.ok(name + ' L' + lv + ': the chain keeps itself', ctx.evolvedFormFits(p, name, 'great') === true);
  const out = ctx.withEvoRanks(withStored(p, form, form));
  t.ok(name + ' L' + lv + ': Great rank no longer names ' + form, out.great.evolvesTo !== form, out.great.evolvesTo);
  t.ok(name + ' L' + lv + ': Great rank names a form that fits', ctx.evolvedFormFits(p, out.great.evolvesTo, 'great'), out.great.evolvesTo);
  // also from a placeholder rank (nothing stored): the best-ranked chain form must still be a feasible one
  const out2 = ctx.withEvoRanks(withStored(p));
  t.ok(name + ' L' + lv + ': placeholder rank does not pick ' + form, out2.great.evolvesTo !== form, out2.great.evolvesTo);
});
ULTRA.forEach(([name, ivs, lv, form]) => {
  const p = mon(name, ivs, lv);
  const cp = cpAt(form, ivs, lv);
  t.ok(name + ' L' + lv + ': ' + form + ' is over 2500 (sanity)', cp > 2500, cp);
  t.ok(name + ' L' + lv + ': ' + form + ' does not fit Ultra', ctx.evolvedFormFits(p, form, 'ultra') === false);
  t.ok(name + ' L' + lv + ': ' + form + ' still fits Master (no cap)', ctx.evolvedFormFits(p, form, 'master') === true);
  const out = ctx.withEvoRanks(withStored(p, null, form));
  t.ok(name + ' L' + lv + ': Ultra rank no longer names ' + form, out.ultra.evolvesTo !== form, out.ultra.evolvesTo);
});

// ---- Mankey: Primeape (1769 at L29) is already over, so the later Annihilape is dropped with it; at L10 both fit Great
const mankey = mon('Mankey', [4, 12, 12], 29);
t.ok('Mankey L29 -> Primeape is over 1500', cpAt('Primeape', [4, 12, 12], 29) > 1500);
t.ok('Mankey L29: Primeape does not fit Great', ctx.evolvedFormFits(mankey, 'Primeape', 'great') === false);
t.ok('intermediate stage over the cap drops the later form (Annihilape)', ctx.evolvedFormFits(mankey, 'Annihilape', 'great') === false);
const mankeyLow = mon('Mankey', [4, 12, 12], 10);
t.ok('Mankey L10 may still become Primeape in Great', ctx.evolvedFormFits(mankeyLow, 'Primeape', 'great') === true);
t.ok('Mankey L10 may still become Annihilape in Great', ctx.evolvedFormFits(mankeyLow, 'Annihilape', 'great') === true, cpAt('Annihilape', [4, 12, 12], 10));
t.ok('Mankey L10 chain for Great is unchanged', ctx.withEvoRanks(withStored(mankeyLow, 'Annihilape', null)).great.evolvesTo === 'Annihilape');
t.ok('Mankey L29 fits Ultra up to Primeape (1769 < 2500)', ctx.evolvedFormFits(mankey, 'Primeape', 'ultra') === true);
t.ok('Mankey L29 Annihilape (2546) is over Ultra too', ctx.evolvedFormFits(mankey, 'Annihilape', 'ultra') === false);
// a level range uses its minimum
t.ok('a level range judges at its minimum', ctx.evolvedFormFits({ ...mankey, lvlMin: 10, lvlMax: 29 }, 'Annihilape', 'great') === true);
t.ok('a range whose minimum is over still drops', ctx.evolvedFormFits({ ...mankey, lvlMin: 28, lvlMax: 30 }, 'Primeape', 'great') === false);

// ---- Unchanged behaviour
const unk = { ...mon('Mankey', [4, 12, 12], null), lvlMin: undefined, lvlMax: undefined };
t.ok('level unknown keeps every form', ctx.evolvedFormFits(unk, 'Annihilape', 'great') === true && ctx.evolvedFormFits(unk, 'Primeape', 'great') === true);
t.ok('level unknown: the rank still names the best form as before', ctx.withEvoRanks(withStored(unk, 'Annihilape', null)).great.evolvesTo === 'Annihilape');
t.ok('same form always fits', ctx.evolvedFormFits(mon('Gligar', [15, 15, 15], 30), 'Gligar', 'great') === true);
t.ok('Little and Master are never narrowed', ctx.evolvedFormFits(mankey, 'Annihilape', 'master') === true);
t.ok('Little cap is applied to its own cap only (Primeape over 500 at L29)', ctx.evolvedFormFits(mankey, 'Primeape', 'little') === false);
const little = ctx.withEvoRanks({ ...withStored(mankey), little: { rankPct: 70, evolvesTo: 'Mankey' } });
t.eq('withEvoRanks leaves the Little rank alone', little.little, { rankPct: 70, evolvesTo: 'Mankey' });
// a same-form copy: rank stays judged as itself (no evolution in its line)
const dragapult = mon('Azumarill', [1, 15, 14], 20);
const az = ctx.withEvoRanks(withStored(dragapult));
t.ok('a copy that already is its final form keeps its own name', az.great.evolvesTo === 'Azumarill');
// "Ready now" rows that evolve over the cap
[['Magmar', 'Magmortar', 1248], ['Misdreavus', 'Mismagius', 1266], ['Sneasel', 'Sneasler', 1490, 'Hisuian'], ['Gligar', 'Gliscor', 1336]].forEach(([n, to, cp, form]) => {
  // level from the CP (the lowest level whose CP at these IVs reaches it)
  const ivs = [10, 12, 12], base = ctx.evoFormBase({ name: n, dex: dexOf(n), form }, n);
  let lv = null; for (let l = 1; l <= 50; l += 0.5) { if (m.cpFor(base, ivs, l) >= cp) { lv = l; break; } }
  const p = mon(n, ivs, lv, { form, cp });
  t.ok(n + ' CP ' + cp + ': ' + to + ' does not fit Great', ctx.evolvedFormFits(p, to, 'great') === false, { lv, over: cpAt(to, ivs, lv, form) });
  t.ok(n + ': the Great rank does not name ' + to, ctx.withEvoRanks(withStored(p, to, null)).great.evolvesTo !== to);
});

// ---- Alolan Vulpix: the evolved form is judged on the ALOLAN Ninetales stats, not Kanto's
const vulpix = mon('Vulpix', [10, 14, 14], 20, { form: 'Alolan', cp: 700 });
const alolaBase = m.BASE_STATS_BY_FORM[dexOf('Ninetales') + '_alola'];
t.ok('Alolan Ninetales has its own base stats', !!alolaBase && alolaBase.join() !== m.BASE_STATS[dexOf('Ninetales')].join());
t.eq('evoFormBase gives the Alolan Ninetales stats', ctx.evoFormBase(vulpix, 'Ninetales'), alolaBase);
t.eq('evoFormBase gives the Kanto Ninetales stats without a form', ctx.evoFormBase({ name: 'Vulpix', dex: dexOf('Vulpix') }, 'Ninetales'), m.BASE_STATS[dexOf('Ninetales')]);

// ---- powerUpPlanFor (the Power up or evolve plan)
const band = { floor: 1300, cap: 1500 };
const planFor = (p, to) => ctx.powerUpPlanFor({ ...p, great: { rankPct: 95, evolvesTo: to || p.name } }, 'great', band, null);
GREAT.forEach(([name, ivs, lv, form]) => {
  const p = mon(name, ivs || [8, 13, 13], lv);
  t.eq(name + ' L' + lv + ': no power up plan to ' + form, planFor(p, form), null);
});
ULTRA.forEach(([name, ivs, lv, form]) => {
  const p = mon(name, ivs, lv);
  t.eq(name + ' L' + lv + ': no Ultra plan to ' + form, ctx.powerUpPlanFor({ ...p, ultra: { rankPct: 95, evolvesTo: form } }, 'ultra', { floor: 2300, cap: 2500 }, null), null);
});
const lowPlan = planFor(mankeyLow, 'Annihilape');
t.ok('Mankey L10 still gets an Annihilape plan', !!lowPlan && lowPlan.form === 'Annihilape' && lowPlan.cpAt <= 1500 && lowPlan.target > 10, lowPlan);
const same = planFor(mon('Azumarill', [1, 15, 14], 20, { cp: 900 }));
t.ok('a same-form copy keeps its plan', !!same && same.sameForm && same.cpAt > 900, same);
t.ok('an evolved row at or past the target level is skipped', planFor(mon('Mankey', [4, 12, 12], 10), 'Annihilape') !== null && ctx.powerUpPlanFor({ ...mon('Gible', [15, 15, 15], 31), great: { rankPct: 99, evolvesTo: 'Gabite' } }, 'great', band, null) === null);
const upv = ctx.powerUpPlanFor({ ...vulpix, great: { rankPct: 95, evolvesTo: 'Ninetales' } }, 'great', band, null);
t.ok('Alolan Vulpix plan is computed on the Alolan Ninetales base', !!upv && upv.cpAt === m.cpFor(alolaBase, [10, 14, 14], upv.target), upv);
t.ok('Alolan plan differs from the Kanto stat line', !upv || upv.cpAt !== m.cpFor(m.BASE_STATS[dexOf('Ninetales')], [10, 14, 14], upv.target));
t.ok('level unknown keeps the plan', !!ctx.powerUpPlanFor({ ...unk, great: { rankPct: 95, evolvesTo: 'Annihilape' } }, 'great', band, null));

t.exit();
