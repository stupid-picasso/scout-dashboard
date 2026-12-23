#!/usr/bin/env node
/**
 * test_r11_advice.js - audit r11, advice lists (lucky trade, Elite TM, power-up, events, raid, PvP and Meta), on the real page (Chromium).
 * USAGE: node scripts/test_r11_advice.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r11a-'));
  const base = fs.readFileSync(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv'), 'utf8').trimEnd().split('\n');
  const cols = base[0].split(',').length;
  const row = x => { const a = x.split(','); while (a.length < cols) a.push(''); return a.join(','); };
  const csv = path.join(dir, 'r.csv');
  fs.writeFileSync(csv, base.concat([
    row('9001,Azumarill,,184,M,1553,120,15,15,15,100,30,30,Bubble,Ice Beam,Play Rough'),
    row('9002,Goomy,,704,M,300,50,4,14,14,71.1,15,15,Tackle,Body Slam,'),
    row('9003,Giratina,Origin,487,,2000,150,15,15,15,100,20,20,Shadow Claw,Shadow Ball,'),
    row('9004,Treecko,,252,M,200,30,0,15,15,66.7,10,10,Pound,Grass Knot,'),
    row('9005,Delibird,,225,M,500,50,10,10,10,66.7,20,20,Ice Shard,Ice Punch,'),
    row('9006,Rattata,,19,M,200,20,5,6,4,33.3,15,15,Tackle,Body Slam,'),
    row('9007,Rattata,,19,M,190,20,2,1,3,13.3,15,15,Tackle,Body Slam,'),
    row('9008,Pawniard,,624,M,500,60,0,15,15,66.7,15,15,Scratch,Night Slash,')
  ]).join('\n') + '\n');
  await s.load(csv); await s.recalc();
  const wait = (ms = 700) => s.page.waitForTimeout(ms);

  // keep E: a copy held as the better PvP copy is not offered for a trade
  const trade = await s.logic(l => {
    const real = l.battleHeld, none = () => new Set();
    l._memoStore = {}; l.battleHeld = none; const a = l.tradeAdvice();
    const held = new Set([...a.lucky.map(x => String(x.p.idx)), ...a.dupes.map(x => String(x.loser.idx))]);
    l._memoStore = {}; l.battleHeld = () => held; const b = l.tradeAdvice(); l.battleHeld = real; l._memoStore = {};
    const still = [...b.lucky.map(x => x.p.idx), ...b.dupes.map(x => x.loser.idx)].filter(i => held.has(String(i)));
    return { offered: held.size, still: still.length };
  });
  t.ok('the fixture offers something to trade', trade.offered > 0, trade);
  t.eq('held PvP copies are not offered', trade.still, 0);

  // Recs-2 + keep G: power-up cards
  const pu = await s.logic(l => {
    const a = l.renderVals().powerUpList;
    const real = l.sqCandidates, first = a[0];
    const q = l.effectiveRosterForMatch().find(p => String(p.idx) === String(first.idx));
    l.sqCandidates = () => [{ p: q, why: '' }];
    const b = l.renderVals().powerUpList; l.sqCandidates = real;
    return { names: a.map(x => x.displayName), lines: a.map(x => x.statLine), stillThere: b.some(x => String(x.idx) === String(first.idx)) };
  });
  t.ok('there are power-up cards', pu.names.length > 0, pu);
  t.eq('one card per species and form', pu.names.length, new Set(pu.names).size);
  t.ok('every card names the target level and cost', pu.lines.filter(x => /^(GREAT|ULTRA|LITTLE)/.test(x)).every(x => / to L[\d.]+ \u00b7 .*(stardust|candy)/.test(x)) && pu.lines.some(x => / to L/.test(x)), pu.lines);
  t.ok('a queued copy gets no power-up card', !pu.stillThere);

  // Recs-1 + keep G: Elite TM list
  const tm = await s.logic(l => {
    const real = l.pvpBest, rank = l.bestRank, sq = l.sqCandidates, R = l.effectiveRosterForMatch();
    const [a, b, c, d] = R;
    l.bestRank = () => 99;
    l.pvpBest = p => p.idx === a.idx ? { tierRank: 0, missingElite: ['x'] } : p.idx === b.idx ? { tierRank: 0, missingElite: [] } : p.idx === c.idx ? { tierRank: 2, missingElite: ['x'] } : p.idx === d.idx ? { tierRank: 1, missingElite: ['x'] } : null;
    l.sqCandidates = () => [{ p: d, why: '' }];
    const out = (l.renderVals().eliteTmCandidates || []).map(x => String(x.idx));
    l.pvpBest = real; l.bestRank = rank; l.sqCandidates = sq;
    return { out, want: [String(a.idx)] };
  });
  t.eq('Elite TM list: only an S or A copy missing an Elite move, and not a queued one', tm.out, tm.want);
  const src = fs.readFileSync(path.resolve(REPO, process.env.SCOUT_SRC || 'Scout Dashboard.dc.html'), 'utf8');
  t.ok('Elite TM title says what is missing', src.includes('ELITE CHARGED TM CANDIDATES (an Elite TM move they are missing)'));

  // Events-1 and Events-2
  const ev = await s.logic(l => {
    const goomy = l.eventSpeciesVerdict('Goomy'), tree = l.eventSpeciesVerdict('Treecko');
    const real = l.raidProfile, gain = g => { l.raidProfile = () => ({ now: { rating: 1 }, ceil: { rating: g } }); return l.eventSpeciesVerdict('Delibird'); };
    const big = gain(1.75), small = gain(1.1); l.raidProfile = real;
    return { goomy, tree, big, small };
  });
  t.ok('an owned species is judged as its evolution', ev.goomy.lines.includes('Judged as its evolution Goodra') && ev.goomy.verdict !== 'SKIP', ev.goomy);
  t.ok('a tie between evolutions goes to the higher score', ev.tree.lines.includes('Judged as its evolution Sceptile'), ev.tree);
  t.ok('a big raid gain is not a plain SKIP', ev.big.verdict === 'RAID CHECK' && ev.big.lines.includes('PvP skip; check it for raids.'), ev.big);
  t.eq('a small raid gain stays SKIP', ev.small.verdict, 'SKIP');

  // Raid-2
  const raid = await s.logic(l => {
    const p = l.effectiveRosterForMatch()[0], real = l.raidCounters, was = l.state.raidBossTypes;
    const r = (eff, fastEff) => ({ p, mega: '', dps: 10, score: 1, charged: 'x', fast: 'y', level: 30, exact: true, incoming: 1, boosted: false, eff, fastEff });
    l.state.raidBossTypes = ['flying'];
    const one = x => { l.raidCounters = () => [x]; const v = l.renderVals(); return [v.raidRows[0].effLabel, v.raidTop[0].effLabel]; };
    const out = { fast: one(r(0.625, 1.6)), plain: one(r(0.625, 1)) };
    l.raidCounters = real; l.state.raidBossTypes = was;
    return out;
  });
  t.eq('a super-effective fast move is not shown as resisted', raid.fast, ['FAST MOVE SUPER', 'FAST MOVE SUPER']);
  t.eq('a resisted pair stays RESISTED', raid.plain, ['RESISTED', 'RESISTED']);
  const fastEff = await s.logic(l => { const was = l.state.raidBossTypes; l.state.raidBossTypes = ['water']; l._memoStore = {}; const rows = l.raidCounters(); l.state.raidBossTypes = was; return rows.length > 0 && rows.every(r => Number.isFinite(r.fastEff)); });
  t.ok('raid rows carry the fast move effect', fastEff);

  // P1: Little Cup rows show no evolution arrow
  const arrows = async league => { await s.set({ tab: 'pvp', league }); await wait(); return s.logic(l => l.renderVals().pvpList.map(r => r.evolvesTo).filter(Boolean)); };
  t.ok('Master League rows still show arrows', (await arrows('master')).length > 0);
  t.eq('Little Cup rows show none', await arrows('little'), []);

  // P2: a copy over the cap has no rank in that league
  const az = await s.logic(l => { const was = l.state.bestIvSel; l.state.bestIvSel = 184; l.state.bestIvForm = 'normal'; l.state.bestIvShadow = false; const c = l.bestIvVals().bestIvCopies.find(x => /1553 CP/.test(x.name)); l.state.bestIvSel = was; return c; });
  t.ok('1553 CP Azumarill: Great says over the cap', az && az.ranks.includes('Great: over CP cap') && !/Great \d/.test(az.ranks), az);

  // P3: forms with their own stats are offered; cosmetic ones count as the default; regional ones never do
  const forms = await s.logic(l => {
    const f = d => l.bestIvForms(d), was = { s: l.state.bestIvSel, f: l.state.bestIvForm };
    l.state.bestIvSel = 487; l.state.bestIvShadow = false;
    const copies = k => { l.state.bestIvForm = k; return l.bestIvVals().bestIvCopies.map(c => c.name); };
    const out = { gir: f(487), zac: f(888), maro: f(105), origin: copies('origin'), normal: copies('normal'), label: l.bulkFormLabel('crowned_sword'),
      of: !l.bestIvFormOf ? [] : [l.bestIvFormOf({ form: 'Red' }, ['normal']), l.bestIvFormOf({ form: 'Crowned Sword' }, f(888)), l.bestIvFormOf({ form: 'Paldea' }, f(128))] };
    l.state.bestIvSel = was.s; l.state.bestIvForm = was.f;
    return out;
  });
  t.ok('Origin, Crowned and same-stat Alolan forms are offered', forms.gir.includes('origin') && forms.zac.includes('crowned_sword') && forms.maro.includes('alola'), forms);
  t.ok('the Origin copy is listed under Origin only', forms.origin.some(n => /2000 CP/.test(n)) && !forms.normal.some(n => /2000 CP/.test(n)), forms);
  t.eq('form keys', forms.of, ['normal', 'crowned_sword', 'paldea']);
  t.eq('form label', forms.label, 'Crowned sword');

  // M2 and M3
  const meta = await s.logic(l => {
    const realBuild = l.cupBuildRows, p = l.effectiveRosterForMatch().find(x => x.name === 'Azumarill');
    l.cupBuildRows = () => [{ id: 'a', name: 'A', tier: 'S', dex: 1, p, rank: 95, status: 'WEAK' }, { id: 'b', name: 'B', tier: 'S', dex: 2, p, rank: 70, status: 'WEAK' }];
    l._metaRowsCache = null;
    const rows = l.pvpMetaRows('great', null, null, 1500); l.cupBuildRows = realBuild; l._metaRowsCache = null;
    const mr = l.pvpMetaRows, mi = l.pvpIdealSquad, ready = rows.map(r => ({ ...r, state: 'ready', rank: 95, label: 'Ready' }));
    ready[1] = { ...ready[1], state: 'weak' };
    l.pvpMetaRows = () => ready;
    l.pvpIdealSquad = () => ({ members: [{ id: 'a', name: 'A', tier: 'S' }, { id: 'b', name: 'B', tier: 'S' }], typeLine: '', moveLine: '' });
    const v = l.pvpMetaVals({ leagueKey: 'great', cupRule: null, tableKey: null, cp: 1500, megaMode: false, teamRaw: null, eligibleFn: null, cupName: '' });
    l.pvpMetaRows = mr; l.pvpIdealSquad = mi;
    return { labels: rows.map(r => [r.state, r.label]), line: v.pvpMetaMissingLine };
  });
  t.eq('a 95% weak spread reads IVs ok, a 70% one Weak spread', meta.labels, [['weak', 'IVs ok (95%)'], ['weak', 'Weak spread']]);
  t.ok('one action line per ideal member', /^A: .+\nB: .*not a top spread: look for better$/.test(meta.line) && !/all three/.test(meta.line), meta.line);

  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
