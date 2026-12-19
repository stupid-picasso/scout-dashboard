#!/usr/bin/env node
/**
 * test_meta_list_builder.js - scripts/build_meta_list.js and the committed data/meta_signals.json: the Holiday Cup pool follows PvPoke's cup
 * rules (a species with AT LEAST ONE allowed type counts; cup-only species such as Lopunny and Pyroar are in), the list is deterministic,
 * flags follow their rules (form-change species are never a disagreement), the file has the agreed schema and stays small, and the
 * simulator's rank agrees with PvPoke's at least a little (rank correlation above a LOW floor).
 *   node scripts/test_meta_list_builder.js
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const B = require('./build_meta_list');

const ROOT = path.dirname(__dirname);
const t = checker();
const m = loadMechanics();
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'meta_list_fixture.json'), 'utf8'));
const HOL = 'rankings/holiday/overall/rankings-1500.json';
const gmBy = {}; FX.gamemaster.pokemon.forEach(p => { gmBy[p.speciesId] = p; });
const cupOf = n => FX.gamemaster.cups.find(c => c.name === n);
const baseOf = id => id.replace(/_shadow$/, '');

// ---- pool eligibility (PvPoke gamemaster cup rules) ----
{
  const pool = B.poolRows(FX.rankings[HOL], gmBy, cupOf('holiday'), 1500).map(r => r.speciesId);
  t.ok('pool: cup-only Lopunny and Pyroar are in the Holiday pool', pool.includes('lopunny') && pool.includes('pyroar'), pool);
  t.ok('pool: Pyroar (fire/normal) counts through its normal type: at least one allowed type is enough', gmBy.pyroar.types.includes('fire') && pool.includes('pyroar'));
  t.ok('pool: dual types Mimikyu (ghost/fairy) and Alolan Ninetales (ice/fairy) are in', pool.includes('mimikyu') && pool.includes('ninetales_alolan'));
  t.ok('pool: species with no allowed type are out (Azumarill, Medicham, Registeel, Swampert, Umbreon, Melmetal, Clefable)', ['azumarill', 'medicham', 'registeel', 'swampert', 'umbreon', 'melmetal', 'clefable'].every(x => !pool.includes(x)), pool);
  t.ok('pool: the cup excludes the mega tag', gmBy.sableye_mega.tags.includes('mega') && !pool.includes('sableye_mega'));
  t.ok('pool: a Shadow row is eligible through its base species', pool.includes('sableye_shadow') && pool.includes('raikou_shadow'));
  const scores = B.poolRows(FX.rankings[HOL], gmBy, cupOf('holiday'), 1500).map(r => r.score);
  t.ok('pool: best PvPoke score first', scores.every((s, i) => !i || s <= scores[i - 1]));
  const art = { speciesId: 'articuno', types: ['ice', 'flying'], tags: [] };
  t.eq('rules: an id exclusion that names only the 500 CP league leaves a 1500 CP pool alone', [B.eligible(cupOf('holiday'), art, 'articuno', 1500).ok, B.eligible(cupOf('holiday'), art, 'articuno', 500).ok], [true, false]);
  t.eq('rules: an unknown filter type is reported and never matches', B.eligible({ include: [{ filterType: 'moveset', values: ['x'] }] }, gmBy.lopunny, 'lopunny', 1500), { ok: false, unknown: ['moveset'] });
  t.eq('rules: no rule at all keeps every known species', B.eligible(null, gmBy.lopunny, 'lopunny', 1500).ok, true);
}

// ---- a whole list on the fixture: deterministic, flags, forms, Spearman ----
const feed = { fetchedAt: '2026-12-16T05:00:00Z', gbl: [{ start: '2026-12-15T21:00:00Z', end: '2026-12-22T21:00:00Z', leagues: [{ name: 'Holiday Cup: Great League Edition', cp: 1500, pvpoke: 'holiday@1500' }] },
  { start: '2026-11-01T21:00:00Z', end: '2026-11-08T21:00:00Z', leagues: [{ name: 'Old Cup', cp: 1500, pvpoke: 'retro@1500' }] }] };
const plan = B.planLists(feed, '2026-12-16').map(p => p.key);
t.ok('plan: the four open leagues, then the live cup by its PvPoke key; an ended week adds nothing', plan.join() === 'great,ultra,little,master,cup:holiday@1500', plan);
const one = () => B.buildList({ m, rows: FX.rankings[HOL], gmBy, cupRule: cupOf('holiday'), cp: 1500, prev: null, fallback: null });
const L1 = one(), L2 = one();
t.eq('determinism: the same input gives the same list', JSON.stringify(L1), JSON.stringify(L2));
t.ok('list: the pool is the eligible species only', L1.n === 21 && L1.rows.length === 21 && L1.rows.every(r => !['azumarill', 'melmetal', 'sableye_mega'].includes(r.s)), [L1.n, L1.rows.length]);
t.ok('list: sim ranks are 1..n, each used once', JSON.stringify(L1.rows.map(r => r.sim).sort((a, b) => a - b)) === JSON.stringify(Array.from({ length: L1.n }, (_, i) => i + 1)));
t.ok('list: d is the sim rank minus the PvPoke rank; best PvPoke score comes first', L1.rows.every((r, i) => r.d === r.sim - (i + 1)) && L1.rows.every((r, i) => !i || r.pv <= L1.rows[i - 1].pv));
t.ok('list: scores 0 to 100 and a valid tier', L1.rows.every(r => r.ss >= 0 && r.ss <= 100 && 'SABC'.includes(r.t)));
const row = (L, s) => L.rows.find(r => r.s === s);
t.ok('forms: Mimikyu, Morpeko, Cramorant, Aegislash are flagged form and never a disagreement', ['mimikyu', 'morpeko_full_belly', 'cramorant', 'aegislash_shield'].every(s => row(L1, s) && row(L1, s).f === 'form'), L1.rows.filter(r => r.f === 'form').map(r => r.s));
t.ok('forms: species without a form change are not flagged form', row(L1, 'lopunny').f !== 'form' && !B.formSpecies(gmBy, 'lopunny') && B.formSpecies(gmBy, 'minior_core') && B.formSpecies(gmBy, 'morpeko_hangry'));
t.eq('flags: a form species stays form however far apart the ranks are', [B.flagOf(true, -40, 'up'), B.flagOf(true, 40, '')], ['form', 'form']);
t.eq('flags: a gap needs a real meta pick: top 25 of either ranking (numbers: 15+ places, top 25, at most 10% of rows; measured on 9 lists, the plain 15-place rule flagged 31 to 58% of rows)', [B.flagOf(false, 30, '', 60, 30), B.flagOf(false, -30, '', 26, 56), B.flagOf(false, 30, '', 40, 10), B.flagOf(false, -30, '', 10, 40)], ['', '', 'sim-low', 'sim-high']);
t.ok('flags: a list flags at most 10% of its rows, the biggest gaps first', (() => { const n = L1.rows.filter(r => r.f === 'sim-high' || r.f === 'sim-low').length; return n <= Math.floor(L1.rows.length * B.DISAGREE_SHARE); })(), L1.rows.map(r => r.f));
t.eq('flags: |d| below 15 is no disagreement, 15 and above is, by sign', [B.flagOf(false, 14, ''), B.flagOf(false, -14, ''), B.flagOf(false, 15, ''), B.flagOf(false, -15, '')], ['', '', 'sim-low', 'sim-high']);
t.eq('flags: a disagreement outranks the PvPoke-moved flag; the moved flag shows when ranks agree', [B.flagOf(false, 20, 'up'), B.flagOf(false, 3, 'up'), B.flagOf(false, 3, 'down')], ['sim-low', 'up', 'down']);
{
  const prev = new Map([['lopunny', { s: 'lopunny', pv: 88, t: row(L1, 'lopunny').t }], ['snorlax', { s: 'snorlax', pv: 99, t: row(L1, 'snorlax').t }], ['furret', { s: 'furret', pv: row(L1, 'furret').pv, t: row(L1, 'furret').t }]]);
  const L3 = B.buildList({ m, rows: FX.rankings[HOL], gmBy, cupRule: cupOf('holiday'), cp: 1500, prev, fallback: null });
  const a = row(L3, 'lopunny'), b = row(L3, 'snorlax'), c = row(L3, 'furret');
  t.ok('trend: a PvPoke score that rose 2+ points since last week is up with the delta kept', a.tr === Math.round((a.pv - 88) * 10) / 10 && a.tr >= B.TREND_MIN && a.f === 'up', a);
  t.ok('trend: a fall of 2+ points is down', b.tr < 0 && b.tr <= -B.TREND_MIN, b);
  t.ok('trend: no change is no flag and tr 0', c.tr === 0 && c.f !== 'up' && c.f !== 'down', c);
  t.ok('trend: a species missing from the previous list gets tr 0', row(L3, 'pyroar').tr === 0);
  t.eq('trend: a tier step alone counts without a score step', B.trendOf({ pv: 91.5, t: 'B' }, 92, 'A', null), { tr: 0.5, dir: 'up' });
  t.eq('trend: no previous list falls back to the recorded tier move, else nothing', [B.trendOf(null, 90, 'A', 'down'), B.trendOf(null, 90, 'A', '')], [{ tr: 0, dir: 'down' }, { tr: 0, dir: '' }]);
}
{
  const n = L1.n, pv = Array.from({ length: n }, (_, i) => i + 1);
  t.ok('spearman: identical ranks 1, reversed -1', B.spearman(pv, pv) === 1 && B.spearman(pv, pv.slice().reverse()) === -1);
  // The fixture is 21 species, so this is a sanity check: rank agreement with PvPoke on the same pool is not negative.
  t.ok('spearman: computed for the fixture pool and not negative', typeof L1.rho === 'number' && L1.rho > 0, L1.rho);
}
{
  const { out } = B.build({ m, src: { gamemaster: FX.gamemaster, rankings: { [HOL]: FX.rankings[HOL] } }, feed, prev: null, asof: '2026-12-16', trends: [] });
  t.ok('build: skips lists with no ranking file instead of failing', Object.keys(out.leagues).join() === 'cup:holiday@1500', Object.keys(out.leagues));
  const s1 = B.serialize(out), s2 = B.serialize(B.build({ m, src: { gamemaster: FX.gamemaster, rankings: { [HOL]: FX.rankings[HOL] } }, feed, prev: null, asof: '2026-12-16', trends: [] }).out);
  t.ok('build: the serialized file is byte-identical on a second run and valid JSON', s1 === s2 && !!JSON.parse(s1).leagues['cup:holiday@1500']);
  const body = B.report(out, null);
  t.ok('report: names the caveat, the list and says it is the first one', /hint only/.test(body) && /cup:holiday@1500/.test(body) && /First list/.test(body) && /not player usage/.test(body));
  const prevOut = JSON.parse(s1); prevOut.leagues['cup:holiday@1500'].rows[0].t = 'B'; prevOut.leagues['cup:holiday@1500'].rows[1].sim += 12;
  const body2 = B.report(out, prevOut);
  t.ok('report: lists a tier move and a sim rank move of 10 or more', new RegExp(prevOut.leagues['cup:holiday@1500'].rows[0].s + ' B\\u2192').test(body2) && /sim #\d+→#\d+/.test(body2), body2);
}

// ---- the committed file ----
const FILE = path.join(ROOT, 'data', 'meta_signals.json');
const raw = fs.readFileSync(FILE, 'utf8'), D = JSON.parse(raw);
t.ok('file: under 60 KB', raw.length < 60000, raw.length);
t.ok('file: top level asof, sources, caveat, leagues', /^\d{4}-\d\d-\d\d$/.test(D.asof) && Array.isArray(D.sources) && D.sources.length >= 2 && D.sources.every(s => s.id && s.url && s.fetched) && typeof D.caveat === 'string' && /hint/.test(D.caveat) && /not player usage/.test(D.caveat) && D.leagues && typeof D.leagues === 'object');
t.ok('file: the four open leagues and every cup in the file have 30+ rows', Object.keys(D.leagues).filter(k => !/^cup:/.test(k)).sort().join() === 'great,little,master,ultra' && Object.keys(D.leagues).every(k => D.leagues[k].rows.length >= 30), Object.keys(D.leagues));
const KEYS = ['d', 'f', 'pv', 's', 'sim', 'ss', 't', 'tr'], FLAGS = ['', 'sim-high', 'sim-low', 'up', 'down', 'form'];
let bad = [];
Object.keys(D.leagues).forEach(k => {
  const l = D.leagues[k];
  if (l.rows.length > 60) bad.push(k + ' has ' + l.rows.length + ' rows (top 40 by PvPoke plus top 15 by sim at most)');
  const flagged = l.rows.filter(r => r.f === 'sim-high' || r.f === 'sim-low').length;
  if (flagged > Math.floor(l.rows.length * B.DISAGREE_SHARE)) bad.push(k + ' flags ' + flagged + ' of ' + l.rows.length + ' rows (cap 10%)');
  const seen = new Set();
  l.rows.forEach((r, i) => {
    if (JSON.stringify(Object.keys(r).sort()) !== JSON.stringify(KEYS)) bad.push(k + ' ' + r.s + ' keys ' + Object.keys(r));
    if (seen.has(r.s)) bad.push(k + ' repeats ' + r.s); seen.add(r.s);
    if (!FLAGS.includes(r.f) || !'SABC'.includes(r.t) || !(r.ss >= 0 && r.ss <= 100) || !Number.isInteger(r.sim) || !Number.isInteger(r.d)) bad.push(k + ' ' + r.s + ' bad value ' + JSON.stringify(r));
    if (i && r.pv > l.rows[i - 1].pv) bad.push(k + ' ' + r.s + ' not sorted by PvPoke score');
    if ((r.f === 'sim-high' || r.f === 'sim-low') && (Math.abs(r.d) < B.DISAGREE || Math.min(r.sim, r.sim - r.d) > B.DISAGREE_TOP || r.f !== (r.d < 0 ? 'sim-high' : 'sim-low'))) bad.push(k + ' ' + r.s + ' flagged without a real gap among top-' + B.DISAGREE_TOP + ' picks ' + r.d);
    if (B.formSpecies({}, r.s) && r.f !== 'form') bad.push(k + ' ' + r.s + ' is a form species but flag ' + r.f);
  });
});
t.eq('file: every row has the agreed fields, flags and ranges', bad, []);
t.ok('file: the Holiday Cup list (when the cup is in the file) holds Lopunny and Pyroar and no species outside the cup types', (() => {
  const hol = D.leagues['cup:holiday@1500']; if (!hol) return true; const rows = hol.rows, ok = new Set(['grass', 'normal', 'ice', 'ghost', 'flying', 'electric']);
  return ['lopunny', 'pyroar'].every(x => rows.some(r => r.s === x)) && rows.every(r => { const i = m.speciesInfo ? m.speciesInfo(baseOf(r.s), '') : null; return !i || !i.types || !i.types.length || i.types.some(x => ok.has(String(x).toLowerCase())); });
})());
t.ok('file: form-change species (Morpeko, Mimikyu, Cramorant) in a list are flagged form', ['great'].concat(Object.keys(D.leagues).filter(k => /^cup:/.test(k))).every(k => D.leagues[k].rows.filter(r => /^(morpeko|mimikyu|cramorant|aegislash|minior)/.test(r.s)).every(r => r.f === 'form')));
// The simulator only roughly models switching and team synergy, form changes and IV spreads, so on a cup it correlates only weakly with PvPoke's order
// (measured 0.27 to 0.83 per list on 150 species). The floor is deliberately LOW: it catches a broken simulator or a scrambled rank, not drift.
const FLOOR = 0.1;
t.ok('file: rank correlation of sim and PvPoke is above the low floor ' + FLOOR + ' in every list', Object.keys(D.leagues).every(k => D.leagues[k].rho > FLOOR), Object.keys(D.leagues).map(k => k + ' ' + D.leagues[k].rho));
Object.keys(D.leagues).forEach(k => console.log('  rank correlation ' + k + ': ' + D.leagues[k].rho + ' over ' + D.leagues[k].n + ' species'));
t.ok('file: the app reads the lists by its table keys (league key or cup:<id>@<cp>)', Object.keys(D.leagues).every(k => /^(great|ultra|little|master|cup:[a-z0-9_]+@\d+)$/.test(k)));
t.ok('file: gitignore lets it be committed and the workflow force-adds it', /^!data\/meta_signals\.json$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')));
t.exit();
