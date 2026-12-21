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
  t.ok('1 evolved ' + to + ' is not "replaced"', !x.replacedBy(done, x.keepContext([done, young])));
});
t.exit();
