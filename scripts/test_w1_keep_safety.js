#!/usr/bin/env node
/** test_w1_keep_safety.js - keep / transfer safety: evolved copies keep protection, second move / powered up / 96%+ copies are kept,
 *  power-up advice needs a league use, traded copies are not re-traded, six raid copies, spare Legendaries are "trade first". */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(__dirname, '..', 'Scout Dashboard.dc.html'), 'utf8'), m = loadMechanics(), t = checker();
// The whole app class, run without a browser.
const from = SRC.indexOf('class Component extends DCLogic {'), code = SRC.slice(from, SRC.indexOf('</script>', from));
const App = new Function('DCLogic', 'window', 'localStorage', code + '\nreturn Component;')(class { setState(s) { Object.assign(this.state, s); } }, { PokemonMechanics: m }, { getItem: () => null, setItem: () => {} });
let nextIdx = 1;
const mon = (name, ivs, o) => {
  const [a, d, s] = ivs;
  return { idx: nextIdx++, name, dex: m.resolveDexByName(name), form: '', ivMeasured: true, atkIV: a, defIV: d, staIV: s, ivAvg: (a + d + s) / 45 * 100, cp: 500, hp: 100, shadowPurified: '0', great: { rankPct: 50 }, ultra: { rankPct: 50 }, little: { rankPct: 0 }, ...o };
};
function app(roster, over, state) {
  const x = new App();
  Object.defineProperty(x, 'mechanics', { value: m, writable: true, configurable: true });
  x.state = { cutTarget: 3000, roster, ...state };
  x.effectiveRosterForMatch = () => roster;
  Object.assign(x, over);
  return x;
}
const all = (x, p) => x.keepFull(p, x.keepContext(x.effectiveRosterForMatch())).all;

// 1. A copy that still has to evolve (candy on hand) does not strip the evolved copy.
[['Zubat', 'Crobat', ''], ['Vulpix', 'Ninetales', 'Alolan'], ['Grimer', 'Muk', ''], ['Cubone', 'Marowak', ''], ['Tinkatink', 'Tinkaton', ''], ['Machop', 'Machamp', '']].forEach(([from, to, form]) => {
  const rank = r => ({ great: { rankPct: r, evolvesTo: to } });
  const done = mon(to, [1, 14, 14], { form, cp: 1490, ...rank(95) });
  const young = mon(from, [0, 15, 15], { form, cp: 300, ...rank(99) });
  const x = app([done, young], {
    evoChainNames: q => (q.name === from ? [from, to] : [to]), evoInfoFor: q => (q.name === from ? { to, chainReady: true } : null),
    goodLeagues: q => [{ lk: 'great', rank: q.great.rankPct, to: to.toLowerCase(), form: '', tierRank: 0 }], masterBestFor: () => null
  });
  const best = p => all(x, p).some(r => /^Best Great League copy/.test(r));
  t.ok('1 evolved ' + to + ' stays with a candy-ready ' + from, best(done), all(x, done));
  t.ok('1 the ' + from + ' is still kept too', best(young), all(x, young));
  const lesser = mon(from, [15, 0, 0], { form, cp: 290, ...rank(92) });
  const y = app([done, young, lesser], { evoChainNames: x.evoChainNames, evoInfoFor: x.evoInfoFor, goodLeagues: x.goodLeagues, masterBestFor: () => null });
  t.eq('1 a lesser ' + from + ' is still replaced by the better ' + from, (y.replacedBy(lesser, y.keepContext([done, young, lesser])) || {}).q === young, true);
  t.ok('1 evolved ' + to + ' is not "replaced"', !x.replacedBy(done, x.keepContext([done, young])));
});
// 2. A second charge move is a hard keep; a copy powered to level 30+ is a soft keep the spare-copy rule does not strip.
{
  const base = { evoChainNames: q => [q.name], goodLeagues: () => [], masterBestFor: () => null, hasRaidRole: () => false };
  const spares = () => [[10, 11, 12], [9, 9, 9], [8, 8, 8], [1, 1, 1], [2, 2, 2]].map(v => mon('Zubat', v, { lvlMin: 15, lvlMax: 15 }));
  const roster = spares(), two = roster[3], up = roster[4];
  Object.assign(two, { chargeMove: 'Sludge Bomb', chargeMove2: 'Shadow Ball' });
  Object.assign(up, { lvlMin: 30, lvlMax: 30 });
  const x = app(roster, base), c = x.keepContext(roster);
  t.ok('2 second move is a hard keep', x.keepFull(two, c).hard.includes('Second charge move unlocked'), x.keepFull(two, c));
  t.ok('2 level 30 is a soft keep', x.keepFull(up, c).soft.includes('Powered up to level 30+'), x.keepFull(up, c));
  t.ok('2 level 30 spare is not offered', !x.transferCandidates().some(r => r.p === up));
  t.ok('2 a plain spare still is', x.transferCandidates().some(r => r.p === roster[2]));
}
// 3. Power-up and second-move advice needs a good league or a Master use.
{
  const rank = { great: { rankPct: 99 }, chargeMove: 'Sludge Bomb' };
  const none = mon('Zubat', [1, 14, 14], rank), league = mon('Azumarill', [1, 14, 14], rank), master = mon('Dragonite', [15, 15, 15], rank);
  const x = app([none, league, master], {
    bestRank: () => 99, goodLeagues: q => (q === league ? [{ lk: 'great', rank: 99, to: 'azumarill', form: '', tierRank: 0 }] : []),
    masterBestFor: q => (q === master ? { tier: 'S' } : null), evolvesToName: () => null
  });
  const plan = x.buildOptimizePlan([none, league, master]), ids = a => a.map(p => p.name).sort();
  t.eq('3 power-up list', ids(plan.powerUp), ['Azumarill', 'Dragonite']);
  t.eq('3 second-move list', ids(plan.needsSecondMove), ['Azumarill', 'Dragonite']);
}
// 4. A copy that came from a trade is not suggested for another one.
{
  const roster = [[14, 14, 14], [1, 2, 3], [3, 2, 1]].map(v => mon('Zubat', v));
  roster[1].caughtHow = 'tradeGood';
  const x = app(roster, { tradeKeepReasons: () => [] });
  t.eq('4 traded copy skipped', x.tradeSuggestions(roster).groups.flatMap(g => g.rows.map(r => r.idx)), [roster[2].idx]);
}
// 5. Up to six raid-role copies of a species stay.
{
  const roster = [9, 8, 7, 6, 5, 4, 3, 2].map(v => mon('Machamp', [v, v, v]));
  const x = app(roster, { goodLeagues: () => [], masterBestFor: () => null, hasRaidRole: () => true, raidProfile: () => null, attackerCeilingOf: q => q.atkIV, risingReason: () => null, tagKeepReason: () => null, cupKeepMap: () => new Map(), maxTopFor: () => null });
  const c = x.keepContext(roster);
  t.eq('5 six raid copies kept', roster.filter(p => x.keepFull(p, c).all.length).map(p => p.atkIV), [9, 8, 7, 6, 5, 4]);
}
// 6. A copy ranked 96%+ for a league is at least a soft keep, spare copies included.
{
  const roster = [[10, 11, 12], [1, 2, 3], [3, 2, 1], [2, 2, 2]].map(v => mon('Zubat', v));
  roster[2].great = { rankPct: 97 };
  const x = app(roster, { goodLeagues: () => [], masterBestFor: () => null, hasRaidRole: () => false, bestRank: q => q.great.rankPct }), c = x.keepContext(roster);
  t.eq('6 96%+ spare is a soft keep', x.keepFull(roster[2], c).soft, ['PvP rank 96%+']);
  t.ok('6 and is not offered', !x.transferCandidates().some(r => r.p === roster[2]));
}
// 7. A spare Legendary is "trade first" and never in a transfer string.
{
  const roster = [[10, 11, 12], [9, 9, 9], [1, 2, 3], [3, 2, 1]].map((v, i) => mon('Mewtwo', v, { cp: 1000 + i })).concat([[5, 5, 5], [1, 1, 1]].map((v, i) => mon('Zubat', v, { cp: 100 + i })));
  const x = app(roster, { goodLeagues: () => [], masterBestFor: () => null, hasRaidRole: () => false, bestRank: () => 0, risingReason: () => null, tagKeepReason: () => null, cupKeepMap: () => new Map(), maxTopFor: () => null });
  const spare = roster[2], b = x.buildTransferBatches(), strings = b.batches.map(q => q.text).join(' ');
  t.ok('7 listed as trade first', (b.tradeFirst || []).some(r => r.p === spare && /^Trade first/.test(r.why)), b);
  t.ok('7 not in any string', !/mewtwo/.test(strings), strings);
  t.ok('7 nor in any batch or by-hand list', !b.batches.some(q => q.pokemon.some(p => p.name === 'Mewtwo')) && !b.manual.some(r => r.p.name === 'Mewtwo'));
  t.ok('7 other species still are', /zubat/.test(strings), strings);
  t.ok('7 not in the plan transfer pool', !x.transferSafePool(roster, x.keepContext(roster), { r: {}, s: {} }, () => true).includes(spare));
}
t.exit();
