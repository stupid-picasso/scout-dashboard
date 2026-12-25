#!/usr/bin/env node
/**
 * test_speed_rebuild.js - only what changed is rebuilt. A status message, a new minute or a recalculation that changes nothing redoes no roster
 * analysis; an edit reassesses only the edited Pokemon; and nothing on screen is stale afterwards (every tab equals a rebuild from scratch).
 * A new hour and an event starting are still picked up. Counts calls (no timings) in the real index.html.
 * USAGE: node scripts/test_speed_rebuild.js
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
  await s.page.waitForFunction(() => !!window.PokemonLazy, null, { timeout: 30000 });
  await s.page.waitForTimeout(1500);
  // The page clock can be moved forward; it starts 1 minute into an hour so that a later "new minute" stays inside it.
  await s.page.evaluate(() => { const D = Date.now; window.__off = 3600000 - (D() % 3600000) + 60000; Date.now = () => D() + window.__off; });
  const later = ms => s.page.evaluate(n => { window.__off += n; }, ms);
  await s.logic(l => {
    window.__n = {}; const P = Object.getPrototypeOf(l);
    ['buildEffectiveRoster', '_pvpAssessRaw'].forEach(k => { const o = P[k]; window.__n[k] = 0; P[k] = function (...a) { window.__n[k]++; return o.apply(this, a); }; });
    l.setState({ themeToast: 'warm' });
    return 1;
  });
  await s.page.waitForTimeout(500);
  const during = async fn => { const a = await s.page.evaluate(() => ({ ...window.__n })); await fn(); await s.page.waitForTimeout(600); const b = await s.page.evaluate(() => ({ ...window.__n })); Object.keys(b).forEach(k => { b[k] -= a[k]; }); return b; };
  const set = o => s.logic((l, v) => l.setState(v), o);

  let d;
  for (const o of [{ recalcSummary: 'x' }, { recalcBusy: true }, { recalcBusy: false }, { serverImportBusy: true }, { serverImportBusy: false, serverImportSummary: 'x', serverImportError: 'x' }, { ivServerBusy: false, ivServerSummary: 'x', ivServerError: 'x' }, { copiedKey: 'x' }]) {
    d = await during(() => set(o));
    t.eq('setting ' + Object.keys(o).join(' + ') + ' rebuilds nothing', [d.buildEffectiveRoster, d._pvpAssessRaw], [0, 0]);
  }

  d = await during(async () => { await later(61000); await set({ themeToast: 'minute' }); });
  t.eq('a new minute rebuilds nothing', [d.buildEffectiveRoster, d._pvpAssessRaw], [0, 0]);
  d = await during(async () => { await later(3600000); await set({ themeToast: 'hour' }); });
  t.ok('a new hour is picked up', d.buildEffectiveRoster >= 1, d);

  // An event that starts 5 minutes from now, inside the hour: it must read LIVE once that time has passed.
  await s.page.evaluate(() => { window.__off += 3600000 - (Date.now() % 3600000) + 60000; });
  await s.logic(l => { const iso = m => new Date(Date.now() + m * 60000).toISOString(); l.setState({ feed: { ...l.state.feed, events: [{ id: 'soon', name: 'Soon event', type: 'event', start: iso(5), end: iso(600) }, ...l.state.feed.events] } }); });
  await s.page.waitForTimeout(500);
  const live = () => s.logic(l => /^LIVE/.test((l.feedEvents().find(e => e.title === 'Soon event') || {}).when || ''));
  t.eq('the event is not live before it starts', await live(), false);
  await later(6 * 60000); await set({ themeToast: 'started' }); await s.page.waitForTimeout(500);
  t.eq('the event is live right after it starts', await live(), true);

  // An edit: only the edited Pokemon is assessed again, and every tab equals a rebuild with all caches dropped.
  const whole = await during(() => set({ pvpMaxLevel: 40 }));
  const idx = await s.logic(l => l.effectiveRosterForMatch().find(p => p.ivMeasured && p.great && Number.isFinite(p.great.rankPct)).idx);
  d = await during(() => s.logic((l, i) => l.patchMon(i, { lucky: true }), idx));
  t.ok('an edit rebuilds the roster list', d.buildEffectiveRoster >= 1, d);
  t.ok('and assesses only the edited Pokemon again', d._pvpAssessRaw <= 12 && whole._pvpAssessRaw > 40, [d._pvpAssessRaw, whole._pvpAssessRaw]);
  t.eq('the edited Pokemon shows the edit', await s.logic((l, i) => l.effectiveRosterForMatch().find(p => p.idx === i).lucky, idx), true);
  const stale = async label => {
    const bad = [];
    for (const tab of ['today', 'home', 'roster', 'pvp', 'recommend', 'raid', 'more', 'transfer', 'tags']) {
      await s.logic((l, v) => l.goToTab(v), tab); await s.page.waitForTimeout(250);
      const same = await s.logic(l => {
        const shot = () => JSON.stringify(l.renderVals()).replace(/\d\d:\d\d:\d\d( [AP]M)?/g, 'T');
        const kept = shot();
        ['_memoStore'].forEach(k => { l[k] = {}; });
        ['_memoDepsFor', '_per', '_rmKept', '_effRoster', '_keepCtx', '_cutSum', '_sqc', '_tagCache', '_tsCache', '_tsStrCache', '_slotCache', '_metaRowsCache', '_idealCache', '_evtMemo', '_staleRk', '_gradeFx'].forEach(k => { l[k] = null; });
        return shot() === kept;
      });
      if (!same) bad.push(tab);
    }
    t.eq('no stale screen ' + label, bad, []);
  };
  await stale('after an edit');
  await s.logic((l, i) => l.patchMon(i, { atkIV: 0, defIV: 15, staIV: 15 }, { recalc: true }), idx);
  await s.page.waitForTimeout(2500);
  await stale('after an IV change and recalculation');

  // A recalculation that changes nothing keeps the stored values and rebuilds nothing.
  await s.logic(l => l.recalculateAllRanks()); await s.page.waitForTimeout(2500);
  await s.logic(l => { window.__ov = l.state.ivOverrides; });
  d = await during(async () => { await s.logic(l => l.recalculateAllRanks()); await s.page.waitForTimeout(2000); });
  t.eq('recalculating twice rebuilds nothing the second time', [d.buildEffectiveRoster, d._pvpAssessRaw], [0, 0]);
  t.ok('and keeps the same overrides', await s.logic(l => l.state.ivOverrides === window.__ov));

  t.ok('no uncaught page errors', s.errors.length === 0, s.errors.slice(0, 2));
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
