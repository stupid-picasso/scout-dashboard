#!/usr/bin/env node
/**
 * test_render_speed.js - work that does not depend on what changed is not redone: per-Pokemon assessments are kept from one render to the next
 * while the data is unchanged, the league switch on Battle does not throw the roster caches away, and the Today / Box cup, event, evolve and
 * Max sections are built once per data state. Before this every render cost about 0.6 s on a phone with 1,500 Pokemon.
 * Counts calls (no timings) in the real index.html.
 * USAGE: node scripts/test_render_speed.js
 */
const fs = require('fs');
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const feed = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ui_feed.json')));
const t = checker();

(async () => {
  const s = await session({ feed, pinTiers: false });
  await s.load(CSV);
  await s.go('ROSTER');
  // The cache also keys on the minute; do not straddle a minute change.
  const calm = async () => { const ms = await s.page.evaluate(() => Date.now() % 60000); if (ms > 50000) await s.page.waitForTimeout(61000 - ms); await s.logic(l => l.renderVals()); };
  await calm();
  // The raw methods are reached through the prototype; the app's own wrappers stay on the instance.
  await s.logic(l => {
    window.__n = {}; const P = Object.getPrototypeOf(l);
    ['_pvpAssessRaw', '_freshRankRaw', 'buildEffectiveRoster', 'cupBuildRows'].forEach(k => { const o = P[k]; window.__n[k] = 0; P[k] = function (...a) { window.__n[k]++; return o.apply(this, a); }; });
    return 1;
  });
  const counts = () => s.page.evaluate(() => ({ ...window.__n }));
  const during = async fn => { const a = await counts(); await fn(); await s.page.waitForTimeout(300); const b = await counts(); Object.keys(b).forEach(k => { b[k] -= a[k]; }); return b; };

  let d = await during(() => s.logic(l => l.setState({ themeToast: 'x' })));
  t.eq('a render with unchanged data assesses no Pokemon again and rebuilds no cup list', [d._pvpAssessRaw, d._freshRankRaw, d.cupBuildRows], [0, 0, 0]);

  await calm();
  d = await during(() => s.logic(l => l.setState({ league: 'ultra' })));
  t.eq('switching league keeps the roster caches', d.buildEffectiveRoster, 0);

  await calm();
  d = await during(() => s.logic(l => l.setState({ roster: l.state.roster.slice(0, 5) })));
  t.ok('a changed roster is assessed again', d.buildEffectiveRoster >= 1 && d._freshRankRaw > 0, d);
  t.ok('no uncaught page errors', s.errors.length === 0, s.errors.slice(0, 2));
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
