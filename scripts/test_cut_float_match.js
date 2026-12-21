#!/usr/bin/env node
/**
 * test_cut_float_match.js - the Keep best cut list (cutSafeSummary.show) is the same set the floating keep line and the Transfer list use, in
 * headless Chromium on the real index.html with the QA roster fixture and a low keep target.
 *   L1 the cut list holds exactly the Pokemon floatCut lets go   L2 every Transfer "released only because over target" row is on the cut list
 *   L3 no cut-list row has a hard keep reason   L4 the list is never longer than the number over target
 * USAGE: node scripts/test_cut_float_match.js     SCOUT_INDEX=<file> runs it on another build (old-code proof)
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();
(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: false, feed: false });
  try {
    await s.load(path.join(__dirname, 'fixtures', 'qa_roster.csv'));
    for (const target of [50, 40, 30, 20]) {
      await s.set({ cutTarget: target });
      const d = await s.logic(l => {
        const ro = l.effectiveRosterForMatch(), c = l.keepContext(ro), overBy = Math.max(0, ro.length - l.state.cutTarget);
        const fl = l.floatCut(c), sum = l.cutSafeSummary(ro, overBy);
        const show = sum.show.map(r => r.p.idx), tr = l.transferCandidates().filter(x => /released only because|Bottom of your Keep/.test(x.why)).map(x => x.p.idx);
        return { n: ro.length, overBy, show, float: [...fl.set], tr, hard: sum.show.filter(r => l.keepFull(r.p, c).hard.length).length };
      });
      const L = 'target ' + target + ' (' + d.n + ' Pokemon, ' + d.overBy + ' over)';
      t.ok(L + ': there is something to cut', d.overBy > 0 && d.show.length > 0, d);
      t.eq(L + ': L1 the cut list is the floating line\'s set', [...d.show].sort(), [...d.float].sort());
      t.eq(L + ': L2 Transfer offers none that the cut list lacks', d.tr.filter(i => !d.show.includes(i)), []);
      t.eq(L + ': L3 no row has a hard keep reason', d.hard, 0);
      t.ok(L + ': L4 not longer than the number over target', d.show.length <= d.overBy, d);
    }
  } catch (e) { t.ok('no crash', false, String(e && e.stack || e)); }
  await s.close().catch(() => {});
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
