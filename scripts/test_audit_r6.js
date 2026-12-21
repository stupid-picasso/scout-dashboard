#!/usr/bin/env node
/**
 * test_audit_r6.js - audit round 6 fixes, each on the real source member:
 *   A setCaughtHow re-solves from CP/HP, so clearing or lowering the floor widens a narrowed row back
 *   B the Keep-best wipe warnings tell a shadow from a normal copy of the same species
 *   C a measured spread below the floor for how it was caught is held as "Data inconsistent"
 *   D power-up / second-move / buddy ties break by CP then idx; trade-received copies are never lucky-trade fodder
 *   E saveCutTarget / saveBagCapacity refuse a value over 5000 and say so
 *   G empty-feed wording, 24-hour event end day, Master-only power-up wording, ICS empty id / name, CSV guard on tab and CR
 *   H CP multipliers from 40.5 up are the RMS of the whole levels; I Basculegion Defense; J Little Cup is for basic species only
 * USAGE: node scripts/test_audit_r6.js     SCOUT_SRC=<path> runs it on another copy of the source (each check must fail on the old one)
 */
const { checker, loadMechanics } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const m = loadMechanics();
const t = checker();
const mk = (names, stubs, state) => { const Sim = makeClass(SRC, names, {}); const c = new Sim(); c.mechanics = m; c.state = state || {}; Object.assign(c, stubs || {}); return c; };

// ---- A
(function a() {
  const base = m.BASE_STATS[16], cp = m.cpFor(base, [14, 13, 12], 15), hp = m.hpFor(base, 12, 15);
  const all = m.solveIVs(base, cp, hp);
  const patches = [];
  const c = mk(['caughtHowOptions', 'caughtHowKey', 'originFloorOf', 'floorCands', 'setCaughtHow', 'isPurified', 'ivsOf'], {
    haptic() {}, patchMon(idx, patch) { patches.push(patch); }, baseStatCandidates: () => [{ base, form: '' }]
  });
  let row = { idx: 'r', name: 'Pidgey', dex: 16, cp, hp, atkIV: null, defIV: null, staIV: null, ivRange: m.candidateRange(all), ivCandidates: all.length };
  c.setCaughtHow(row, 'tradeBest');
  const narrowed = patches.pop();
  t.ok('A0 the floor narrows the range', narrowed.ivCandidates < all.length, narrowed);
  row = { ...row, ...narrowed };
  c.setCaughtHow(row, '');
  const wide = patches.pop();
  t.eq('A1 clearing the origin widens it back to every candidate', wide.ivCandidates, all.length);
  c.setCaughtHow({ ...row, caughtHow: null, ...wide }, 'floor10');
  const high = patches.pop();
  c.setCaughtHow({ ...row, ...wide, ...high }, 'tradeBest');
  const lower = patches.pop();
  t.ok('A2 a lower floor than the one set widens (floor10 to tradeBest)', lower.ivCandidates > high.ivCandidates, [lower.ivCandidates, high.ivCandidates]);
  const meas = { idx: 'm', name: 'Pidgey', dex: 16, cp, hp, atkIV: 1, defIV: 2, staIV: 3, ivMeasured: true };
  c.setCaughtHow(meas, '');
  t.eq('A3 a measured row only gets the field', patches.pop(), { caughtHow: null });
})();

// ---- B
(function b() {
  const c = mk(['cutWipedSpecies', 'cutWipedSingles']);
  const P = (idx, name, dex, sp) => ({ idx, name, dex, form: '', shadowPurified: sp || '0' });
  const roster = [P(1, 'Pidgey', 16), P(2, 'Pidgey', 16, '1'), P(3, 'Rattata', 19, '1'), P(4, 'Rattata', 19, '1'), P(5, 'Rattata', 19)];
  const shown = ids => ids.map(i => ({ p: roster[i - 1] }));
  t.eq('B1 a lone shadow cut while the normal copy stays is named', c.cutWipedSingles(roster, shown([2])).map(x => x.name), ['Pidgey (shadow)']);
  t.eq('B2 two shadows cut while a normal copy stays are named', c.cutWipedSpecies(roster, shown([3, 4])).map(x => [x.name, x.n]), [['Rattata (shadow)', 2]]);
  t.eq('B3 a normal species cut together with its shadow stays one group name each', c.cutWipedSingles(roster, shown([1, 2])).map(x => x.name), ['Pidgey', 'Pidgey (shadow)']);
})();

// ---- C
(function cc() {
  const KEEP = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'bTierLeagues', 'replacedBy', 'leagueIndexOf', 'leagueListFor', 'leagueWinner', 'leagueCopyBeats', 'moveCoverOk', 'leaguePowerPenalty', 'leagueEffRank', 'isShadow', 'isPurified', 'needsAppraisal', 'floorNote', 'originFloorOf', 'caughtHowKey', 'caughtHowOptions'];
  const STUBS = {
    memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; },
    sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
    risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
    megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
    evoChainNames: q => [q.name], evoInfoFor: () => null, moveKey: n => String(n).toLowerCase(), goodLeagues: () => [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0
  };
  const mon = (o) => ({ idx: o.idx, name: 'Pidgey', dex: 16, form: '', ivMeasured: true, atkIV: 3, defIV: 3, staIV: 3, ivAvg: 20, cp: 300, shadowPurified: '0', great: { rankPct: 50 }, ...o });
  const roster = [mon({ idx: 1, lucky: true }), mon({ idx: 2, lucky: false })];
  const c = mk(KEEP, { ...STUBS, roster }, { cutTarget: 300 });
  const k = c.keepContext(roster);
  const hasInc = p => c.keepFull(p, k).hard.some(x => /^Data inconsistent/.test(x)) || c.keepFull(p, k).soft.some(x => /^Data inconsistent/.test(x));
  t.eq('C1 a lucky copy measured 3/3/3 (below the lucky floor) is held as inconsistent, a normal 3/3/3 is not', [hasInc(roster[0]), hasInc(roster[1])], [true, false]);
})();

// ---- D
(function d() {
  const R = { powerUpRank: 90, evolveIv: 60, luckyTradeIvBelow: 90, luckyTradeKeepRank: 95, secondMoveRank: 80 };
  const mk2 = roster => mk(['buildOptimizePlan', 'luckyFodderSkip', 'luckyFodderCmp', 'caughtHowKey', 'caughtHowOptions'], {
    keepRules: () => R, bestRank: p => p.rank || 0, evolvesToName: () => null, evolveQueue: () => [], keepContext: () => ({ typeBest: {} }), transferSafePool: () => [],
    isShadow: () => false, keepReasons: () => [], eventHeldIds: () => new Set(), littleHeldIds: () => new Set(), evoInfoFor: () => null
  }, { completedIds: [] });
  const P = (idx, o) => ({ idx, name: 'Mon' + idx, dex: 100 + (idx % 3), rank: 92, cp: 1000, ivAvg: 70, chargeMove: 'A', chargeMove2: null, ...o });
  const a = [P('a', { cp: 900 }), P('b', { cp: 1200 }), P('c', { cp: 1200 }), P('d', { cp: 1100 })];
  const plan1 = mk2().buildOptimizePlan(a), plan2 = mk2().buildOptimizePlan(a.slice().reverse());
  const ids = l => l.map(p => p.idx);
  t.eq('D1 power-up ties: higher CP first, then idx, whatever the roster order', [ids(plan1.powerUp), ids(plan2.powerUp)], [['b', 'c', 'd', 'a'], ['b', 'c', 'd', 'a']]);
  t.eq('D2 second-move ties break the same way', [ids(plan1.needsSecondMove), ids(plan2.needsSecondMove)], [['b', 'c', 'd', 'a'], ['b', 'c', 'd', 'a']]);
  t.eq('D3 buddy pick on a tie is the higher CP, lowest idx, in either order', [plan1.buddySuggestion.idx, plan2.buddySuggestion.idx], ['b', 'b']);
  const f = [P('x', { rank: 10, caughtHow: 'tradeGood' }), P('y', { rank: 10 }), P('z', { rank: 10, caughtHow: 'wild' })];
  t.eq('D4 a copy received in a trade is not lucky-trade fodder', ids(mk2().buildOptimizePlan(f).luckyTrade).sort(), ['y', 'z']);
})();

// ---- E
(function e() {
  const run = (name, draft, state) => {
    const c = mk([name, 'cleanCutTarget'], { setState(p) { Object.assign(this.state, p); } }, { ...state });
    c.state[name === 'saveCutTarget' ? 'cutTargetDraft' : 'bagCapacityDraft'] = draft;
    c[name]();
    return c.state;
  };
  const cut = run('saveCutTarget', '6000', { cutTarget: 300 });
  t.ok('E1 a keep-best target over 5000 is refused, the old one stays, and a message is set', cut.cutTarget === 300 && cut.limitMsg && /5,000/.test(cut.limitMsg.text), cut);
  const bag = run('saveBagCapacity', '5001', { bagCapacity: 1500 });
  t.ok('E2 a bag size over 5000 is refused, the old one stays, and a message is set', bag.bagCapacity === 1500 && bag.limitMsg && /5,000/.test(bag.limitMsg.text), bag);
  t.eq('E3 5000 is accepted', [run('saveCutTarget', '5000', { cutTarget: 300 }).cutTarget, run('saveBagCapacity', '5000', {}).bagCapacity], [5000, 5000]);
})();

// ---- G
(function g() {
  const f = mk(['feedNoUpcomingTextNow'], {}, { feed: { events: [], gbl: [] } });
  t.ok('G1 an empty feed does not say every event ended', typeof f.feedNoUpcomingTextNow === 'function' && !/ended/.test(f.feedNoUpcomingTextNow()) && /no events/.test(f.feedNoUpcomingTextNow()));
  const g2 = mk(['feedNoUpcomingTextNow'], {}, { feed: { events: [{ id: 'a' }], gbl: [] } });
  t.ok('G1b a feed whose events are over keeps the old wording', typeof g2.feedNoUpcomingTextNow === 'function' && /every event in the feed has ended/.test(g2.feedNoUpcomingTextNow()));

  // 24-hour event: the end day shows
  const NOW = new Date(2026, 11, 20, 12).getTime();
  const iso = (d, h) => new Date(2026, 11, d, h).toISOString();
  const fe = mk(['feedEvents', 'validFeed'], { eventSpeciesVerdict: () => ({}), raidBossTarget: () => null, maxBossNames: () => [], openRaidVs() {}, downloadIcs() {} }, {
    feed: { fetchedAt: NOW, gbl: [], events: [{ id: 'cd', name: 'Day', type: 'community-day', start: iso(21, 10), end: iso(22, 10), spawns: [] }, { id: 'live', name: 'Live', type: 'community-day', start: iso(20, 8), end: iso(21, 8), spawns: [] }] }
  });
  const day = d => new Date(2026, 11, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const rows = fe.feedEvents(NOW);
  t.ok('G2 a timed event ending the next day shows the end day', rows.length === 2 && rows[1] && rows[1].when.indexOf(day(22)) >= 0, rows.map(r => r.when));
  t.ok('G2b a live one ending tomorrow shows the end day', rows[0] && rows[0].when.indexOf(day(21)) >= 0, rows.map(r => r.when));

  // Master-only power-up wording
  const wl = mk(['whyLine'], { bestRank: () => 0, keepRules: () => ({ powerUpRank: 90, secondMoveRank: 80, transfer: {}, borderline: {} }), masterBestFor: () => ({ tier: 'S', name: 'Metagross' }) });
  const line = wl.whyLine({ idx: 1, name: 'Metagross', ivAvg: 90 }, 'powerUp');
  t.ok('G3 a Master-only copy is not described as "rank 0%"', !/0%/.test(line) && /Master League/.test(line), line);

  // ICS
  // member() cannot walk icsLines (a quote inside a regex literal), so the method is cut out between its neighbours
  const i0 = SRC.indexOf('\n  icsLines(e) {') + 1, i1 = SRC.indexOf('\n  // A calendar line longer than 75 octets');
  const ics = new (new Function('return class X {\n' + SRC.slice(i0, i1) + '\n}')())();
  const lines = ics.icsLines({ id: '', name: '', start: '2026-12-20T10:00:00', end: '2026-12-20T12:00:00' });
  t.ok('G4 an empty id still gets a UID that is more than "@professor"', lines.some(l => /^UID:.+@professor$/.test(l)), lines);
  t.ok('G5 an empty name gets a SUMMARY', lines.some(l => /^SUMMARY:.+/.test(l)), lines);

  // CSV guard: a leading tab or CR is marked like = + - @, and the import takes the mark off (member extraction cannot run exportCsv, so the two guard lines are read)
  const guard = /typeof v === 'string' && \/\^\[([^\]]*)\]\/\.test\(s\)\) s = "'" \+ s/.exec(SRC), strip = /replace\(\/\^'\(\?=\[([^\]]*)\]\)\/, ''\)/.exec(SRC);
  t.ok('G6 the export guard covers a leading tab and CR', !!guard && /\\t/.test(guard[1]) && /\\r/.test(guard[1]), guard && guard[1]);
  t.ok('G6b the import strips the mark for them too', !!strip && /\\t/.test(strip[1]) && /\\r/.test(strip[1]), strip && strip[1]);
})();

// ---- H, I
(function hi() {
  const near = (a, b) => Math.abs(a - b) < 2e-8;
  t.ok('H1 half levels from 40.5 up are the RMS of the whole levels', [40.5, 42.5, 45.5, 50.5].every(L => near(m.CPM[L], Math.sqrt((m.CPM[L - 0.5] ** 2 + m.CPM[L + 0.5] ** 2) / 2))), [40.5, 42.5, 45.5, 50.5].map(L => m.CPM[L]));
  t.eq('H2 40.5 is the game value', Math.round(m.CPM[40.5] * 1e8) / 1e8, 0.79280395);
  const c = m.solveIVs(m.BASE_STATS[3], 2377, 151);
  t.ok('H3 Venusaur L40.5 IV 0/2/1 (CP 2377, HP 151 in game) solves', c.some(x => x.level === 40.5 && x.atkIV === 0 && x.defIV === 2 && x.staIV === 1), c.length);
  t.eq('H4 levels below 40.5 are untouched', [m.CPM[39.5], m.CPM[30.5]], [0.78747358, 0.73474102]);
  t.eq('I1 Basculegion (902) base stats', m.BASE_STATS[902], [217, 144, 260]);
})();

// ---- J
(function j() {
  const rec = n => { const r = m.evolutionInfoFor(n, ''); return { to: r ? r.to : null }; };
  const c = mk(['littleCupEligible'], { evoRecordFor: p => rec(p.name) });
  const ok = n => c.littleCupEligible({ name: n });
  t.eq('J1 basic species that evolve are eligible', [ok('Bulbasaur'), ok('Pichu'), ok('Abra')], [true, true, true]);
  t.eq('J2 a middle stage is not (Ivysaur, Pikachu, Kadabra)', [ok('Ivysaur'), ok('Pikachu'), ok('Kadabra')], [false, false, false]);
  t.eq('J3 a final form is not', [ok('Venusaur'), ok('Raichu')], [false, false]);
})();
t.exit();
