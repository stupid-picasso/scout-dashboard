#!/usr/bin/env node
// "Keep or transfer" compares a PvP keep with the copies the owner already has: only the best two of a species in a league
// are kept for it. The copies come from the web app's own keepData (roster) and from appraisals made earlier in the session.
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
const names = ['Snorunt', 'Glalie', 'Froslass', 'Vulpix', 'Tornadus', 'Sableye', 'Azurill', 'Marill', 'Azumarill', 'Zubat', 'Swampert'];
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


// keepData as the app builds it, from a stand-in roster.
const src = fs.readFileSync(path.join(root, 'pokemon-mechanics.js'), 'utf8');
const body = src.slice(src.indexOf('  const keepData = names => {'), src.indexOf('  const start = mode => {'));
const copy = (name, iv, level) => ({ name, idx: name + iv.join(), cp: at(name, iv, level).cp, atkIV: iv[0], defIV: iv[1], staIV: iv[2], lvlMin: level, lvlMax: level });
const build = roster => {
  const c = { effectiveRosterForMatch: () => roster, needsAppraisal: () => false, isShadow: () => false, keepRules: () => ({ keepIv: 0.9, formCollectors: [] }), raidRoleTypeBest: () => ({ r: {}, s: {} }),
    hasRaidRole: () => false, risingReason: () => '', megaTagFor: () => null, littleCupEligible: () => false, state: {}, eventMoveWindow: () => ({ end: 0 }), evoBranchMap: () => ({}) };
  const keep = Object.assign({ evolutions: () => [], line: () => 43, on: () => false }, {});
  return new Function('window', 'c_', body + 'return keepData;')({ ScoutApp: c, PokemonMechanics: M, ScoutKeep: keep }, c)(['Vulpix', 'Snorunt', 'Zubat']);
};

// Three Snorunts near the one shown: it ranks 15/11/12 in Great, and all three are at least as good.
const iv = [15, 11, 12], standing = v => M.spreadStanding(M.BASE_STATS[DEX('Snorunt')], v, 'great', false).rank;
const all = []; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let h = 0; h < 16; h++) all.push([a, d, h]);
const better = all.filter(v => standing(v) > standing(iv)).slice(0, 3), worse = all.filter(v => standing(v) < standing(iv)).slice(0, 3);
const owned = list => build(list.map(v => copy('Snorunt', v, 20))).mine;
t.eq('the roster gives one row per copy', Object.values(owned(better).Snorunt).find(r => r.length === 3).length, 3);
const run = (mine, o) => judge(reader({ mine, best: { Snorunt: 45 }, evolves: {} }), 'Snorunt', iv, 20, o || {}).slice(0, 2);
t.eq('nothing owned to compare: kept', run({}), ['KEEP', 'PvP Great as Snorunt']);
t.eq('one better copy: still among the best two', run(owned(better.slice(0, 1))), ['KEEP', 'PvP Great as Snorunt']);
t.eq('two better copies: transfer, and why', run(owned(better.slice(0, 2))), ['TRANSFER', '2 as good or better Snorunt in bag']);
t.eq('only worse copies: kept', run(owned(worse)), ['KEEP', 'PvP Great as Snorunt']);
t.eq('the saved copy of this one is not its own rival', run(owned([iv, better[0]])), ['KEEP', 'PvP Great as Snorunt']);
t.eq('without its page it asks for it, never transfer', run(owned(better), { page: false }), ['CHECK', '3 as good or better Snorunt in bag: open its page first: shiny, size, moves']);
// Two better ones appraised earlier today count as well.
const r = reader({ best: { Snorunt: 45 }, evolves: {} });
judge(r, 'Snorunt', better[0], 20); judge(r, 'Snorunt', better[1], 20);
t.eq('two better ones appraised just before', judge(r, 'Snorunt', iv, 20).slice(0, 2), ['TRANSFER', '2 as good or better Snorunt in bag']);
t.exit();
