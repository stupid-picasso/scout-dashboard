// "Keep or transfer" with the owner's final rules: a verdict from the appraisal alone, one best copy per species per
// league, earlier verdicts changed by a better catch, and game searches for what is to go.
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
const appraisal = (name, cp, hp, weight, height = '0.58m') => [line('CP' + cp, 0.5, 0.1), line(name, 0.5, 0.41, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.47, 0.3), line(weight, 0.18, 0.56), ...(height ? [line(height, 0.82, 0.56)] : []),
  line('Attack', 0.17, 0.73, 0.12), line('Defense', 0.17, 0.773, 0.12), line('HP', 0.14, 0.816, 0.06)];
function bar(v) {   // a 200 x 24 RGB grid: three segments of five steps
  const out = [];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 200; x++) {
    const seg = Math.floor(x / 68), at = (x - seg * 68) / 64, on = at < 1 && seg < 3;
    out.push(...(!on ? [255, 255, 255] : seg * 5 + at * 5 < v ? (v === 15 ? [201, 132, 134] : [225, 171, 103]) : [224, 224, 224]));
  }
  return out;
}
const top = page => page.filter(l => !/^(Attack|Defense|HP)$/.test(l.t));   // the Pokemon's own page
const DEX = n => M.resolveDexByName(n);
const names = ['Wooper', 'Quagsire', 'Snorunt', 'Glalie', 'Froslass', 'Vulpix', 'Tornadus', 'Sableye', 'Azurill', 'Marill', 'Azumarill', 'Zubat', 'Swampert'];
const species = {};
names.forEach(n => { species[n] = [M.BASE_STATS[DEX(n)]]; });
const evolves = { Snorunt: ['Glalie', 'Froslass'], Azurill: ['Marill', 'Azumarill'], Marill: ['Azumarill'] };
const best = { Snorunt: 45, Vulpix: 45, Sableye: 45, Azurill: 45, Azumarill: 45, Zubat: 45 };
// The HP and CP a Pokemon of these IVs has at a level.
const at = (name, iv, level) => { const b = M.BASE_STATS[DEX(name)], m = M.CPM[level];
  return { hp: Math.max(10, Math.floor((b[2] + iv[2]) * m)), cp: Math.max(10, Math.floor((b[0] + iv[0]) * Math.sqrt(b[1] + iv[1]) * Math.sqrt(b[2] + iv[2]) * m * m / 10)) }; };
const reader = (keep = {}) => { const r = createReader(); r.useMechanics(M, bare.ScoutKeep);
  r.setData({ species, cpm: Object.values(M.CPM), keep: { line: 43, maxLevel: M.getPvpMaxLevel(), evolves, best, special: { Tornadus: 'legendary' }, ...keep } }); r.setMode('keep'); return r; };
// Its page, then two frames of its appraisal. -> [word, why, the reader's answer]
function judge(r, name, iv, level, o = {}) {
  const s = at(name, iv, level), page = appraisal(name, o.cp || s.cp, s.hp, o.weight || '5.7kg', o.height);
  if (o.page !== false) r.feed([...top(page), ...(o.extra || [])], W, H, {});
  let v;
  for (let i = 0; i < 2; i++) v = r.feed(page, W, H, { bars: iv.map(bar) });
  const k = v.keeps[v.keeps.length - 1];
  return [k && k.word, k && k.why, v];
}

const run = (keep = {}) => { const r = createReader(); r.useMechanics(M, bare.ScoutKeep);
  r.setData({ species, cpm: Object.values(M.CPM), keep: { final: true, line: 43, maxLevel: 50, evolves: {}, best: { Vulpix: 45, Zubat: 45 }, ...keep } }); r.setMode('keep'); return r; };
const look = (r, name, iv, level, weight) => judge(r, name, iv, level, { page: false, weight });
const words = v => v.keeps.map(k => k.word);
t.eq('no page needed: transfer', look(run(), 'Vulpix', [8, 11, 6], 20).slice(0, 2), ['TRANSFER', '56% IV']);
t.eq('42 of 45 is the owner\'s call', look(run(), 'Vulpix', [15, 15, 12], 20).slice(0, 2), ['CHECK', '93% IV: your call']);
t.eq('43 of 45 is kept', look(run(), 'Vulpix', [15, 14, 14], 20).slice(0, 2), ['KEEP', '96% IV']);

// One best per species per league: a better catch turns the earlier KEEP into TRANSFER, an equal one does not take both.
const standing = v => M.spreadStanding(M.BASE_STATS[DEX('Sableye')], v, 'great', false).rank;
const all = []; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let h = 0; h < 16; h++) if (a + d + h < 36) all.push([a, d, h]);
all.sort((a, b) => standing(b) - standing(a));
const first = all[1], second = all[0], snow = () => run({ best: { Sableye: 45 } });
let r = snow(), one = look(r, 'Sableye', first, 20, '5.0kg'), two = look(r, 'Sableye', second, 20, '6.0kg');
t.eq('the best Great Sableye so far is kept', one.slice(0, 2), ['KEEP', 'your best Great Sableye']);
t.eq('a better one takes its place', words(two[2]), ['TRANSFER', 'KEEP']);
r = snow(); look(r, 'Sableye', first, 20, '5.0kg');
t.eq('of two equal catches one stays', words(look(r, 'Sableye', first, 20, '6.0kg')[2]), ['KEEP', 'TRANSFER']);
const owned = { Sableye: { [M.BASE_STATS[DEX('Sableye')].join('/') + '|0']: [[999, second.join('/'), 'Sableye', M.CPM[20]]] } };
t.eq('a better one already in the bag: transfer', look(run({ best: { Sableye: 45 }, mine: owned }), 'Sableye', first, 20).slice(0, 2), ['TRANSFER', '1 as good or better Sableye']);
t.eq('a species the bag has none of keeps one', look(run({ best: {} }), 'Zubat', [2, 3, 4], 20)[0], 'KEEP');

// The searches: the TRANSFER ones only, never a CP that something kept has, and the game is told to skip what was not seen.
const found = (keep, list) => { const r = run(keep); let v; list.forEach((x, i) => { v = look(r, 'Vulpix', x, 20, (4 + i) + '.0kg'); }); return v[2].strings; };
const low = [[8, 11, 6], [15, 14, 14], [1, 1, 1]], cp = iv => at('Vulpix', iv, 20).cp;
let s = found({}, low);
t.eq('one search for the two to go', [s.list.map(x => x.n), s.hand], [[2], []]);
t.eq('and its text', s.list[0].text, 'vulpix&' + [cp(low[2]), cp(low[0])].sort((a, b) => a - b).map(c => 'cp' + c).join(',') + '&!shiny&!lucky&!shadow&!costume');
s = found({ cps: { Vulpix: [cp(low[0])] } }, low);
t.eq('a CP the bag also has is left to the owner', [s.list.map(x => x.n), s.hand], [[1], ['Vulpix CP ' + cp(low[0])]]);
const many = []; for (let a = 0; a < 14; a++) many.push([a, 2, 3]);
s = found({ cps: {} }, many);
t.ok('long lists are split under 90 characters', s.list.length > 1 && s.list.every(x => x.text.length <= 90), s.list.map(x => x.text.length));

// The layout: the verdict, why, and a box a league. An event-only form is named, and never decides the verdict.
const pichu = ['Pichu', 'Pikachu', 'Raichu'];
pichu.forEach(n => { species[n] = [M.BASE_STATS[DEX(n)]]; });
const alola = M.BASE_STATS_BY_FORM['26_alola'];
species.Raichu.push(alola);
const line2 = { evolves: { Pichu: ['Pikachu', 'Raichu'] }, little: { Pichu: true }, best: { Pichu: 45 }, formOf: { [alola.join('/')]: 'alola' } };
let p = run(line2), seen = look(p, 'Pichu', [0, 14, 15], 20), k = seen[2].keeps[0];
t.eq('a Pichu kept for what Raichu ranks', [k.word, k.why, k.leagues.map(l => l.name)], ['KEEP', 'your best Great Raichu', ['', 'Raichu', k.leagues[2].name]]);
const shown = p.panel('keep');
t.eq('the window: the verdict and why, then the ranks', [shown.slice(0, 2), shown[2], shown[3].startsWith('UL '), shown.length], [['KEEP', 'your best Great Raichu'], 'LL \u2013 \u00b7 GL Raichu ' + k.leagues[1].pct.toFixed(1) + '% #' + k.leagues[1].place, true, 4]);
t.ok('its place is a number of the 4096', k.leagues[1].place >= 1 && k.leagues[1].place <= 10 && k.leagues[1].pct > 99, k.leagues[1]);
p = run(line2); k = look(p, 'Pichu', [0, 14, 13], 43)[2].keeps[0];
t.eq('too big for Great once evolved: a dash, and Alola marked event only', [k.leagues[1].pct, k.leagues[2].name], [null, 'Raichu (Alola, event only)']);
t.ok('the list carries the places', p.text().split('\n')[0].endsWith(',ll,gl,ul') && p.text().includes('Raichu (Alola, event only)'), p.text());
// Two steps: no verdict before the Pokemon's own page, then the window shows what the page had.
let q = run({ twoStep: true, best: { Vulpix: 45 } }), step = look(q, 'Vulpix', [8, 11, 6], 20);
t.eq('appraisal first: no verdict, open the page', [step[0], q.panel('keep')], [undefined, ['Open details first']]);
const pageOf = (name, iv, level) => { const x = at(name, iv, level); return top(appraisal(name, x.cp, x.hp, '5.7kg')); };
q.feed(pageOf('Vulpix', [8, 11, 6], 20), W, H, {});
const first1 = q.panel('keep');
t.eq('on the page: step one and what was read', [first1[0], first1[1].startsWith('Vulpix'), first1[2].includes('5.7kg'), first1[4]], ['1/2 \u2713 DETAILS', true, true, 'Now open Appraise']);
t.eq('then the appraisal gives the verdict', look(q, 'Vulpix', [8, 11, 6], 20)[0], 'TRANSFER');
// A Pokemon the list has: Clean up's answer. A legendary: the best two.
const have = at('Vulpix', [8, 11, 6], 20);
t.eq('what Clean up says', look(run({ best: { Vulpix: 45 }, verdicts: { ['Vulpix|' + have.cp + '|' + have.hp + '|8/11/6']: ['KEEP', 'Raid attacker role'] } }), 'Vulpix', [8, 11, 6], 20).slice(0, 2), ['KEEP', 'Raid attacker role']);
const tkey = [M.BASE_STATS[DEX('Tornadus')].join('/') + '|0'];
const rowsOf = list => ({ Tornadus: { [tkey[0]]: list.map((iv, i) => [900 + i, iv, 'Tornadus', M.CPM[20]]) } });
t.eq('a third legendary goes', look(run({ special: { Tornadus: 'legendary' }, mine: rowsOf(['15/15/15', '15/15/14']) }), 'Tornadus', [1, 2, 3], 20).slice(0, 2), ['TRANSFER', '2 as good or better Tornadus']);
t.eq('a second stays', look(run({ special: { Tornadus: 'legendary' }, mine: rowsOf(['15/15/15']) }), 'Tornadus', [1, 2, 3], 20)[0], 'KEEP');
// Scrolled down to the moves: no name, CP or HP on screen. It stays on step one and takes the moves.
let w = createReader(); w.useMechanics(M, bare.ScoutKeep);
w.setData({ species, cpm: Object.values(M.CPM), fast: ['Ember', 'Quick Attack'], charged: ['Body Slam', 'Overheat'], keep: { line: 43, maxLevel: M.getPvpMaxLevel(), evolves, best, special: {}, twoStep: true } }); w.setMode('keep');
w.feed(pageOf('Vulpix', [8, 11, 6], 20), W, H, {});
w.feed([line('GYMS & RAIDS', 0.3, 0.2), line('Ember', 0.25, 0.3), line('Body Slam', 0.27, 0.37), line('Overheat', 0.27, 0.44), line('NEW ATTACK', 0.3, 0.52)], W, H, {});
t.eq('scrolled to the moves: still step one, with both', [w.panel('keep')[0], w.panel('keep')[3]], ['1/2 \u2713 DETAILS', 'Ember / Body Slam / Overheat']);
w.feed([line('POWER UP', 0.25, 0.5)], W, H, {});
t.eq('a frame with nothing to read keeps it', w.panel('keep')[0], '1/2 \u2713 DETAILS');
t.exit();
