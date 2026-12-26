// "Keep or transfer": the verdict reader.js gives each appraisal, ranked with the app's own pokemon-mechanics.js. The
// mechanics are loaded into a bare context (no document, fetch or timers), as the app loads them into JavaScriptCore.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { checker } = require('./lib/testkit');
const createReader = require('../native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js');
const t = checker();
const root = path.join(__dirname, '..');
const bare = {};
bare.window = bare;
vm.createContext(bare);
vm.runInContext('function Event() {} window.dispatchEvent = function () {};', bare);
vm.runInContext(fs.readFileSync(path.join(root, 'pokemon-mechanics.js'), 'utf8'), bare);
const M = bare.PokemonMechanics;
t.ok('the mechanics load without a page', !!M && !!M.spreadStanding && !!M.masterSpreadOk, typeof M);

const W = 1206, H = 2622;
const line = (text, x, y, w = 0.2, h = 0.016) => ({ t: text, x: x - w / 2, y: y - h / 2, w, h });
const appraisal = (name, cp, hp, weight) => [line('CP' + cp, 0.5, 0.1), line(name, 0.5, 0.41, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.47, 0.3), line(weight, 0.18, 0.56),
  line('Attack', 0.17, 0.73, 0.12), line('Defense', 0.17, 0.773, 0.12), line('HP', 0.14, 0.816, 0.06)];
function bar(v) {   // a 200 x 24 RGB grid: three segments of five steps
  const out = [];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 200; x++) {
    const seg = Math.floor(x / 68), at = (x - seg * 68) / 64, on = at < 1 && seg < 3;
    out.push(...(!on ? [255, 255, 255] : seg * 5 + at * 5 < v ? (v === 15 ? [201, 132, 134] : [225, 171, 103]) : [224, 224, 224]));
  }
  return out;
}
const DEX = n => M.resolveDexByName(n);
const names = ['Snorunt', 'Glalie', 'Froslass', 'Vulpix', 'Tornadus', 'Sableye', 'Azurill', 'Marill', 'Azumarill', 'Zubat'];
const species = {};
names.forEach(n => { species[n] = [M.BASE_STATS[DEX(n)]]; });
const evolves = { Snorunt: ['Glalie', 'Froslass'], Azurill: ['Marill', 'Azumarill'], Marill: ['Azumarill'] };
const best = { Snorunt: 45, Vulpix: 45, Sableye: 45, Azurill: 45, Azumarill: 45, Zubat: 45 };
// The HP and CP a Pokemon of these IVs has at a level.
const at = (name, iv, level) => { const b = M.BASE_STATS[DEX(name)], m = M.CPM[level];
  return { hp: Math.max(10, Math.floor((b[2] + iv[2]) * m)), cp: Math.max(10, Math.floor((b[0] + iv[0]) * Math.sqrt(b[1] + iv[1]) * Math.sqrt(b[2] + iv[2]) * m * m / 10)) }; };
const reader = (keep = {}) => { const r = createReader(); r.useMechanics(M);
  r.setData({ species, cpm: Object.values(M.CPM), keep: { iv: 90, maxLevel: M.getPvpMaxLevel(), evolves, best, special: { Tornadus: 'legendary' }, ...keep } }); r.setMode('keep'); return r; };
// Its page, then two frames of its appraisal. -> [word, why, the reader's answer]
function judge(r, name, iv, level, o = {}) {
  const s = at(name, iv, level), page = appraisal(name, o.cp || s.cp, s.hp, o.weight || '5.7kg');
  if (o.page !== false) r.feed([...page.slice(0, 4), ...(o.extra || [])], W, H, {});
  let v;
  for (let i = 0; i < 2; i++) v = r.feed(page, W, H, { bars: iv.map(bar) });
  const k = v.keeps[v.keeps.length - 1];
  return [k && k.word, k && k.why, v];
}

// The owner's catches, with the CP and HP the game showed.
const seen = (name, cp, hp, iv, weight) => { const r = reader(), page = appraisal(name, cp, hp, weight); r.feed(page.slice(0, 4), W, H, {}); let v; for (let i = 0; i < 2; i++) v = r.feed(page, W, H, { bars: iv.map(bar) });
  return [v.keeps[0].word, v.keeps[0].why]; };
t.eq('Sableye 829, 14/12/15: the IV bar', seen('Sableye', 829, 90, [14, 12, 15], '15.99kg'), ['KEEP', '91% IV']);
t.eq('Tornadus 1802: legendary', seen('Tornadus', 1802, 119, [12, 15, 12], '82.15kg'), ['KEEP', 'legendary']);
// Top 205 is taken as asked, also in a league the species cannot grow into (Snorunt stays under 1100 CP).
t.eq('Snorunt 370, 15/11/12: rank 87 in Great', seen('Snorunt', 370, 77, [15, 11, 12], '12.82kg'), ['KEEP', 'PvP Great as Snorunt']);
t.eq('Vulpix 177, 8/11/6: nothing to keep it for', seen('Vulpix', 177, 45, [8, 11, 6], '10.33kg'), ['TRANSFER', '56% IV']);

// PvP: the same spread the app's own ranking puts in the best 205 of 4096, found through the evolutions.
const rankOf = (name, iv, lk) => Math.round(M.spreadStanding(M.BASE_STATS[DEX(name)], iv, lk, false).topPct * 40.96);
const spreads = [];
for (let a = 0; a <= 15; a++) for (let d = 0; d <= 15; d++) for (let h = 0; h <= 15; h++) spreads.push([a, d, h]);
const good = spreads.find(iv => iv[0] + iv[1] + iv[2] < 36 && rankOf('Azumarill', iv, 'great') <= 205 && rankOf('Azurill', iv, 'great') > 205 && rankOf('Azurill', iv, 'ultra') > 205 && rankOf('Marill', iv, 'great') > 205);
const poor = spreads.find(iv => iv[0] === 15 && iv[1] < 8 && iv[2] < 8 && ['Azurill', 'Marill', 'Azumarill'].every(n => rankOf(n, iv, 'great') > 205 && rankOf(n, iv, 'ultra') > 205));
let v = judge(reader(), 'Azurill', good, 10);
t.eq('a top Great spread for what it evolves into: keep', v.slice(0, 2), ['KEEP', 'PvP Great as Azumarill']);
t.eq('the verdict is announced once, with no other sound', [v[2].verdict, v[2].ding], ['KEEP', undefined]);
t.eq('and a poor one: transfer', judge(reader(), 'Azurill', poor, 10).slice(0, 2), ['TRANSFER', Math.round(poor.reduce((a, b) => a + b) * 100 / 45) + '% IV']);

// Every doubt is CHECK.
const low = [15, 2, 3];
const wrong = reader(), own = at('Zubat', low, 20), wp = appraisal('Zubat', own.cp, own.hp, '5.7kg');
wrong.feed(wp.slice(0, 4), W, H, {});
let w; for (let i = 0; i < 2; i++) w = wrong.feed(wp, W, H, { bars: [1, 2, 3].map(bar) });
t.eq('bars that do not give its CP and HP', [w.keeps[0].word, w.keeps[0].why], ['CHECK', 'name, CP, HP and IVs do not match']);
t.eq('its page was not seen', judge(reader(), 'Zubat', low, 20, { page: false }).slice(0, 2), ['CHECK', 'open its page first: shiny not seen']);
t.eq('unless the owner turned that off', judge(reader({ careful: false }), 'Zubat', low, 20, { page: false })[0], 'TRANSFER');
t.eq('a location card on its page', judge(reader(), 'Zubat', low, 20, { extra: [line('LOCATION', 0.5, 0.9)] }).slice(0, 2), ['CHECK', 'maybe special background']);
t.eq('a lucky one is kept', judge(reader(), 'Zubat', low, 20, { extra: [line('LUCKY POKÉMON', 0.5, 0.52, 0.4)] }).slice(0, 2), ['KEEP', 'lucky']);
t.eq('a roster copy without IVs', judge(reader({ unrated: { Zubat: true } }), 'Zubat', low, 20).slice(0, 2), ['CHECK', 'a copy in your roster has no IVs']);
let r = reader();
const unsure = bar(2.5);
const s = at('Zubat', low, 20), pg = appraisal('Zubat', s.cp, s.hp, '5.7kg');
r.feed(pg.slice(0, 4), W, H, {});
for (let i = 0; i < 2; i++) v = r.feed(pg, W, H, { bars: [bar(15), unsure, bar(3)] });
t.eq('bars in doubt', [v.keeps[0].sure, v.keeps[0].word], [false, 'CHECK']);

// The best copy of its species: none yet, then only a better one.
r = reader({ best: {} });
t.eq('the first of its species today', judge(r, 'Zubat', low, 20).slice(0, 2), ['KEEP', 'first of its species']);
t.eq('a worse one after it', judge(r, 'Zubat', [10, 2, 3], 20, { weight: '6.1kg' })[0] !== 'KEEP' || rankOf('Zubat', [10, 2, 3], 'great') <= 205, true);
t.eq('a better one after it', judge(r, 'Zubat', [15, 12, 3], 20, { weight: '7.2kg' }).slice(0, 2), ['KEEP', 'your best Zubat']);
t.eq('the window: the word and why', r.panel('keep'), ['KEEP', 'Zubat · your best Zubat']);
t.ok('the copied list has the verdicts', r.text().startsWith('verdict,why,name,cp,hp,atk,def,sta,sure\nKEEP,first of its species,Zubat'), r.text());
const again = createReader(); again.useMechanics(M); again.setMode('keep'); again.load(r.save());
t.eq('kept over a restart, apart from the IV reads', [again.view().keeps.length, again.view().ivs.length], [3, 0]);
t.eq('the window text is never read back', createReader().parse([line('TRANSFER', 0.5, 0.45, 0.3, 0.04), line('KEEP', 0.5, 0.5)], W, H).name, undefined);

const slow = reader({ evolves: { Snorunt: ['Glalie', 'Froslass'] } }), t0 = Date.now();
judge(slow, 'Snorunt', [2, 3, 4], 20);
console.log('one verdict with two evolutions: ' + (Date.now() - t0) + ' ms' + (process.execArgv.includes('--jitless') ? ' without a JIT' : ''));
t.exit();
