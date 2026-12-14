#!/usr/bin/env node
/**
 * test_render_loop_guard.js - a re-render loop must not be able to freeze the page ("Page Unresponsive" on a 1,500-Pokemon roster).
 * 1. The root cause found by reproduction: the root element's width was read from its CONTENT box, but its padding depends on the width it
 *    reports (14px under 640, 40px above). In a window 668-719px wide the answer flipped between 672 and 620 on every render, for ever.
 *    The real page, a desktop-width window with no input: renders per second must be ~0.
 * 2. The guard for any other loop: a state change that causes the next state change. After a few seconds of renders with no tap or key the
 *    updates are held back (state still changes at once, one render shows them), a console warning names the keys, and a tap lifts the hold.
 * USAGE: node scripts/test_render_loop_guard.js
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const count = s => s.logic(l => { window.__rn = 0; const P = Object.getPrototypeOf(l), o = P.renderVals; if (!P.__counted) { P.__counted = true; P.renderVals = function (...a) { window.__rn++; return o.apply(this, a); }; } return true; });
const renders = s => s.page.evaluate(() => window.__rn);

(async () => {
  // ---- 1. the measured-width loop
  const a = await session({ feed: false, width: 700, height: 800, touch: false });
  await a.load(CSV); await a.page.waitForTimeout(1500);
  await count(a); await a.page.waitForTimeout(3000);
  const per = (await renders(a)) / 3;
  t.ok('a 700px-wide window with a roster and no input does not re-render in a loop (' + per.toFixed(1) + '/s)', per < 2, per);
  const w = (await a.state()).viewportWidth;
  t.ok('and the width it reports is the window\'s (' + w + ')', w >= 640, w);
  await a.close();

  // ---- 2. the general guard
  const s = await session({ feed: false });
  await s.load(CSV); await s.page.waitForTimeout(1500);
  const warns = []; s.page.on('console', m => { if (m.type() === 'warning') warns.push(m.text()); });
  await count(s);
  await s.logic(l => { window.__stop = false; window.__ticks = 0; const o = l.componentDidUpdate; l.componentDidUpdate = function (...x) { const r = o.apply(this, x); if (!window.__stop && window.__ticks < 2500) setTimeout(() => { window.__ticks++; l.setState({ loopProbe: window.__ticks }); }, 0); return r; }; l.setState({ loopProbe: 0 }); });
  await s.page.waitForTimeout(7000);
  const n = await renders(s), ticks = await s.page.evaluate(() => window.__ticks);
  t.ok('a self-feeding state change is held back: ' + n + ' renders in 7 s (unguarded it runs to its 2,500 cap)', n < 400, n);
  t.ok('a console warning says a loop was held back', warns.some(x => /re-render loop held back/.test(x)), warns.slice(0, 2));
  t.ok('the warning names what was changing', warns.some(x => /loopProbe/.test(x)), warns.slice(0, 2));
  t.ok('the state itself kept up (code reading it sees the newest value)', (await s.logic(l => l.state.loopProbe)) >= ticks - 1, ticks);
  await s.logic(() => { window.__stop = true; });
  await s.page.waitForTimeout(1500);
  // a tap lifts the hold: the change shows at once
  await s.page.keyboard.press('Shift');
  await s.logic(l => l.setState({ search: 'zz-loop' }));
  const shown = await s.page.waitForFunction(() => { const l = window.__qaFindLogic(); return !!document.body.innerText && l.state.search === 'zz-loop'; }, null, { timeout: 2000 }).then(() => true, () => false);
  const before = await renders(s);
  await s.logic(l => l.setState({ search: 'zz-loop2' })); await s.page.waitForTimeout(120);
  t.ok('after a key press a real change renders at once', shown && (await renders(s)) > before, (await renders(s)) - before);
  t.ok('no uncaught page errors', s.errors.length === 0, s.errors.slice(0, 2));
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
