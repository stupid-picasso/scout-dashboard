#!/usr/bin/env node
/**
 * test_countup_roll.js - installCountUp (numbers that roll to a new value) on the real app, with the frames played by hand.
 * performance.now and requestAnimationFrame are replaced by a clock and a queue the test owns, so a slow runner cannot change what is seen
 * (WebKit on CI went 400 ms without a frame and made the wall-clock MOTION-01 flaky). Checks, on a [data-countup] node:
 *   - a change rolls once, one way, and ends exactly on the target; the last write does not start a second roll (it used to: 40,44,43,40,...)
 *   - a second change while rolling ends on the NEWEST number (it used to end on the old target)
 *   - the roll never passes its start value (a frame stamped before the roll began used to overshoot)
 *   - a hidden page and Reduce Motion jump straight to the target
 * USAGE: node scripts/test_countup_roll.js [path/to/index.html]   (the path is only for proving the test fails on an older build)
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const INDEX = path.resolve(process.argv[2] || path.join(REPO, 'index.html'));
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

// Runs in the page. Builds one counted node, drives `steps` by hand and returns what the screen showed.
function scenario(spec) {
  return (async () => {
    const realNow = performance.now, realRaf = window.requestAnimationFrame, realCaf = window.cancelAnimationFrame;
    let now = realNow.call(performance), id = 0; const q = new Map();
    performance.now = () => now;
    window.requestAnimationFrame = cb => { q.set(++id, cb); return id; };
    window.cancelAnimationFrame = i => { q.delete(i); };
    const host = document.createElement('div'); host.setAttribute('data-countup', '');
    const span = document.createElement('span'); span.textContent = String(spec.start); host.appendChild(span); document.body.appendChild(host);
    const node = span.firstChild, shown = [];
    const mo = new MutationObserver(() => shown.push(node.data)); mo.observe(node, { characterData: true });
    const macro = () => new Promise(r => setTimeout(r, 20));
    // the render's own write is observed too: drop it from `shown`, which holds only what the roll wrote
    const set = async v => { const n = shown.length; node.data = String(v); await macro(); shown.length = n; };
    const play = async gaps => { for (const g of gaps) { if (!q.size) break; now += g; const cbs = [...q.values()]; q.clear(); cbs.forEach(cb => cb(now)); await macro(); } };
    const hiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
    try {
      if (spec.hidden) Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      await macro();
      const log = {};
      for (const step of spec.steps) {
        if (step.set != null) await set(step.set);
        if (step.play) await play(step.play);
        if (step.mark) { log[step.mark] = { shown: shown.slice(), now: node.data, queued: q.size }; shown.length = 0; }
        if (step.backFrame) { now -= step.backFrame; }
      }
      return log;
    } finally {
      mo.disconnect(); host.remove(); performance.now = realNow; window.requestAnimationFrame = realRaf; window.cancelAnimationFrame = realCaf;
      if (spec.hidden) { if (hiddenDesc) Object.defineProperty(document, 'hidden', hiddenDesc); else delete document.hidden; }
    }
  })();
}

const even = n => new Array(n).fill(16);
const uneven = [250, 15, 300, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20];
const nums = a => a.map(Number);
const oneWay = (a, dir) => a.every((v, i) => i === 0 || (dir < 0 ? v <= a[i - 1] : v >= a[i - 1]));

(async () => {
  const s = await session({ url: 'file://' + INDEX, pinTiers: false, width: 390, height: 844, feed: false });
  const run = spec => s.page.evaluate(scenario, spec);
  await s.load(CSV);
  await s.page.waitForTimeout(300);

  // 1. one roll, one way, exact end, no restart (even 60 fps frames and the uneven gaps that exposed the restart)
  for (const [name, gaps] of [['60 fps', even(60)], ['uneven frames', uneven.concat(even(40))]]) {
    const r = (await run({ start: 100, steps: [{ set: 40 }, { play: gaps, mark: 'a' }] })).a;
    const v = nums(r.shown);
    t.ok(name + ': rolls through in-between numbers (' + r.shown.join(',') + ')', name === 'uneven frames' || v.some(x => x > 40 && x < 100));
    t.ok(name + ': counts down one way and never starts over', oneWay(v, -1) && v.every(x => x <= 100 && x >= 40), r.shown);
    t.eq(name + ': ends exactly on 40 with no frame left queued', [r.now, r.queued], ['40', 0]);
    t.ok(name + ': the last write is not followed by more writes', v[v.length - 1] === 40 && v.filter(x => x === 40).length === 1, r.shown);
  }
  { // upward, with a decimal and a thousands separator
    const r = (await run({ start: 1200, steps: [{ set: '1,950' }, { play: even(60), mark: 'a' }] })).a;
    t.ok('rolls up with a thousands separator and ends on 1,950', r.now === '1,950' && r.queued === 0 && oneWay(r.shown.map(x => Number(x.replace(/,/g, ''))), 1), r.shown);
  }

  // 2. a second change during a roll: the newest number wins (it used to end on the first target)
  {
    const r = await run({ start: 100, steps: [{ set: 40 }, { play: [16, 16, 16] }, { set: 20 }, { play: even(80), mark: 'a' }] });
    t.eq('100 -> 40 -> 20 mid-roll ends on 20', [r.a.now, r.a.queued], ['20', 0]);
    t.ok('the retargeted roll still goes one way and never goes back above where it was', oneWay(nums(r.a.shown), -1), r.a.shown);
    const up = await run({ start: 100, steps: [{ set: 40 }, { play: [16, 16] }, { set: 90 }, { play: even(80), mark: 'a' }] });
    t.eq('100 -> 40 -> 90 (direction changes mid-roll) ends on 90', [up.a.now, up.a.queued], ['90', 0]);
    const three = await run({ start: 100, steps: [{ set: 60 }, { play: [16] }, { set: 30 }, { play: [16] }, { set: 55 }, { play: even(80), mark: 'a' }] });
    t.eq('three changes in a row end on the last', [three.a.now, three.a.queued], ['55', 0]);
  }

  // 3. no overshoot: a frame stamped before the roll began (rAF stamps are frame starts) must not push the number past its start
  {
    const r = await run({ start: 100, steps: [{ set: 40 }, { play: [-30, 16, 16], mark: 'a' }, { play: even(60), mark: 'b' }] });
    const v = nums(r.a.shown.concat(r.b.shown));
    t.ok('no value above the start (100) or below the target (40) with an early frame', v.every(x => x <= 100 && x >= 40), v);
    t.eq('still ends exactly on 40', r.b.now, '40');
  }

  // 4. hidden page: no rolling (no frames arrive), the number is simply the target; a roll in flight is dropped
  {
    const r = (await run({ hidden: true, start: 100, steps: [{ set: 40 }, { play: even(5), mark: 'a' }] })).a;
    t.eq('hidden page jumps to 40, nothing queued', [r.now, r.queued], ['40', 0]);
    const m = await run({ start: 100, steps: [{ set: 40 }, { play: [16, 16] }, { set: 20 }, { play: even(80), mark: 'a' }] });
    t.eq('(control) visible page rolls to 20', m.a.now, '20');
  }

  // 5. Reduce Motion: straight to the target, no frames
  await s.page.emulateMedia({ reducedMotion: 'reduce' });
  {
    const r = (await run({ start: 100, steps: [{ set: 40 }, { play: even(5), mark: 'a' }] })).a;
    t.eq('Reduce Motion jumps to 40 (the roll writes nothing), nothing queued', [r.shown, r.now, r.queued], [[], '40', 0]);
  }
  await s.page.emulateMedia({ reducedMotion: 'no-preference' });

  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
