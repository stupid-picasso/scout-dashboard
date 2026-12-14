#!/usr/bin/env node
/**
 * test_loop_report.js - a render loop that froze the page must leave a trace that survives the reload.
 * The console warning (test_render_loop_guard.js) is gone when the tab is closed or force-quit, and the owner's page froze on exactly such a
 * loop without anyone able to read it. The loop diagnostic now also keeps its last report on the device (localStorage 'scout.loopReport.v1':
 * how long, how many renders, which state keys were being set, which functions set them) and Settings shows it as one quiet line.
 * 1. A self-feeding state change (as in the guard test) writes the report, naming the key and the function setting it.
 * 2. After a reload the report is on the Settings screen; with no report there is no such line.
 * 3. Nothing about it holds state back or renders by itself.
 * USAGE: node scripts/test_loop_report.js
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

(async () => {
  const s = await session({ feed: false });
  await s.load(CSV); await s.page.waitForTimeout(1500);
  const none = await s.page.evaluate(() => localStorage.getItem('scout.loopReport.v1'));
  t.ok('no report is stored before any loop', none === null, none);
  await s.go('HOME');
  t.ok('and Settings shows no diagnostics line', (await s.page.locator('[data-loop-report]').count()) === 0);
  await s.go('ROSTER');
  // A state change that makes the next state change, from componentDidUpdate, for a few seconds.
  await s.logic(l => { window.__stop = false; window.__ticks = 0; const o = l.componentDidUpdate; l.componentDidUpdate = function (...x) { const r = o.apply(this, x); if (!window.__stop && window.__ticks < 2500) setTimeout(() => { if (!window.__stop) { window.__ticks++; l.setState({ loopProbe: window.__ticks }); } }, 0); return r; }; l.setState({ loopProbe: 0 }); });
  await s.page.waitForFunction(() => localStorage.getItem('scout.loopReport.v1'), null, { timeout: 15000 }).catch(() => {});
  await s.logic(() => { window.__stop = true; });
  const raw = await s.page.evaluate(() => localStorage.getItem('scout.loopReport.v1'));
  let r = null; try { r = JSON.parse(raw); } catch (e) {}
  t.ok('a loop writes a report', !!r, raw);
  t.ok('it counts the renders and the time', r && r.renders >= 100 && r.ms >= 2000, r && [r.renders, r.ms]);
  t.ok('it names the state key that kept being set', r && r.keys.some(k => /^loopProbe x\d+/.test(k)), r && r.keys);
  t.ok('it says where the roster, sign-in and width stood', r && r.roster > 10 && r.signedIn === false && r.width > 0, r);
  t.ok('it names the function that set it', r && Array.isArray(r.setBy) && r.setBy.length > 0, r && r.setBy);
  // After a reload (the page was frozen and closed) the line is on Settings.
  await s.page.waitForTimeout(500);
  await s.page.reload({ waitUntil: 'load' });
  await s.page.waitForFunction(() => document.body.innerText.length > 100);
  await s.go('HOME');
  const line = await s.page.locator('[data-loop-report]').first().innerText().catch(() => '');
  t.ok('Settings shows the diagnostics line after a reload', /render loop was seen/.test(line) && /loopProbe/.test(line), line);
  t.ok('no uncaught page errors', s.errors.length === 0, s.errors.slice(0, 2));
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
