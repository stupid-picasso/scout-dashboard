#!/usr/bin/env node
/**
 * test_mega_modes.js - Mega Edition squad modes: "Mega evolved now" marks, Mode A / Mode B, and the Meta-first team that flags the gaps.
 *   1. A mark is { at, key } with an 8 hour life, judged lazily on read: live inside 8 h, gone after, gone when stamped in the future (clock moved back),
 *      and a reload (liveMegaMarks) keeps only the live ones. Only species with a Mega / Primal form in the game master can be marked (a regional copy cannot).
 *   2. Mode A (default) never uses a Mega form, marked or not. Mode B (opts.mega) rates a marked Pokemon on PvPoke's Mega row: Mega base stats, Mega typing, Mega CP.
 *      An expired mark, an unmarked copy, a table with no Mega row for it, and an open league all leave it out of Mode B's Mega slot.
 *   3. Meta first, flag the gaps (opts.meta): a top species with a weak spread, missing moves or a CP under the floor is still picked, tagged with what it lacks and the cost
 *      (power-up plan and price, TM kind and stock, better copy). The team you can field today (no opts) stays the old one: it does not take that copy.
 *   4. One quality rule: the Meta team uses the same shared-type penalty (squadTypeShare / teamQualityRules); the page without opts is unchanged.
 * Methods are extracted from Scout Dashboard.dc.html and run on synthetic rosters against the real pokemon-mechanics.js tables.
 *   node scripts/test_mega_modes.js     (MEGA_SRC / MEGA_MECH run it against another copy of the page / mechanics source)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.MEGA_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = (() => {
  const vctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
  vm.createContext(vctx);
  vm.runInContext(fs.readFileSync(process.env.MEGA_MECH || path.join(ROOT, 'pokemon-mechanics.js'), 'utf8'), vctx);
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
  'pvpAssess', '_pvpAssessRaw', 'moveKey', 'gradeMeets', 'pvpTeamFor', 'tmNeedNote', 'typeOf', 'typesOf', 'moveNotLearnable', 'needsEliteTM', '_needsEliteTMRaw',
  'copyGradeFor', 'copyGradeMeets', 'copyGradeText', 'teamQualityRules', 'squadTypeShare', 'baseStatsOf', 'evalLevelOf', 'leagueBand', 'inBand', 'powerUpPlanFor', 'powerUpCostFor',
  'megaMarkMs', 'liveMegaMarks', 'megaFormOptionsFor', 'megaMarkOf', 'megaLeftText', 'megaMarkTag', 'setMegaMark', 'megaMarkCard', 'megaCopyOf', 'megaSwapRoster', 'metaGapsFor'];
function makeCtx(roster, extra, state) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, roster, typeTable: {}, megaMarks: {}, resources: {}, ...(state || {}) }, _rmemo: (tag, o, k, fn) => fn() };
  // A page without the new methods (origin/main) gets no-ops, so the checks fail on behaviour instead of crashing.
  NAMES.forEach(n => { const f = method(n); ctx[n] = f ? f.bind(ctx) : Object.assign(() => undefined, { missing: true }); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, ivsOf: p => [p.atkIV, p.defIV, p.staIV], leagueUsable: (p, lk) => !Number.isFinite(p.cp) || p.cp <= m.leagueOf(lk).cap,
    pvpSimMu: () => null, evoInfoFor: () => null, memoDeps: () => ({}), sameDeps: () => false, seasonLeague: () => null, evoChainNames: p => [p.name], megaEvolveInfoFor: () => null,
    candyRecFor: () => ({}), candyKey: n => String(n).toLowerCase(), isPurified: () => false, haptic: () => {},
    setState(patch, cb) { Object.assign(ctx.state, patch); if (cb) cb(); }
  }, extra || {});
  return ctx;
}
const dexOf = n => m.resolveDexByName(n);
const mon = (name, ivs, o) => ({ idx: name + (o && o.form || '') + ivs.join('/') + (o && o.shadow ? 's' : '') + (o && o.tag || ''), name, dex: dexOf(name), atkIV: ivs[0], defIV: ivs[1], staIV: ivs[2], cp: 1400, ...o });
const baseOf = (name, form) => (form && m.BASE_STATS_BY_FORM[dexOf(name) + '_' + m.formBaseKey(form)]) || m.BASE_STATS[dexOf(name)];
const rankOf = (name, ivs, lk, form, sh) => m.rankPctForLeague(baseOf(name, form), ivs, lk, !!sh);
const withRanks = (name, ivs, o) => mon(name, ivs, { great: { rankPct: rankOf(name, ivs, 'great'), evolvesTo: name }, ultra: { rankPct: rankOf(name, ivs, 'ultra'), evolvesTo: name },
  little: { rankPct: rankOf(name, ivs, 'little'), evolvesTo: name }, ...o });
const bestIvs = (name, lk) => { let b = null; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = rankOf(name, [a, d, s], lk); if (!b || r > b.r) b = { ivs: [a, d, s], r }; } return b.ivs; };
const TABLE = 'cup:mega@1500';
// A copy with PvPoke's recommended moves for this table, the level that fills the cap and the CP that gives.
const ready = (name, o) => {
  const ivs = (o && o.ivs) || bestIvs(name, 'great'), ms = m.pvpMovesetFor(name, false, TABLE, '') || m.pvpMovesetFor(name, false, 'great', '');
  const lvl = m.maxLevelUnderCap(baseOf(name), ivs, 1500);
  return withRanks(name, ivs, { lvlMin: lvl, lvlMax: lvl, cp: m.cpFor(baseOf(name), ivs, lvl), quickMove: ms.fast.replace(/\b\w/g, c => c.toUpperCase()), chargeMove: ms.charged[0].replace(/\b\w/g, c => c.toUpperCase()), chargeMove2: ms.charged[1] ? ms.charged[1].replace(/\b\w/g, c => c.toUpperCase()) : undefined, ...o });
};
const HOUR = 3600000, NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const has = n => { const f = makeCtx([])[n]; return typeof f === 'function' && !f.missing; };

// ---- 1: the mark ----------------------------------------------------------------------------------------------------------------------------------
{
  const sab = ready('Sableye'), pika = mon('Pikachu', [10, 10, 10]), zard = mon('Charizard', [15, 15, 15]), kyo = mon('Kyogre', [15, 15, 15]), alo = mon('Raichu', [15, 15, 15], { form: 'alola' });
  const c = makeCtx([sab]);
  t.ok('1 the mark helpers exist', ['liveMegaMarks', 'megaFormOptionsFor', 'megaMarkOf', 'setMegaMark', 'megaMarkCard'].every(has));
  if (has('megaFormOptionsFor')) {
    t.eq('1 Sableye has one Mega form', c.megaFormOptionsFor(sab).map(o => o.key), ['mega']);
    t.eq('1 Pikachu has none', c.megaFormOptionsFor(pika), []);
    t.eq('1 Charizard has Mega X and Mega Y', c.megaFormOptionsFor(zard).map(o => o.label), ['Mega X', 'Mega Y']);
    t.eq('1 Kyogre has Primal', c.megaFormOptionsFor(kyo).map(o => o.label), ['Primal']);
    t.eq('1 an Alolan Raichu has none (another Pokemon than the Mega table names)', c.megaFormOptionsFor(alo), []);
    t.eq('1 a species with no form has no card block', c.megaMarkCard(pika).has, false);
    t.eq('1 Sableye has a card block with one chip', c.megaMarkCard(sab).rows.map(r => r.label), ['Mega']);
  }
  if (has('megaMarkOf')) {
    const at = NOW - 3 * HOUR;
    const k = makeCtx([sab], {}, { megaMarks: { [sab.idx]: { at, key: 'mega' } } });
    const mk = k.megaMarkOf(sab, NOW);
    t.ok('1 a mark 3 h old is live with about 5 h left', !!mk && Math.abs(mk.left - 5 * HOUR) < 1000 && mk.label === 'Mega', mk && mk.left);
    const tagNow = Date.now; Date.now = () => NOW;
    try { t.eq('1 the tag names the form and says how long is left', k.megaMarkTag(sab), 'Mega now, 5h left'); } finally { Date.now = tagNow; }
    t.eq('1 exactly 8 h is gone', k.megaMarkOf(sab, at + 8 * HOUR), null);
    t.ok('1 one minute under 8 h is still live', !!k.megaMarkOf(sab, at + 8 * HOUR - 60000));
    t.eq('1 9 h later is gone (nothing had to run)', k.megaMarkOf(sab, NOW + 6 * HOUR), null);
    const fut = makeCtx([sab], {}, { megaMarks: { [sab.idx]: { at: NOW + 2 * HOUR, key: 'mega' } } });
    t.eq('1 a mark stamped in the future is not live', fut.megaMarkOf(sab, NOW), null);
    t.eq('1 a mark for a form the species does not have is not live', makeCtx([sab], {}, { megaMarks: { [sab.idx]: { at, key: 'mega_x' } } }).megaMarkOf(sab, NOW), null);
    t.eq('1 reload keeps only the live marks', Object.keys(k.liveMegaMarks({ a: { at, key: 'mega' }, b: { at: NOW - 9 * HOUR, key: 'mega' }, c: { at: 'x' }, d: null }, NOW)), ['a']);
    const q = makeCtx([sab]), realNow = Date.now;
    q.setMegaMark(sab, 'mega');
    t.ok('1 setMegaMark stores { at, key } with the current time', !!q.state.megaMarks[sab.idx] && q.state.megaMarks[sab.idx].key === 'mega' && Math.abs(q.state.megaMarks[sab.idx].at - realNow()) < 5000);
    t.ok('1 the mark is live right after', !!q.megaMarkOf(sab));
    q.setMegaMark(sab, null);
    t.eq('1 clearing removes it', q.megaMarkOf(sab), null);
    q.state.megaMarks = { old: { at: Date.now() - 9 * HOUR, key: 'mega' } };
    q.setMegaMark(sab, 'mega');
    t.eq('1 setting one drops other expired marks', Object.keys(q.state.megaMarks), [sab.idx]);
  }
}

// ---- 2: Mode A / Mode B ----------------------------------------------------------------------------------------------------------------------------
const names = tm => tm ? tm.members.map(c => c.p.megaOf ? c.p.megaLabel : c.p.name).sort().join(' + ') : null;
{
  const sabIvs = bestIvs('Sableye', 'great');
  // a Sableye whose level fits the cap as a Mega
  const megaBase = m.megaFormsFor('sableye')[0].base, lvl = m.maxLevelUnderCap(megaBase, sabIvs, 1500);
  const sab = withRanks('Sableye', sabIvs, { lvlMin: lvl, lvlMax: lvl, cp: m.cpFor(baseOf('Sableye'), sabIvs, lvl), quickMove: 'Shadow Claw', chargeMove: 'Foul Play', chargeMove2: 'Dazzling Gleam' });
  const alt = ready('Altaria'), mim = ready('Mimikyu'), clo = ready('Florges');
  const roster = [sab, alt, mim, clo];
  const at = NOW - 2 * HOUR, marks = { [sab.idx]: { at, key: 'mega' } };
  const realNow = Date.now; Date.now = () => NOW;
  try {
    const A = makeCtx(roster, {}, { megaMarks: marks }).pvpTeamFor('great', null, TABLE);
    t.ok('2 fixture: Mode A builds a squad from the plain forms', !!A, A);
    t.ok('2 Mode A (default) uses no Mega form even with a Pokemon marked', !!A && A.members.every(c => !c.p.megaOf));
    const B = makeCtx(roster, {}, { megaMarks: marks }).pvpTeamFor('great', null, TABLE, { mega: true });
    t.ok('2 Mode B takes the marked Sableye as Mega Sableye', !!B && B.members.some(c => c.p.megaOf && c.p.megaLabel === 'Mega Sableye'), names(B));
    const ms = B && B.members.find(c => c.p.megaOf);
    t.ok('2 the Mega member is rated on PvPoke\'s Mega row (tier S, score 94.2)', !!ms && ms.a.tier === 'S' && Math.abs(ms.a.tierScore - 94.2) < 0.01, ms && [ms.a.tier, ms.a.tierScore]);
    t.ok('2 its rank is worked out on the Mega base stats, not the plain Sableye', !!ms && Math.abs(ms.a.rank - m.rankPctForLeague(megaBase, sabIvs, 'great', false)) < 1e-6 && Math.abs(ms.a.rank - rankOf('Sableye', sabIvs, 'great')) > 0.01, ms && ms.a.rank);
    t.ok('2 its CP is the Mega CP at the same level (higher than the plain CP) and it is typed by the Mega form', !!ms && ms.p.cp === m.cpFor(megaBase, sabIvs, lvl) && ms.p.cp > sab.cp && ms.tys.join() === 'Dark,Ghost', ms && [ms.p.cp, sab.cp, ms.tys]);
    t.ok('2 it takes the species slot: the plain Sableye is not also on the squad', !!B && B.members.filter(c => (c.p.megaOf || c.p).name === 'Sableye').length === 1);
    t.eq('2 Mode B with the mark expired is Mode A', names(makeCtx(roster, {}, { megaMarks: { [sab.idx]: { at: NOW - 9 * HOUR, key: 'mega' } } }).pvpTeamFor('great', null, TABLE, { mega: true })), names(A));
    t.eq('2 Mode B with nothing marked is Mode A', names(makeCtx(roster).pvpTeamFor('great', null, TABLE, { mega: true })), names(A));
    const open = makeCtx(roster, {}, { megaMarks: marks }).pvpTeamFor('great', null, undefined, { mega: true });
    t.ok('2 in an open league (no Mega table) a marked Pokemon never becomes a Mega member', !open || open.members.every(c => !c.p.megaOf), open && names(open));
    const info = { marked: [], used: [], left: [] };
    makeCtx(roster, {}, { megaMarks: { ...marks, [mim.idx]: { at, key: 'mega' } } }).megaSwapRoster(roster, 'great', TABLE, NOW, info);
    t.ok('2 a marked Pokemon with no Mega form is ignored; Sableye is used', JSON.stringify(info.used) === '["Mega Sableye"]' && info.left.length === 0, info);
    const info4 = { marked: [], used: [], left: [] };
    makeCtx(roster, {}, { megaMarks: { [alt.idx]: { at, key: 'mega' } } }).megaSwapRoster(roster, 'great', TABLE, NOW, info4);
    t.ok('2 Altaria has a Mega form but PvPoke has no Mega Altaria row in this table: left out, named', info4.left.join() === 'Altaria' && info4.used.length === 0, info4);
    const malIvs = bestIvs('Malamar', 'great'), malLvl = m.maxLevelUnderCap(m.megaFormsFor('malamar')[0].base, malIvs, 1500);
    const mal = withRanks('Malamar', malIvs, { lvlMin: malLvl, lvlMax: malLvl, cp: m.cpFor(baseOf('Malamar'), malIvs, malLvl) }), malBig = ready('Malamar'), info2 = { marked: [], used: [], left: [], over: [] };
    makeCtx([mal], {}, { megaMarks: { [mal.idx]: { at, key: 'mega' } } }).megaSwapRoster([mal], 'great', 'cup:mega@1500', NOW, info2);
    t.ok('2 Malamar has a Mega row in this table and, at a level that fits the cap as a Mega, is used', info2.used && info2.used.join() === 'Mega Malamar', info2);
    const info5 = { marked: [], used: [], left: [], over: [] };
    const swapped = makeCtx([malBig], {}, { megaMarks: { [malBig.idx]: { at, key: 'mega' } } }).megaSwapRoster([malBig], 'great', 'cup:mega@1500', NOW, info5);
    t.ok('2 a Malamar that fills the cap as a plain Pokemon is over the cap as a Mega: not used, named with its Mega CP', info5.used.length === 0 && /^Mega Malamar \d+ CP$/.test((info5.over || [])[0] || '') && swapped.length === 0, info5);
    // Mode B in a table with no Mega row for the marked species: it is left out and named
    const info3 = { marked: [], used: [], left: [] };
    makeCtx([sab], {}, { megaMarks: marks }).megaSwapRoster([sab], 'great', 'cup:colormega@1500', NOW, info3);
    t.ok('2 a marked species with no Mega row in the table is left out and named', info3.left && info3.left.join() === 'Sableye' && info3.used.length === 0, info3);
  } finally { Date.now = realNow; }
}

// ---- 3: Meta first, flag the gaps -----------------------------------------------------------------------------------------------------------------
{
  // The ready trio plus a top-score Melmetal that lacks everything: low CP (under the floor), no recommended moves, a middling spread.
  const alt = ready('Altaria'), mim = ready('Mimikyu'), flo = ready('Florges');
  const melIvs = [4, 13, 13];
  const mel = withRanks('Melmetal', melIvs, { cp: m.cpFor(baseOf('Melmetal'), melIvs, 10), lvlMin: 10, lvlMax: 10, quickMove: 'Thunder Shock', chargeMove: 'Rock Slide' });
  const roster = [alt, mim, flo, mel];
  const today = makeCtx(roster).pvpTeamFor('great', null, TABLE);
  const metaFn = (rs, extra, state, o) => makeCtx(rs, extra, state).pvpTeamFor('great', null, TABLE, { meta: true, ...(o || {}) });
  const meta = metaFn(roster);
  const mnames = x => x ? x.members.map(c => c.p.name).sort().join(' + ') : null;
  t.ok('3 fixture: Melmetal is S tier in this table with rank 80%+ and is not ready', (() => { const a = makeCtx(roster).pvpAssess(mel, 'great', TABLE); return !!a && a.tier === 'S' && a.rank >= 80 && a.movesOk === false; })());
  t.ok('3 the team you can field today does not take the unready Melmetal', !!today && !today.members.some(c => c.p.name === 'Melmetal'), mnames(today));
  t.ok('3 the Meta team takes Melmetal, the best species', !!meta && meta.members.some(c => c.p.name === 'Melmetal') && meta.meta === true, mnames(meta));
  const mm = meta && meta.members.find(c => c.p.name === 'Melmetal');
  const kinds = mm && mm.gaps ? mm.gaps.map(g => g.kind) : null;
  t.eq('3 Melmetal is tagged: power up, moves, spread (in that order)', kinds, ['power', 'moves', 'spread']);
  t.ok('3 the power-up tag names the level and CP, with the stardust and candy price', !!mm && /^power up to L\d+ \(about \d+ CP\)$/.test(mm.gaps[0].text) && /stardust/.test(mm.gaps[0].cost) && /candy/.test(mm.gaps[0].cost), mm && mm.gaps[0]);
  t.ok('3 the moves tag names the missing moves and the TM it takes', !!mm && /^Needs .*(Thunder Shock|Double Iron Bash|Dynamic Punch)/i.test(mm.gaps[1].text) && /TM/.test(mm.gaps[1].cost), mm && mm.gaps[1]);
  t.ok('3 the spread tag says what is wrong and that only a better copy fixes it', !!mm && /IV rank \d+%|Spread:/.test(mm.gaps[2].text) && /better copy/.test(mm.gaps[2].cost), mm && mm.gaps[2]);
  t.ok('3 the ready members carry no gaps', !!meta && meta.members.filter(c => c.p.name !== 'Melmetal').every(c => Array.isArray(c.gaps) && c.gaps.length === 0), meta && meta.members.map(c => [c.p.name, c.gaps]));
  const stock = metaFn(roster, {}, { resources: { chargedTM: 0, eliteChargedTM: 3 } });
  const gm = stock && ((stock.members.find(c => c.p.name === 'Melmetal') || {}).gaps || []).find(g => g.kind === 'moves');
  t.ok('3 the TM tag shows the stock the person logged and is marked short when it is not enough', !!gm && /\(have 0\)/.test(gm.cost) && gm.short === true, gm);
  // a copy under rank 80 is not offered at all (a different Pokemon to look for)
  const low = makeCtx(roster), realAssess = low.pvpAssess;
  low.pvpAssess = (p, lk, tk) => { const a = realAssess(p, lk, tk); return a && p.name === 'Melmetal' ? { ...a, rank: 70 } : a; };
  t.ok('3 a Melmetal under rank 80% is not picked even by the Meta team', !((low.pvpTeamFor('great', null, TABLE, { meta: true }) || { members: [] }).members.some(c => c.p.name === 'Melmetal')));
  // the Meta team keeps the shared-type penalty: it is the same squadTypeShare result, on the squad
  t.ok('3 the Meta team carries the same type line as any squad', !!meta && typeof meta.typeLine === 'string' && meta.typeShare && typeof meta.typeShare.penalty === 'number');
  // no opts: the squad is what it was (no gaps, no meta flag), and opts {} changes nothing
  t.ok('3 without opts the squad has no gaps and no meta flag', !!today && today.meta === undefined && today.members.every(c => c.gaps === undefined));
  t.eq('3 opts {} is the same squad as no opts', mnames(makeCtx(roster).pvpTeamFor('great', null, TABLE, {})), mnames(today));
  // Meta in the open league also works but a team of ready copies has no gaps
  const allReady = metaFn([alt, mim, flo]);
  t.ok('3 three ready copies: the Meta team is the same three with nothing to fix', !!allReady && allReady.members.every(c => (c.gaps || [null]).length === 0) && mnames(allReady) === mnames(makeCtx([alt, mim, flo]).pvpTeamFor('great', null, TABLE)), mnames(allReady));
}

// ---- 4: the page wiring ------------------------------------------------------------------------------------------------------------------------------
{
  t.ok('4 the PvP page offers the mode switch and the Meta card only in a Mega Edition cup', /const megaEdition = megaMode;/.test(SRC) && /metaRaw = megaEdition \? this\.pvpTeamFor\(/.test(SRC) && /const teamRaw = megaEdition \? this\.pvpTeamFor\([^)]*\{ mega: megaOn \}\) : this\.pvpTeamFor\(leagueKey, eligibleFn, tableKey\);/.test(SRC));
  t.ok('4 the detail card has the Mega evolved block and the roster rows carry the marker', /data-mega-mark/.test(SRC) && /this\.megaMarkTag\(p\), this\.rowTag\(this\.maxTagFor\(p\)\)/.test(SRC));
  t.ok('4 the mark is not a synced field (it is device-local)', !/R\('megaMarks'/.test(SRC) && /scout\.megaMarks\.v1/.test(SRC));
}

t.exit();
