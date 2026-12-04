#!/usr/bin/env node
/**
 * test_bulk_animate_out.js - Bulk tab: tapping an option collapses the card with inline styles, then the list re-renders and reuses
 * that same element for the NEXT card. The collapse styles must be cleared after the commit, or the next card stays invisible
 * (owner report: "one tap removes two cards, the other comes back after refresh").
 *   T1 after commit and two frames every style the animation set is back to ''
 *   T2 commit runs exactly once, after the 340 ms delay
 *   T3 reduced motion / no element: commit runs at once, nothing to reset
 * USAGE: node scripts/test_bulk_animate_out.js
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
const at = SRC.indexOf('\n  bulkAnimateOut(');
if (at < 0) throw new Error('no bulkAnimateOut');
const open = SRC.indexOf('{', at); let d = 0, j = open;
for (; j < SRC.length; j++) { if (SRC[j] === '{') d++; else if (SRC[j] === '}' && --d === 0) break; }
const BODY = SRC.slice(open + 1, j);

function run(reduced, hasEl) {
  const el = { offsetHeight: 80, style: {} }, timers = [], frames = []; let commits = 0;
  const g = {
    document: { querySelector: () => (hasEl ? el : null) },
    requestAnimationFrame: f => frames.push(f),
    setTimeout: (f, ms) => timers.push([f, ms]),
  };
  const ctx = { reducedMotion: () => reduced };
  const fn = new Function('document', 'requestAnimationFrame', 'setTimeout', 'rowKey', 'commit', BODY);
  fn.call(ctx, g.document, g.requestAnimationFrame, g.setTimeout, 7, () => { commits++; });
  const flush = () => { const f = frames.splice(0); f.forEach(x => x()); };
  return { el, timers, flush, frames, commits: () => commits };
}

{
  const r = run(false, true);
  r.flush(); r.flush();   // the collapse frames
  t.ok('T1 the card is collapsed during the animation', r.el.style.height === '0px' && r.el.style.opacity === '0');
  t.eq('T2 one timer, 340 ms', r.timers.map(x => x[1]), [340]);
  t.eq('T2 commit not yet run', r.commits(), 0);
  r.timers[0][0]();   // the 340 ms timer: commit, then the reset frames
  t.eq('T2 commit ran once', r.commits(), 1);
  r.flush(); r.flush();
  const left = Object.entries(r.el.style).filter(([, v]) => v !== '');
  t.eq('T1 no inline style left on the reused element', left, []);
}
{
  const a = run(true, true); t.eq('T3 reduced motion: commit at once', a.commits(), 1);
  const b = run(false, false); t.eq('T3 no element: commit at once', b.commits(), 1);
}
t.exit();
