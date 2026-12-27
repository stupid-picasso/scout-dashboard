#!/usr/bin/env node
/**
 * test_tags_bar.js - BUILD / DONE tags lock a copy (DONE also leaves the power-up and evolve advice), and a nearly full bag offers
 * a higher PvP bar that changes nothing until it is tapped. Needs playwright. Run: node scripts/test_tags_bar.js [index.html]
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();
const mk = (idx, name, dex, iv, cp, extra) => ({ idx, name, dex, cp, hp: 60, atkIV: iv[0], defIV: iv[1], staIV: iv[2], ivAvg: (iv[0] + iv[1] + iv[2]) / 45 * 100,
  lvlMin: 20, lvlMax: 20, ivMeasured: true, great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, scanDate: new Date().toISOString().slice(0, 10), ...extra });

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false, width: 390, height: 844 });
  const page = s.page, wait = () => page.waitForTimeout(600);
  const logic = fn => page.evaluate('(' + fn + ')(window.__qaFindLogic())');
  const button = name => page.getByRole('button', { name, exact: true });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  await s.set({ roster: [], cutTarget: 100000, bagCapacity: 3, transferFreshAck: new Date().toISOString().slice(0, 10), addedPokemon: [
    mk('a', 'Fearow', 22, [1, 2, 1], 900), mk('b', 'Raticate', 20, [2, 2, 2], 800), mk('c', 'Golbat', 42, [1, 1, 3], 700)] });
  await s.recalc();
  const listed = () => logic('l => l.transferCandidates().map(c => String(c.p.idx)).sort()');
  const why = id => logic("l => l.keepReasons(l.effectiveRosterForMatch().find(p => p.idx === '" + id + "'))");
  const tag = async (id, value) => { await logic("l => l.setBuildTag(l.effectiveRosterForMatch().find(p => p.idx === '" + id + "'), '" + value + "')"); await wait(); };

  await tag('a', 'build:great'); await tag('b', 'done:ultra');
  t.ok('BUILD and DONE are keep reasons', (await why('a')).includes('Build for Great League') && (await why('b')).includes('Done for Ultra League'), [await why('a'), await why('b')]);
  t.ok('neither is offered for transfer', !(await listed()).some(i => i === 'a' || i === 'b'), await listed());
  t.eq('only DONE counts as done', await logic('l => l.effectiveRosterForMatch().map(p => [p.idx, l.isDone(p)]).filter(x => x[1]).map(x => x[0])'), ['b']);
  await tag('a', 'build:great');
  t.eq('tapping the lit tag clears it', (await why('a')).filter(x => /^Build/.test(x)), []);

  await s.set({ tab: 'recommend' }); await wait();
  t.eq('a full bag asks for 98', await logic('l => l.barFor()'), 98);
  t.eq('below 95% it asks nothing', await logic('l => { const bag = l.state.bagCapacity; l.state.bagCapacity = 1000; const n = l.barFor(); l.state.bagCapacity = bag; return n; }'), 0);
  // A league-only keep, rank 96.5 and IV 30/45, is dropped by a bar of 98 and nothing else is.
  const drop = (all, iv, rank) => logic("l => l.barDrops({ atkIV: " + iv[0] + ", defIV: " + iv[1] + ", staIV: " + iv[2] + ", great: { rankPct: " + rank + " }, ivMeasured: true, name: 'x' }, { all: " + JSON.stringify(all) + " }, 98)");
  await logic("l => { l._bestRank = l.bestRank; l.bestRank = p => p.great.rankPct; }");
  t.eq('bar: league keep under it goes', await drop(['Best Great League copy'], [0, 15, 15], 96.5), true);
  t.eq('bar: at or over it stays', await drop(['Best Great League copy'], [0, 15, 15], 98.5), false);
  t.eq('bar: IV 42 stays', await drop(['Best Great League copy'], [12, 15, 15], 96.5), false);
  t.eq('bar: any other reason stays', await drop(['Best Great League copy', 'Lucky'], [0, 15, 15], 96.5), false);
  t.eq('bar: a BUILD tag stays', await drop(['Build for Great League'], [0, 15, 15], 96.5), false);
  t.eq('nothing changes before the tap', await logic('l => l.state.barRaise || 0'), 0);
  await logic("l => { l.bestRank = l._bestRank; }");
  await s.set({ tab: 'roster' }); await wait();
  await page.locator('[data-swipe-row="c"]').click(); await wait();
  await button('G-DONE').first().click(); await wait();
  t.ok('detail sheet: G-DONE tags the copy', (await why('c')).includes('Done for Great League'), await why('c'));
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
