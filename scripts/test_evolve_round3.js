#!/usr/bin/env node
/**
 * test_evolve_round3.js - the third evolve audit, on the real method source of Scout Dashboard.dc.html and pokemon-mechanics.js:
 *   B1 evolveQueue shares one candy pool per game-master candy family (Wurmple/Silcoon/Cascoon, Galarian Zigzagoon/Linoone)
 *   B2 an evolution item is a count (Applin: 20 of its Maple item), not "at least 1"; an unlogged count stays unknown
 *   B3 a Purified Pokemon pays candyCostPurified where it differs (Magikarp 360, Dratini 22), at every step of its chain
 *   B4 evolutionInfoFor matches names the way resolveDexByName does (curly apostrophe, no dot, Nidoran-f, Type-null)
 *   B5 the time and orientation gates: Cosmoem day/night, Dusk Rockruff, Inkay upside down
 * USAGE: node scripts/test_evolve_round3.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();

function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state) {
  const ctx = { mechanics: m, state: state || {}, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
const EVO_FNS = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoBranchOptions', 'evoInfoFor', 'chainCandyCost', 'evolveBlocked', 'needsAppraisal', 'ivsOf', 'isShadow', 'evolvesToName'];
let nextIdx = 1;
const mon = (name, o) => ({ idx: nextIdx++, name, form: '', ...o });
const evoCtx = (candy, items) => make(EVO_FNS, { candyStockFor: () => ({ candy, xlCandy: null }), pvpFormName: p => p.name }, { evoTable: {}, evolutionItems: items || {}, completedIds: [] });

// ---- B1: one pool per candy family ----------------------------------------------------------------------------------
function queueOf(roster, pool) {
  const ctx = make([...EVO_FNS, 'evolveQueue'], {
    candyStockFor: () => ({ candy: pool, xlCandy: null }), pvpFormName: p => p.name, effectiveRosterForMatch: () => roster, keepContext: () => ({}),
    keepReasons: () => ['kept'], eventHeldIds: () => new Set(), bestRank: () => 0, littleCupRisk: () => false,
    evolveValueOf: p => ({ value: p.score || 10, iv: 0, bonus: 0, measured: false, why: '' })
  }, { evoTable: {}, evolutionItems: {}, completedIds: [] });
  return ctx.evolveQueue();
}
(function b1() {
  const wurmple = [mon('Wurmple', { score: 10 }), mon('Silcoon', { score: 20 }), mon('Cascoon', { score: 30 })];
  const need = wurmple.map(p => make(EVO_FNS, { candyStockFor: () => ({ candy: 999 }), pvpFormName: p => p.name }, {}).evoInfoFor(p).need);
  t.eq('B1 the line needs 12 + 50 + 50 = 112 candy', need.reduce((a, b) => a + b, 0), 112);
  const q = queueOf(wurmple, 100);
  t.eq('B1 a pool of 100 funds only two of Wurmple, Silcoon, Cascoon (112 needed)', q.length, 2);
  t.eq('B1 they share one pool', [...new Set(q.map(r => r.candyPool))], [100]);
  t.eq('B1 the pool is spent in score order: Cascoon, then Silcoon', q.map(r => r.p.name), ['Cascoon', 'Silcoon']);
  const gal = [mon('Zigzagoon', { form: 'Galarian', score: 10 }), mon('Linoone', { form: 'Galarian', score: 20 })];
  t.eq('B1 Galarian Zigzagoon + Linoone with 110 (125 needed): only one is fundable', queueOf(gal, 110).length, 1);
  t.eq('B1 with 125 both are fundable', queueOf(gal, 125).length, 2);
})();

// ---- B2: an item is a count -----------------------------------------------------------------------------------------
(function b2() {
  const applin = pick => mon('Applin', { evoPick: pick });
  const info = (items, pick) => evoCtx(999, items).evoInfoFor(applin(pick));
  const a5 = info({ sweetApple: 5 }, 'Appletun');
  t.eq('B2 5 Sweet Apples are not enough for Appletun (20 needed)', [a5.itemReady, a5.itemNeed, a5.ready], [false, 20, false]);
  const a20 = info({ sweetApple: 20 }, 'Appletun');
  t.eq('B2 20 Sweet Apples are enough', [a20.itemReady, a20.ready], [true, true]);
  t.eq('B2 Tart Apple has its own 20', [info({ tartApple: 19 }, 'Flapple').itemReady, info({ tartApple: 20 }, 'Flapple').itemReady], [false, true]);
  const unk = info({}, 'Appletun');
  t.eq('B2 an unlogged count is unknown, as before', [unk.itemHave, unk.itemReady, unk.ready], [null, null, null]);
  t.eq('B2 an item that costs 1 (Kirlia, Sinnoh Stone) still needs one', [evoCtx(999, { sinnohStone: 0 }).evoInfoFor(mon('Kirlia', { gender: 'male', evoPick: 'Gallade' })).itemReady, evoCtx(999, { sinnohStone: 1 }).evoInfoFor(mon('Kirlia', { gender: 'male', evoPick: 'Gallade' })).itemReady], [false, true]);
  const ctx = evoCtx(999, { sweetApple: 5, tartApple: 20, syrupyApple: 3 });
  t.eq('B2 the default Applin branch is the one the bag can pay for', ctx.evoDefaultOf(applin()), 'Flapple');
})();

// ---- B3: Purified discount ------------------------------------------------------------------------------------------
(function b3() {
  const need = (name, o) => evoCtx(999).evoInfoFor(mon(name, o)).need;
  t.eq('B3 Magikarp costs 400, Purified 360', [need('Magikarp'), need('Magikarp', { shadowPurified: '2' }), need('Magikarp', { shadowPurified: 2 })], [400, 360, 360]);
  t.eq('B3 Dratini costs 25, Purified 22', [need('Dratini'), need('Dratini', { shadowPurified: '2' })], [25, 22]);
  t.eq('B3 a Shadow (not Purified) pays the full cost', need('Magikarp', { shadowPurified: '1' }), 400);
  t.eq('B3 a species with no discount is unchanged (Azurill)', [need('Azurill'), need('Azurill', { shadowPurified: '2' })], [25, 25]);
  t.eq('B3 a branch row carries its own Purified cost (Gloom 100 -> 90)', [need('Gloom', { evoPick: 'Vileplume' }), need('Gloom', { evoPick: 'Vileplume', shadowPurified: '2' })], [100, 90]);
  t.eq('B3 the whole chain is discounted (Dratini 25 + 100 -> 22 + 90)', [evoCtx(999).chainCandyCost(mon('Dratini')), evoCtx(999).chainCandyCost(mon('Dratini', { shadowPurified: '2' }))], [125, evoCtx(999).chainCandyCost(mon('Dratini', { shadowPurified: '2' }))]);
  t.ok('B3 the Purified chain is cheaper than the normal one', evoCtx(999).chainCandyCost(mon('Dratini', { shadowPurified: '2' })) < 125);
  const costs = m.EVOLUTION_COSTS || { purified: {} };
  t.ok('B3 only discounts that differ are carried', Object.keys(costs.purified).every(k => m.evolutionInfoFor(k.split('|')[0], k.split('|')[1]) == null || costs.purified[k] < m.evolutionInfoFor(k.split('|')[0], k.split('|')[1]).candy));
  t.ok('B3 the generated block stays small', JSON.stringify(costs).length < 6000, JSON.stringify(costs).length);
})();

// ---- B4: names are normalised like resolveDexByName -------------------------------------------------------------------
(function b4() {
  const to = (n, f) => { const r = m.evolutionInfoFor(n, f); return r && r.to; };
  t.eq('B4 curly-apostrophe Galarian Farfetch’d', to('Farfetch’d', 'Galarian'), 'Sirfetch\'d');
  t.eq('B4 Mime Jr without the dot', to('Mime Jr', ''), 'Mr. Mime');
  t.eq('B4 Mr Mime Galarian without the dot', to('Mr Mime', 'Galarian'), 'Mr. Rime');
  t.eq('B4 Nidoran-f', to('Nidoran-f', ''), 'Nidorina');
  t.eq('B4 Type-null', to('Type-null', ''), 'Silvally');
  t.eq('B4 the exact spellings still resolve', [to("farfetch'd", 'galarian'), to('mime jr.', ''), to('mr. mime', 'galarian'), to('Nidoran♀', ''), to('type: null', '')], ["Sirfetch'd", 'Mr. Mime', 'Mr. Rime', 'Nidorina', 'Silvally']);
  t.eq('B4 plain Mr Mime (no evolution) is still null', to('Mr Mime', ''), null);
  t.eq('B4 an unknown name is still null', to('Notamon', ''), null);
  t.eq('B4 the same through evoInfoFor', evoCtx(999).evoInfoFor(mon('Mime Jr')) && evoCtx(999).evoInfoFor(mon('Mime Jr')).to, 'Mr. Mime');
})();

// ---- B5: time and orientation gates -------------------------------------------------------------------------------
(function b5() {
  const info = (n, o) => { const i = evoCtx(999).evoInfoFor(mon(n, o)); return i && [i.req, i.ready]; };
  t.eq('B5 Cosmoem -> Solgaleo needs daytime', info('Cosmoem', { evoPick: 'Solgaleo' }), ['needs daytime', false]);
  t.eq('B5 Cosmoem -> Lunala needs night', info('Cosmoem', { evoPick: 'Lunala' }), ['needs night', false]);
  t.eq('B5 Dusk Rockruff needs dusk', info('Rockruff', { form: 'Dusk' }), ['needs dusk', false]);
  t.eq('B5 Inkay needs the phone held upside down', info('Inkay'), ['needs the phone held upside down', false]);
  t.eq('B5 plain Rockruff (day or night, one species) is not given a dusk need', (info('Rockruff') || [])[0] || null, null);
  t.eq('B5 Eevee\'s task branches keep their own text', info('Eevee', { evoPick: 'Sylveon' })[0], 'needs a special task');
})();

t.exit();
