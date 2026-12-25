#!/usr/bin/env node
/**
 * test_r12_safety.js - r12 package 2, on the real page (Chromium).
 *   1. A lucky-trade pick is listed "trade first": no transfer string selects it, and it does not read "Transfer".
 *   2. A cup's ban list applies to its PvPoke table too: Meta rows, Ideal 3, meta picks, matchup lists, Today.
 * USAGE: node scripts/test_r12_safety.js     SCOUT_INDEX=<abs path> runs it on another page (each check must fail on the old one)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false, sentenceCase: true });
  // The fixture queues nothing, so add weak spare copies for the queue to hold.
  const csv = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r12-')), 'r.csv');
  const base = fs.readFileSync(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv'), 'utf8').trimEnd().split('\n'), cols = base[0].split(',').length;
  const row = x => { const a = x.split(','); while (a.length < cols) a.push(''); return a.join(','); };
  fs.writeFileSync(csv, base.concat([1, 2, 3, 4, 5, 6].map(i => row(`${9000 + i},Rattata,,19,M,${100 + i},30,${i},2,3,${((i + 5) / 0.45).toFixed(1)},10,10,Tackle,Hyper Fang,`))).join('\n') + '\n');
  await s.load(csv); await s.recalc();
  await s.page.waitForFunction(() => Object.keys(window.PokemonMechanics.PVP_CUP_TABLES).length > 0);
  const wait = (ms = 800) => s.page.waitForTimeout(ms);

  // 1. Lucky-trade picks. The advice is stubbed to name one queued copy, so the check does not depend on the fixture's spreads.
  await s.set({ cutTarget: 1 }); await wait();
  await s.logic(l => {
    const real = l.tradeAdvice; l.tradeAdvice = () => ({ lucky: [], dupes: [] }); l._sqc = null; l._memoStore = {};
    const pick = l.transferCandidates().find(c => !c.tradeFirst && !c.chosen);
    window.__pick = pick.p;
    l.__advice = real;
    l.tradeAdvice = () => ({ lucky: [{ p: window.__pick, floor: 0, gain: 9 }], dupes: [] });
  });
  await s.set({ cutTarget: 2 }); await wait();   // a new list, so nothing worked out before the stub is reused
  const lucky = await s.logic(l => {
    const pick = window.__pick, row = l.transferCandidates().find(c => c.p.idx === pick.idx), b = l.buildTransferBatches();
    const out = { listed: (b.tradeFirst || []).some(r => r.p.idx === pick.idx && /^Lucky trade pick/.test(r.why)), tradeFirst: !!(row && row.tradeFirst),
      total: b.total, unmarked: l.transferCandidates().filter(c => !c.tradeFirst).length,
      verdict: l.verdictFor(pick).verdict, safe: l.transferSafePool([pick], l.keepContext(l.effectiveRosterForMatch()), {}, () => true).length };
    l.tradeAdvice = l.__advice;
    return out;
  });
  t.ok('a lucky pick is listed under Trade first', lucky.listed && lucky.tradeFirst, lucky);
  t.eq('no string selects it', lucky.total, lucky.unmarked);
  t.ok('it does not read Transfer', lucky.verdict !== 'TRANSFER' && lucky.safe === 0, lucky);

  // 2. Cup ban lists on the cup's own PvPoke table. The species banned here is whichever tops the shipped Holiday table.
  const feed = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'feed.json')));
  const cupFeed = ban => ({ ...feed, gbl: [{ start: '2020-01-01T00:00:00Z', end: '2099-01-01T00:00:00Z', season: 'Test', leagues: [{ name: 'Test Holiday', cp: 1500, pvpoke: 'holiday@1500', rules: [], cup: { ban } }] }] });
  let top1 = '';
  const read = async ban => {
    await s.set({ feed: cupFeed(ban), tab: 'pvp', league: 'season', seasonSel: 'Test Holiday', pvpView: 'meta', metaShow: 500, metaFilter: 'all' }); await wait();
    return s.logic((l, id) => {
      const o = l.seasonLeague(), M = l.mechanics, sp = id || Object.keys(M.pvpTableFor(o.tableKey))[0], has = x => JSON.stringify(x).toLowerCase().includes(sp.split('_')[0]);
      const rows = Object.keys(M.pvpTableFor(o.tableKey));
      return { sp, rows: l.pvpMetaRows(o.league, o.cup, o.tableKey, o.cp).some(r => has(r.name)), top: has(l.leagueTopSpecies(o.cp, 500, o.cup, false, o.tableKey).map(x => x.name)),
        ideal: has((l.pvpIdealSquad(o.league, o.cup, o.tableKey, o.cp) || { members: [] }).members.map(c => c.name)), picks: has(l.metaPicksFor(o.tableKey)),
        matchups: has(rows.map(id => M.pvpMatchupsFor(id, false, o.tableKey))), today: has(l.gblWeeks()), n: rows.length };
    }, top1);
  };
  const open = await read([]);
  top1 = open.sp;
  t.ok('unbanned, the Holiday table has its top species', open.top && open.rows && open.matchups, open);
  const banned = await read([top1]);
  ['rows', 'top', 'ideal', 'picks', 'matchups', 'today'].forEach(k => t.eq('the banned species is out of ' + k, banned[k], false));
  t.eq('only that species left the table', banned.n, open.n - 1);
  await s.set({ tab: 'today' }); await wait();
  const txt = [await s.page.evaluate(() => document.querySelector('.app-root').innerText)];
  await s.set({ tab: 'pvp', pvpView: 'meta' }); await wait();
  txt.push(await s.page.evaluate(() => document.querySelector('.app-root').innerText));
  t.ok('Today and Meta screens do not name it', txt.every(x => !x.toLowerCase().includes(top1.split('_')[0])), top1);
  const back = await read([]);
  t.eq('lifting the ban restores the table', back.n, open.n);

  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
