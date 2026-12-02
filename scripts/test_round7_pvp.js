#!/usr/bin/env node
/**
 * test_round7_pvp.js — round 7 PvP gaps: a costume / cosmetic copy (Florges red, Mimikyu busted, Snorlax wildarea_2024) matches the top row it plays as,
 * the squad holds one slot per species (Shadow and cosmetic forms share it, Alolan / Galarian / Hisuian / Paldean stay apart), a Shadow row counts a
 * normal copy (and the reverse) when that variant's own tier is S/A/B, the Master tags list Beldum / Metang / Metagross as one entry, the Master Mega table
 * applies the Master spread gate and the Settings level cap, the Paldean Tauros forms reach their own PvPoke rows, and squadWhy knows an evolving copy by
 * the form the squad plays it as.
 * Methods are extracted from Scout Dashboard.dc.html and run on synthetic rosters against the real pokemon-mechanics.js tables.
 *   node scripts/test_round7_pvp.js     (ROUND7_PVP_SRC / ROUND7_PVP_MECH run it against another copy of the page / mechanics source)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.ROUND7_PVP_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(process.env.ROUND7_PVP_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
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
const NAMES = ['keepRules', 'gradeLimits', 'gradeBaseFor', 'gradeStanding', '_gradeStandingRaw', 'pvpCapOf', 'atCap', 'pvpFormName', 'freshRank', '_freshRankRaw',
  'pvpAssess', '_pvpAssessRaw', 'moveKey', 'masterFormFor', 'masterBestFor', 'isPvpWorthy', 'gradeMeets', 'pvpTeamFor', 'leagueTopSpecies', 'cupBuildRows',
  'slotGapRows', 'megaReadyData', 'squashPvpId', 'dexFromPvpokeId', 'tmNeedNote', 'moveNotLearnable', 'needsEliteTM', '_needsEliteTMRaw', 'pvpBest', 'goodLeagues',
  'tagGroups', 'tagDefs', 'squadWhy'];
function makeCtx(roster, extra, mech) {
  const ctx = { mechanics: mech || m, state: { pvpMaxLevel: 50, roster }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: () => true,
    inBand: () => true, memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, pvpSimMu: () => null, evoInfoFor: () => null, evalLevelOf: () => ({ level: null }),
    evoChainNames: p => (ctx.chains || {})[p.name] || [p.name], makeSpriteRefByDex: dex => 'sprite' + dex, cupAllows: () => true, megaEvolveInfoFor: () => null,
    leagueBand: () => ({ floor: 0 })
  }, extra || {});
  return ctx;
}
const dexOf = n => m.resolveDexByName(n);
const mon = (name, ivs, o) => ({ idx: name + (o && o.form || '') + ivs.join('/') + (o && o.shadow ? 's' : '') + Math.random(), name, dex: dexOf(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, ...o });
const baseOf = (name, form) => (form && m.BASE_STATS_BY_FORM[dexOf(name) + '_' + m.formBaseKey(form)]) || m.BASE_STATS[dexOf(name)];
const rankOf = (name, ivs, lk, form, sh) => m.rankPctForLeague(baseOf(name, form), ivs, lk, !!sh);
const withRanks = (name, ivs, o) => { const f = o && o.form, s = o && o.shadow; return mon(name, ivs, { great: { rankPct: rankOf(name, ivs, 'great', f, s), evolvesTo: name }, ultra: { rankPct: rankOf(name, ivs, 'ultra', f, s), evolvesTo: name },
  little: { rankPct: rankOf(name, ivs, 'little', f, s), evolvesTo: name }, ...o }); };
const bestIvs = (name, lk, form, sh) => { let b = null; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = rankOf(name, [a, d, s], lk, form, sh); if (!b || r > b.r) b = { ivs: [a, d, s], r }; } return b.ivs; };
const rowOf = (rows, name) => rows.find(r => r.name.replace(/ \(Shadow\)$/, '') === name || r.name === name);
const mk = (n, o) => withRanks(n, bestIvs(n, 'great', o && o.form, o && o.shadow), { cp: 1495, quickMove: 'x', ...o });
const greatRows = ctx => ctx.cupBuildRows('great', null, 'great', 1500, false);

// ---- 1: costume / cosmetic forms match their top row -----------------------------------------------------------------------------------------
{
  for (const [n, form, lk, cp] of [['Florges', 'red', 'great', 1495], ['Mimikyu', 'disguised', 'great', 1495], ['Mimikyu', 'busted', 'great', 1495], ['Snorlax', 'wildarea_2024', 'ultra', 2495]]) {
    const p = withRanks(n, bestIvs(n, lk, form), { cp, form });
    const rows = makeCtx([p]).cupBuildRows(lk, null, lk, m.LEAGUES[lk].gmCp, false);
    const r = rowOf(rows, n);
    t.ok('1 fixture: ' + n + ' is a ' + lk + ' top-10 row', !!r);
    t.ok('1 ' + n + ' ' + form + ' is found in the box (not GET)', !!r && r.status !== 'GET', r && [r.status, r.detail]);
    t.ok('1 ' + n + ' ' + form + ' is the row copy', !!r && r.p === p);
  }
  // a regional copy still is not the base row
  const alo = mk('Ninetales', { form: 'alola' });
  const rn = rowOf(greatRows(makeCtx([alo])), 'Ninetales');
  t.ok('1 control: an Alolan Ninetales is not the Kanto Ninetales row', !!rn && rn.status === 'GET', rn && rn.status);
}

// ---- 2: one squad slot per species -----------------------------------------------------------------------------------------------------------
{
  const names = team => team ? team.members.map(c => c.p.name + (c.p.shadow ? '(sh)' : '') + (c.p.form ? '/' + c.p.form : '')).join(' | ') : null;
  const mel = mk('Melmetal');
  // With only one other species the old squad filled its three slots with copies of the same one.
  t.eq('2 Altaria + Shadow Altaria + Melmetal: two species, no squad', makeCtx([mk('Altaria'), mk('Altaria', { shadow: true }), mel]).pvpTeamFor('great'), null);
  t.eq('2 three Florges colours + Melmetal: two species, no squad', makeCtx([mk('Florges', { form: 'red' }), mk('Florges', { form: 'blue' }), mk('Florges', { form: 'yellow' }), mel]).pvpTeamFor('great'), null);
  t.eq('2 Altaria + winter Altaria + Melmetal: two species, no squad', makeCtx([mk('Altaria'), mk('Altaria', { form: 'winter_2020' }), mel]).pvpTeamFor('great'), null);
  t.eq('2 Ninetales + Shadow Ninetales + Melmetal: two species, no squad', makeCtx([mk('Ninetales'), mk('Ninetales', { shadow: true }), mel]).pvpTeamFor('great'), null);
  t.eq('2 Ninetales + Shadow + Alolan Ninetales: Kanto and Alolan are two species, no squad', makeCtx([mk('Ninetales'), mk('Ninetales', { shadow: true }), mk('Ninetales', { form: 'alola' })]).pvpTeamFor('great'), null);
  const team = makeCtx([mk('Ninetales'), mk('Ninetales', { shadow: true }), mk('Ninetales', { form: 'alola' }), mel]).pvpTeamFor('great');
  const nin = team ? team.members.filter(c => c.p.name === 'Ninetales') : [];
  t.ok('2 Kanto and Alolan Ninetales (+ Shadow) + Melmetal: Alolan and Kanto each hold a slot, Shadow shares the Kanto one', !!team && team.members.length === 3 && nin.length === 2 && nin.some(c => c.p.form === 'alola') && nin.some(c => c.p.form !== 'alola'), names(team));
  const four = makeCtx([mk('Altaria'), mk('Altaria', { shadow: true }), mk('Altaria', { form: 'winter_2020' }), mel, mk('Mimikyu')]).pvpTeamFor('great');
  t.ok('2 three Altaria variants + two others: one Altaria', !!four && four.members.filter(c => c.p.name === 'Altaria').length === 1, names(four));
  // the better candidate is kept
  const weak = withRanks('Altaria', [14, 15, 14], { cp: 1495, quickMove: 'x', form: 'winter_2020' }), top = mk('Altaria');
  const bt = makeCtx([weak, top, mel, mk('Mimikyu')]).pvpTeamFor('great');
  const alt = bt && bt.members.find(c => c.p.name === 'Altaria');
  t.ok('2 the better Altaria copy holds the slot', !!alt && alt.p === top, alt && alt.p.form);
}

// ---- 3: Shadow row counts a normal copy, and the reverse -------------------------------------------------------------------------------------
{
  const topNin = makeCtx([]).leagueTopSpecies(1500, 10, null, false, 'great').find(r => /^Ninetales/.test(r.name));
  t.ok('3 fixture: the Great top row is Ninetales (Shadow)', !!topNin && / \(Shadow\)$/.test(topNin.name), topNin && topNin.name);
  const nin = mk('Ninetales');
  let r = rowOf(greatRows(makeCtx([nin])), 'Ninetales');
  t.ok('3 a perfect normal Ninetales is READY on the Shadow row, not GET', !!r && r.status === 'READY' && r.p === nin, r && [r.status, r.detail]);
  t.ok('3 the row says it is the normal version', !!r && /normal version/.test(r.detail), r && r.detail);
  const gap = makeCtx([nin]).slotGapRows().find(g => g.league === 'great');
  t.ok('3 slotGapRows no longer lists the Ninetales row as a gap', !!gap ? !gap.rows.some(x => /Ninetales/.test(x.name)) : true, gap && gap.rows.map(x => x.name));
  const sh = mk('Altaria', { shadow: true });
  r = rowOf(greatRows(makeCtx([sh])), 'Altaria');
  t.ok('3 a perfect Shadow Altaria is READY on the Altaria row, not GET', !!r && r.status === 'READY' && r.p === sh, r && [r.status, r.detail]);
  t.ok('3 the row says it is the Shadow', !!r && /Shadow/.test(r.detail), r && r.detail);
  // a row with a copy of its own variant carries no note
  r = rowOf(greatRows(makeCtx([mk('Altaria')])), 'Altaria');
  t.ok('3 control: a normal Altaria on the Altaria row carries no variant note', !!r && r.status === 'READY' && !/counts here/.test(r.detail), r && r.detail);
  // a variant with no tier of its own (shadow-only row) does not count
  const so = ['great', 'ultra'].map(lk => Object.keys(m.pvpTableFor(lk)).find(k => m.pvpShadowOnly(k, lk))).filter(Boolean);
  t.ok('3 fixture: shadow-only rows exist (a normal copy there has no tier)', so.length > 0, so);
}

// ---- 4: Master tags are one entry per line --------------------------------------------------------------------------------------------------
{
  const chains = { Beldum: ['Beldum', 'Metang', 'Metagross'], Metang: ['Beldum', 'Metang', 'Metagross'], Metagross: ['Beldum', 'Metang', 'Metagross'] };
  const rs = ['Beldum', 'Metang', 'Metagross'].map(n => mon(n, [15, 15, 15], { cp: 1000 }));
  const ctx = makeCtx(rs, { chains });
  const g = ctx.tagGroups().find(x => x.key === 'ML-S');
  t.ok('4 fixture: the ML-S tag exists', !!g);
  t.eq('4 Beldum + Metang + Metagross are one ML-S entry', g ? g.members.length : -1, 1);
  const two = makeCtx([...rs, mon('Metagross', [15, 14, 15], { cp: 4000 })], { chains }).tagGroups().find(x => x.key === 'ML-S');
  t.eq('4 a second Metagross copy is still left out (one per line)', two ? two.members.length : -1, 1);
}

// ---- 5: Master Mega table: spread gate and level cap ---------------------------------------------------------------------------------------
{
  const pk = m.primalFormsFor('kyogre').find(f => f.form === 'primal').base;
  t.ok('5 fixture: Kyogre 0/15/15 is 95%+ as Primal but fails the Master spread gate', m.rankPctForLeague(pk, [0, 15, 15], 'master', false) >= 95 && m.masterSpreadOk(pk, [0, 15, 15], false) === false);
  const kyo = n => megas => megas.filter(x => /Kyogre/.test(x.name));
  t.eq('5 a Kyogre 0/15/15 is not a Primal pick', kyo()(makeCtx([mon('Kyogre', [0, 15, 15], { cp: 3000 })]).megaReadyData(12, 10000)).length, 0);
  t.eq('5 a Kyogre 15/15/15 is', kyo()(makeCtx([mon('Kyogre', [15, 15, 15], { cp: 3000 })]).megaReadyData(12, 10000)).length, 1);
  t.eq('5 the better of two Kyogre copies is the one shown', /IV rank 100%/.test((kyo()(makeCtx([mon('Kyogre', [0, 15, 15], { cp: 3000 }), mon('Kyogre', [15, 15, 15], { cp: 3000 })]).megaReadyData(12, 10000))[0] || {}).text || ''), true);
  // Great tables are not gated
  const sab = makeCtx([mon('Sableye', [0, 15, 15], { cp: 1400 })]).megaReadyData(12, 1500);
  t.ok('5 the Great Mega table has no Master gate (Sableye shows)', sab.some(x => /Sableye/.test(x.name)), sab.map(x => x.name));
  // the Settings level cap applies: at level 40 a Mega that fits at L50 is judged at L40
  const seen = [];
  const c = makeCtx([mon('Sableye', [0, 15, 15], { cp: 1400 })], null, Object.assign(Object.create(m), { withPvpMaxLevel: (lvl, fn) => { seen.push(lvl); return m.withPvpMaxLevel(lvl, fn); } }));
  c.state.pvpMaxLevel = 40;
  c.megaReadyData(12, 1500);
  t.ok('5 megaReadyData runs under the Settings level cap', seen.length > 0 && seen.every(l => l === 40), seen);
  // no atCap / stubbed mechanics: still works
  const stub = makeCtx([mon('Sableye', [0, 15, 15], { cp: 1400 })], { atCap: undefined });
  t.ok('5 without atCap the picks are as before', stub.megaReadyData(12, 1500).some(x => /Sableye/.test(x.name)));
}

// ---- 6: Paldean Tauros forms -----------------------------------------------------------------------------------------------------------------
{
  for (const [form, key] of [['paldea_aqua', 'tauros_aqua'], ['paldea_blaze', 'tauros_blaze'], ['paldea_combat', 'tauros_combat'], ['Paldean Combat', 'tauros_combat']]) {
    const e = m.pvpTierFor('Tauros', false, 'great', form), want = m.PVP_TIER_GREAT[key];
    t.ok('6 Tauros ' + form + ' reads the ' + key + ' row', !!e && !!want && e.tier === want.tier && e.score === want.score, [e, want && want.tier]);
  }
  const kanto = m.pvpTierFor('Tauros', false, 'great', '');
  t.ok('6 control: a Kanto Tauros still reads the Kanto row', !!kanto && kanto.score === m.PVP_TIER_GREAT.tauros.score);
  t.ok('6 control: a Galarian Stunfisk is still strict (own row)', m.pvpTierFor('Stunfisk', false, 'great', 'galarian') !== m.pvpTierFor('Stunfisk', false, 'great', ''));
}

// ---- 7: squadWhy and an evolving copy ----------------------------------------------------------------------------------------------------------
{
  const ivs = bestIvs('Altaria', 'great');
  const swablu = mon('Swablu', ivs, { cp: 600, great: { rankPct: rankOf('Altaria', ivs, 'great'), evolvesTo: 'Altaria' }, ultra: { rankPct: 50, evolvesTo: 'Altaria' }, little: { rankPct: 50, evolvesTo: 'Altaria' } });
  const ctx = makeCtx([swablu, mk('Melmetal'), mk('Mimikyu')], { chains: { Swablu: ['Swablu', 'Altaria'] } });
  const team = ctx.pvpTeamFor('great');
  t.ok('7 fixture: the Swablu is in the squad as Altaria', !!team && team.members.some(c => c.p === swablu && c.id === 'altaria'), team && team.members.map(c => c.id));
  t.ok('7 squadWhy("Altaria") finds the Swablu in the squad', /In your squad/.test(ctx.squadWhy('great', null, undefined, 'Altaria', team)), ctx.squadWhy('great', null, undefined, 'Altaria', team));
  // left out for team balance: the reason must come from the Altaria matchups, not 'no matchup data'
  const out = makeCtx([swablu], { chains: { Swablu: ['Swablu', 'Altaria'] } });
  const why = out.squadWhy('great', null, undefined, 'Altaria', { members: [{ p: mk('Melmetal'), a: { rank: 100 }, mu: { counters: [], matchups: [] } }] });
  t.ok('7 a left-out Swablu is judged on the Altaria matchups', /Eligible/.test(why), why);
}

// ---- 8: stubbed mechanics (no pvpRowKeyFor) keep the old behaviour --------------------------------------------------------------------------
{
  const stubM = Object.create(m); stubM.pvpRowKeyFor = undefined;
  const p = mk('Altaria');
  const r = rowOf(makeCtx([p], null, stubM).cupBuildRows('great', null, 'great', 1500, false), 'Altaria');
  t.ok('8 without pvpRowKeyFor a plain Altaria is still READY', !!r && r.status === 'READY', r && r.status);
  const team = makeCtx([p, mk('Melmetal'), mk('Mimikyu')], null, stubM).pvpTeamFor('great');
  t.ok('8 without pvpRowKeyFor the squad still forms', !!team && team.members.length === 3);
}

t.exit();
