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

// The owner's catches, with the CP and HP the game showed.
const seen = (name, cp, hp, iv, weight) => { const r = reader(), page = appraisal(name, cp, hp, weight); r.feed(top(page), W, H, {}); let v; for (let i = 0; i < 2; i++) v = r.feed(page, W, H, { bars: iv.map(bar) });
  return [v.keeps[0].word, v.keeps[0].why]; };
t.eq('Sableye 829, 14/12/15 is under 43: kept for its Ultra rank', seen('Sableye', 829, 90, [14, 12, 15], '15.99kg'), ['KEEP', 'PvP Ultra as Sableye']);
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
let v = judge(reader(), 'Azurill', good, 10, { height: '0.20m' });
t.eq('a top Great spread for what it evolves into: keep', v.slice(0, 2), ['KEEP', 'PvP Great as Azumarill']);
t.eq('the verdict is announced once, with no other sound', [v[2].verdict, v[2].ding], ['KEEP', undefined]);
t.eq('and a poor one: transfer', judge(reader(), 'Azurill', poor, 10, { height: '0.20m' }).slice(0, 2), ['TRANSFER', Math.round(poor.reduce((a, b) => a + b) * 100 / 45) + '% IV']);

// Every doubt is CHECK.
const low = [15, 2, 3];
const wrong = reader(), own = at('Zubat', low, 20), wp = appraisal('Zubat', own.cp, own.hp, '5.7kg');
wrong.feed(top(wp), W, H, {});
let w; for (let i = 0; i < 2; i++) w = wrong.feed(wp, W, H, { bars: [1, 2, 3].map(bar) });
t.eq('bars that do not give its CP and HP', [w.keeps[0].word, w.keeps[0].why], ['CHECK', 'name, CP, HP and IVs do not match']);
t.eq('its page was not seen', judge(reader(), 'Zubat', low, 20, { page: false }).slice(0, 2), ['CHECK', 'open its page first: shiny, size, moves']);
t.eq('a location card on its page', judge(reader(), 'Zubat', low, 20, { extra: [line('LOCATION', 0.5, 0.9)] }).slice(0, 2), ['CHECK', 'maybe special background']);
t.eq('a lucky one is kept', judge(reader(), 'Zubat', low, 20, { extra: [line('LUCKY POKÉMON', 0.5, 0.52, 0.4)] }).slice(0, 2), ['KEEP', 'lucky']);
t.eq('a roster copy without IVs', judge(reader({ unrated: { Zubat: true } }), 'Zubat', low, 20).slice(0, 2), ['CHECK', 'a copy in your roster has no IVs']);
let r = reader();
const unsure = bar(2.5);
const s = at('Zubat', low, 20), pg = appraisal('Zubat', s.cp, s.hp, '5.7kg');
r.feed(top(pg), W, H, {});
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

// What the app's own keep check holds: never TRANSFER. Real species data for the sizes and moves.
const why = (keep, iv, level, o) => judge(reader(keep), 'Zubat', iv, level, o).slice(0, 2);
const move = n => line(n, 0.2, 0.62, 0.2);
t.eq('control: its page read, nothing to hold it', why({}, low, 20), ['TRANSFER', '44% IV']);
t.eq('an XXL height', why({}, low, 20, { height: '1.30m' }), ['KEEP', 'XXL size']);
t.eq('an XXS height', why({}, low, 20, { height: '0.39m' }), ['KEEP', 'XXS size']);
t.eq('size protection off', why({ sizes: 'off' }, low, 20, { height: '1.30m' }), ['TRANSFER', '44% IV']);
t.eq('height not read', why({}, low, 20, { height: '' }), ['CHECK', 'size not read']);
const elite = { elite: { Zubat: ['sludge bomb'] } };
t.eq('it can have an Elite TM move and the moves were not read', why(elite, low, 20), ['CHECK', 'moves not read: scroll down (Elite TM moves)']);
const page = moves => ({ extra: [...moves.map(([n, y]) => line(n, 0.2, y, 0.2)), line('POWER UP', 0.3, 0.6)] });
const withData = keep => { const r = reader(keep); r.setData({ species, cpm: Object.values(M.CPM), fast: ['bite'], charged: ['sludge bomb', 'swift', 'air cutter'], keep: { iv: 90, evolves, best, ...keep } }); return r; };
const moved = names => judge(withData(elite), 'Zubat', low, 20, { extra: names.map((n, i) => line(n, 0.2, 0.62 + i * 0.05, 0.2)).concat([line('CAUGHT IN THE WILD', 0.5, 0.85, 0.5)]) }).slice(0, 2);
t.eq('the Elite TM move seen', moved(['Bite', 'Sludge Bomb']), ['KEEP', 'Elite TM move: Sludge Bomb']);
t.eq('all moves read, none of them Elite', moved(['Bite', 'Swift']), ['TRANSFER', '44% IV']);
t.eq('a second charged move', moved(['Bite', 'Swift', 'Air Cutter']), ['KEEP', 'second charged move']);
t.eq('a species the app holds (raid, event, rising, collector)', why({ holds: { Zubat: 'event evolve coming' } }, low, 20), ['CHECK', 'event evolve coming']);
t.eq('a Dynamax one', why({}, low, 20, { extra: [line('DYNAMAX', 0.5, 0.62)] }), ['CHECK', 'Dynamax or Gigantamax: the app keeps the best ones']);
t.eq('level 30 or more', why({}, low, 31), ['CHECK', 'level 30 or higher']);
t.eq('can Mega Evolve with 80% or better', why({ mega: { Zubat: true } }, [15, 15, 7], 20)[0] === 'TRANSFER', false);
const fav = reader(), fs2 = at('Zubat', low, 20);
fav.feed(top(appraisal('Zubat', fs2.cp, fs2.hp, '5.7kg')), W, H, { gold: 0.2, around: 0 });
t.eq('a favourite (its star seen)', judge(fav, 'Zubat', low, 20, { page: false }).slice(0, 2), ['KEEP', 'favourite']);
const other = reader(); judge(other, 'Zubat', low, 20, { weight: '5.7kg' });
const s2 = at('Zubat', low, 20), p2 = appraisal('Zubat', s2.cp, s2.hp, '9.9kg'); let w2;
for (let i = 0; i < 2; i++) w2 = other.feed(p2, W, H, { bars: low.map(bar) });
t.eq("another Pokemon with the same CP and HP does not borrow the first one's page", w2.keeps[w2.keeps.length - 1].why, 'open its page first: shiny, size, moves');
// The owner's catches.
t.eq('Vulpix 253, 3/1/14, its page read', seen('Vulpix', 253, 60, [3, 1, 14], '5.7kg')[0], 'TRANSFER');

// Little Cup: the same top 5%, for the caught species where the rules take it. 0/8/11 is a top Little spread of Zubat and
// nothing else for it or what it evolves into.
const zub = { evolves: { Zubat: ['Golbat', 'Crobat'] }, little: { Zubat: true } };
const line3 = k => { const r = createReader(); r.useMechanics(M, bare.ScoutKeep); const sp = { ...species }; ['Golbat', 'Crobat'].forEach(n => { sp[n] = [M.BASE_STATS[DEX(n)]]; });
  r.setData({ species: sp, cpm: Object.values(M.CPM), keep: { line: 43, maxLevel: 50, best, ...k } }); r.setMode('keep'); return r; };
t.eq('a top Little spread: keep', judge(line3(zub), 'Zubat', [0, 8, 11], 8).slice(0, 2), ['KEEP', 'PvP Little as Zubat']);
t.eq('not where Little Cup does not take the species', /Little/.test(judge(line3({ evolves: zub.evolves }), 'Zubat', [0, 8, 11], 8)[1]), false);
t.eq("power-up is ranked to the app's max level", M.getPvpMaxLevel(), 50);
// Master covers evolutions, and a species the app says Master plays in some form.
const master = judge(line3({ evolves: zub.evolves, master: { Crobat: true } }), 'Zubat', [15, 12, 7], 20).slice(0, 2);
t.eq('Master, through the evolutions', master, ['KEEP', 'PvP Master as Crobat']);

// The owner's line: 43 of 45. A shadow is not kept for being one.
t.eq('43 of 45 is kept', why({}, [15, 14, 14], 20), ['KEEP', '96% IV']);
t.eq('42 of 45 is not kept for its IVs', why({}, [15, 15, 12], 20)[1] !== '93% IV', true);
const sh = { extra: [line('PURIFY', 0.2, 0.62)] };
const shadowOf = (keep, iv, level, name = 'Zubat') => { const r = reader(keep), s = at(name, iv, level), p = appraisal(name, s.cp, s.hp, name === 'Zubat' ? '5.7kg' : '81.9kg', name === 'Zubat' ? '0.58m' : '1.5m'), page = [...top(p), ...sh.extra];
  r.feed(page, W, H, {}); r.feed(page, W, H, {}); return judge(r, name, iv, level, { page: false, weight: name === 'Zubat' ? '5.7kg' : '81.9kg', height: name === 'Zubat' ? '0.58m' : '1.5m' }).slice(0, 2); };
const big = { best: { Swampert: 45 } };
t.eq('a poor shadow: transfer', shadowOf({}, [1, 3, 5], 20), ['TRANSFER', '20% IV']);
t.eq('a shadow raid attacker', shadowOf({ raid: { Zubat: true } }, [1, 3, 5], 20), ['KEEP', 'shadow raid attacker']);
t.eq('a legendary shadow', shadowOf({ special: { Zubat: 'legendary' } }, [1, 3, 5], 20), ['KEEP', 'legendary']);
t.eq('a shadow at 43', shadowOf({}, [15, 14, 14], 20), ['KEEP', '96% IV']);
t.eq('a shadow that purifies to 43 or more', shadowOf(big, [13, 13, 12], 40, 'Swampert'), ['CHECK', 'purified it would be 98% IV']);
t.eq('37 purifies to 43', shadowOf(big, [13, 12, 12], 40, 'Swampert'), ['CHECK', 'purified it would be 96% IV']);
// A spread that is outside the top 5% now and inside it after +2.
const flat = (iv, names, lks) => names.every(n => lks.every(lk => rankOf(n, iv, lk) > 205));
const pure = spreads.find(iv => iv.reduce((a, b) => a + b) < 37 && flat(iv, ['Zubat'], ['great', 'ultra']) && rankOf('Zubat', iv.map(v => Math.min(15, v + 2)), 'great') <= 205);
t.eq('a shadow that enters the top 5% purified', shadowOf({}, pure, 8), ['CHECK', 'purified: PvP Great as Zubat']);

const slow = reader({ evolves: { Snorunt: ['Glalie', 'Froslass'] } }), t0 = Date.now();
judge(slow, 'Snorunt', [2, 3, 4], 20);
console.log('one verdict with two evolutions: ' + (Date.now() - t0) + ' ms' + (process.execArgv.includes('--jitless') ? ' without a JIT' : ''));
t.exit();
