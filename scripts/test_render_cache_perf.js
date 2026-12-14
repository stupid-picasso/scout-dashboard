#!/usr/bin/env node
/**
 * test_render_cache_perf.js - the roster-wide analyses (data quality, keep rules, PvP, evolve queue ...) are cached against the app state, so a
 * state change that does not touch the roster must not redo them. A 1,500-Pokemon roster takes about half a second to analyse on a desktop,
 * several seconds on a phone, and three things used to throw the cache away every time: the animated header counters (a state change on every
 * frame for 900 ms), the sync status text ("syncing..." then "saved"), and the echo of this device's own save, which came back from the cloud
 * as new arrays holding the same data. The owner's roster froze the page ("Page Unresponsive") on exactly that.
 * Runs the real index.html in headless Chromium against the QA stand-in for Firebase, counts how often the effective roster is rebuilt (once
 * per analysis pass) and checks a real change still rebuilds it.
 * USAGE: node scripts/test_render_cache_perf.js
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

(async () => {
  const K = { store: {}, writes: [] };
  const s = await session({ feed: false, cloud: K, pinTiers: false });
  await s.page.waitForTimeout(1500);
  await s.load(CSV);
  for (let i = 0; i < 30 && !/^(saved|loaded)/.test((await s.state()).syncStatus || ''); i++) await s.page.waitForTimeout(500);
  await s.page.waitForTimeout(2500);
  t.ok('setup: a roster is loaded and saved to the stand-in cloud', ((await s.state()).roster || []).length > 10 && !!K.store['scoutUsers/qa-user'], ((await s.state()).roster || []).length);

  // buildEffectiveRoster runs once per analysis pass (the derived cache wraps its caller), so its count is the number of cold passes.
  await s.logic(l => { window.__passes = 0; const P = Object.getPrototypeOf(l), o = P.buildEffectiveRoster; P.buildEffectiveRoster = function (...a) { window.__passes++; return o.apply(this, a); }; return 1; });
  const passes = () => s.page.evaluate(() => window.__passes);
  // The cache also keys on the minute; do not straddle a minute change.
  const calm = async () => { const ms = await s.page.evaluate(() => Date.now() % 60000); if (ms > 54000) await s.page.waitForTimeout(61000 - ms); };
  const settle = () => s.page.waitForTimeout(700);

  await s.logic(l => l.setState({ cutTarget: (l.state.cutTarget || 300) + 1 }));   // warm: one pass for the new state, then the save and its echo settle
  for (let i = 0; i < 20 && !/^(saved|loaded)/.test((await s.state()).syncStatus || ''); i++) await s.page.waitForTimeout(500);
  await s.page.waitForTimeout(3500);
  await calm();
  let n = await passes();
  await s.logic(l => l.renderVals()); await settle();
  t.eq('a repeat render of the same state does not redo the analyses (control)', await passes(), n);

  // 900 ms of counter frames, as syncStatCounters sets them
  await calm(); n = await passes();
  for (let i = 1; i <= 12; i++) { await s.logic((l, i2) => l.setState({ statAnim: { total: i2, avgIV: i2, lucky: i2, shadow: i2, pvpReady: i2 } }), i); await s.page.waitForTimeout(40); }
  await settle();
  t.eq('12 animated-counter frames redo no analysis pass', (await passes()) - n, 0);

  await calm(); n = await passes();
  await s.logic(l => l.setState({ syncStatus: 'syncing…' })); await settle();
  await s.logic(l => l.setState({ syncStatus: 'saved 12:00:00 · 5kB' })); await settle();
  t.eq('the sync status changing redoes no analysis pass', (await passes()) - n, 0);

  await calm(); n = await passes();
  await s.logic(l => l.setState({ cutTargetDraft: '123', history: [{ date: '2026-12-01 10:00', count: 3 }, ...(l.state.history || [])] })); await settle();
  t.eq('the cut-target text box and the progress log changing redo no analysis pass', (await passes()) - n, 0);

  // The cloud copy coming back identical to what is on screen (the echo of our own save, or a refresh that found nothing new).
  await calm(); n = await passes();
  const same = await s.logic(l => { const raw = l._lastRemoteRaw; if (!raw) return false; l.applyRemote(raw); return true; });
  await settle();
  t.ok('setup: the app holds the last cloud copy', same === true);
  t.eq('applying a cloud copy that equals the roster on screen redoes no analysis pass', (await passes()) - n, 0);
  t.ok('and the roster is still intact after it', ((await s.state()).roster || []).length > 10);

  // A real change must still be seen.
  await calm(); n = await passes();
  await s.logic(l => l.setState({ roster: l.state.roster.slice(0, -1) })); await settle();
  t.ok('a changed roster does redo the analyses (the cache is not stuck)', (await passes()) - n >= 1, (await passes()) - n);
  await calm(); n = await passes();
  await s.logic(l => l.setState({ cutTarget: (l.state.cutTarget || 300) + 1 })); await settle();
  t.ok('and so does a changed setting that the analyses read', (await passes()) - n >= 1, (await passes()) - n);

  t.ok('no uncaught page errors', s.errors.length === 0, s.errors.slice(0, 2));
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
