// The floating window's card: sent with a verdict only, right in what it says, gold for a shiny one, gone for the next Pokemon.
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
const card = r => { const c = r.card('keep'); return c ? JSON.parse(c) : null; };
const fresh = (keep = {}) => run(keep);
let r = fresh();
t.eq('nothing read: no card', r.card('keep'), '');
judge(r, 'Vulpix', [8, 11, 6], 20, { page: false });
let c = card(r);
t.eq('a verdict has a card', c && [c.word, c.name, c.dex, c.iv, c.pct, c.cp, c.shiny], ['TRANSFER', 'Vulpix', 37, '8 / 11 / 6', 56, at('Vulpix', [8, 11, 6], 20).cp, false]);
const ranked = fresh({ best: { Sableye: 45 } });
judge(ranked, 'Sableye', [1, 14, 14], 20, { page: false });
const b = card(ranked);
t.ok('a ranked species names its best league', !!(b && b.best && /%$/.test(b.best.text) && /^#\d+$/.test(b.best.place)), b && b.best);
t.eq('the list pass has none', [r.card('read'), r.card('grid')], ['', '']);
const iv = JSON.parse(r.card('ivs'));
t.eq('IV read has a card with the IVs and the sign to swipe', [iv.title, iv.name, iv.iv, iv.pct, iv.pill, iv.missing], ['IVs read', 'Vulpix', '8 / 11 / 6', 56, '✓ NEXT', []]);
t.eq('the text of the window is as it was', r.panel('keep')[0], 'TRANSFER');

const s = at('Zubat', [2, 3, 4], 20);
r = fresh({ best: {}, shiny: [['Zubat', s.cp, s.hp, '2/3/4'].join('|')] });
judge(r, 'Zubat', [2, 3, 4], 20, { page: false });
t.eq('a saved shiny copy is marked for gold', card(r).shiny, true);

r = fresh();
judge(r, 'Vulpix', [8, 11, 6], 20);
t.eq('with its page read there is still a card', card(r) && card(r).name, 'Vulpix');
const other = at('Zubat', [2, 3, 4], 20);
r.feed(top(appraisal('Zubat', other.cp, other.hp, '7.1kg')), W, H, {});
t.eq('the next Pokemon’s page takes the card away', r.card('keep'), '');
// Two steps: the page as read has its own card, without IVs, and it comes back for the next Pokemon.
r = fresh({ twoStep: true });
r.feed(top(appraisal('Vulpix', at('Vulpix', [8, 11, 6], 20).cp, at('Vulpix', [8, 11, 6], 20).hp, '5.7kg')), W, H, {});
c = card(r);
t.eq('the page read: a card with no verdict and no IVs', c && [c.word, c.name, c.dex, c.weight, 'iv' in c], ['', 'Vulpix', 37, '5.7kg', false]);
judge(r, 'Vulpix', [8, 11, 6], 20);
t.eq('then the verdict card, not saved yet', card(r) && [card(r).word, card(r).saved, card(r).art], ['TRANSFER', false, 37]);
r.feed(top(appraisal('Zubat', other.cp, other.hp, '7.1kg')), W, H, {});
t.eq('the next page shows that Pokemon’s details', card(r) && [card(r).word, card(r).name], ['', 'Zubat']);
// No coloured edge: the footer says where the window is, and what is inside it is not read as the game.
const foot = [{ t: 'PROFESSOR', x: 0.107, y: 0.93, w: 0.2, h: 0.02 }, { t: '1 read', x: 0.78, y: 0.931, w: 0.108, h: 0.02 }];
const box = createReader().ownWindow(foot, W, H);
t.ok('the footer gives the window', !!box && Math.abs(box[0] - 0.051) < 0.01 && Math.abs(box[2] - 0.94) < 0.01 && box[1] < 0.3 && box[3] > 0.94, box);
t.eq('no footer, no window', createReader().ownWindow([foot[0]], W, H), null);
r = fresh({ twoStep: true });
r.feed(top(appraisal('Vulpix', other.cp, other.hp, '5.7kg')).concat(foot), W, H, {});
t.eq('a page wholly under the window is not read', r.card('keep'), '');
t.exit();
