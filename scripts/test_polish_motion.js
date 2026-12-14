#!/usr/bin/env node
/**
 * test_polish_motion.js - the depth / motion polish (elevation tokens, spring sheets, press states, card tilt, 2.5D hero, list stagger).
 * The app keys one big memo on its state, and a previous freeze came from animating a value through setState on every frame, so this
 * checks that the new motion is CSS or direct style writes only, that Reduce Motion switches it off, that the stagger is capped (a 1,500-row
 * roster must not animate 1,500 rows), that both themes define the elevation inputs, and that no <img src> template placeholder is
 * emitted (it was requested as a URL and returned a 404).
 * Static checks read "Scout Dashboard.dc.html" and index.html; the DOM checks run the real index.html in headless Chromium.
 * USAGE: node scripts/test_polish_motion.js
 */
const fs = require('fs');
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const SRC = fs.readFileSync(path.join(REPO, 'Scout Dashboard.dc.html'), 'utf8');
const INDEX = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

// The text of a class method / block: from its header to the next line that is just "  }".
const method = (name) => { const i = SRC.indexOf('\n  ' + name + '('); if (i < 0) return ''; const j = SRC.indexOf('\n  }\n', i); return SRC.slice(i, j < 0 ? i + 4000 : j); };
const rm = (() => { const i = SRC.indexOf('@media (prefers-reduced-motion: reduce){\n    [role=main]'); return i < 0 ? '' : SRC.slice(i, SRC.indexOf('\n  }', i)); })();

// ---- static ----
t.ok('Reduce Motion block switches off the new animations', /\[role=main\],\[data-select-bar\],\.om-stagger[^{]*\{animation:none !important\}/.test(rm), rm.slice(0, 80));
t.ok('Reduce Motion block drops the tilt / hero / press transforms', /\[data-tilt\][^{]*\.hero-img[^{]*\{transform:none !important/.test(rm));
t.ok('elevation tokens --el1..--el4 are defined', [1, 2, 3, 4].every(n => new RegExp('--el' + n + ':inset 0 1px 0 var\\(--hi\\)').test(SRC)));
t.eq('dark, light and auto-light themes each set --sh-c, --sh-k and --hi', [(SRC.match(/--sh-c:/g) || []).length, (SRC.match(/--sh-k:/g) || []).length, (SRC.match(/--hi:/g) || []).length], [3, 3, 3]);
t.ok('the old flat --e1/--e2 values are gone (they now read the elevation tokens)', !/--e1:0 4px 16px rgba\(0,0,0,\.28\)/.test(SRC) && /--e1:var\(--el2\)/.test(SRC));
t.ok('roster stagger is capped to the first 18 cells', /\.rg-cell:nth-child\(n\+19\) :is\(\[data-swipe-row\],\.om-bar\)\{animation:none !important\}/.test(SRC));
t.ok('detail sheet rises in 3D (perspective + rotateX) and is wired to sheetAnim', /@keyframes sheetRise3d\{[^}]*perspective\(900px\)[^}]*rotateX/.test(SRC) && /sheetRise3d \.36s/.test(SRC));
t.ok('no <img src="{{ ... }}"> placeholder remains (it was fetched as a URL: 404)', !/<img[^>]*\ssrc="\{\{/.test(SRC) && !/<img[^>]*\ssrc="\{\{/.test(INDEX));
t.ok('rows press with scale + brightness and release on a spring', /\.om-tap:active\{transform:scale\(\.975\);filter:brightness/.test(SRC) && /\.om-tap,\.om-press\{transition:transform \.36s var\(--ease-spring\)/.test(SRC));
t.ok('motion durations stay on the 100/160/240/360/520 ms scale (UIQ-10)', !/(sheetRise3d|barIn|tabIn|transform) \.(3|32|38|44|45)s/.test(SRC.slice(SRC.indexOf('Depth and motion polish'), SRC.indexOf('</style>'))));
t.ok('bars are glass (backdrop blur on the header and nav)', /\.app-header>div\{-webkit-backdrop-filter:blur/.test(SRC) && /\.ios-nav\{box-shadow:[^}]*color-mix/.test(SRC));
for (const name of ['installPolish', 'ghostClose', 'heroTiltRef']) {
  const body = method(name);
  t.ok(name + ' exists and never calls setState (animation must not touch app state)', body.length > 200 && !/setState\s*\(/.test(body), body.length);
}
t.ok('tilt handler is guarded by Reduce Motion', /pointerdown', e => \{\s*if \(this\.reducedMotion\(\)\) return;\s*const c = e\.target[^]*?\[data-tilt\]/.test(method('installPolish')));
t.ok('tilt is rAF-throttled and capped at 6deg', /requestAnimationFrame/.test(method('installPolish')) && /py \* -6/.test(method('installPolish')) && /px \* 6/.test(method('installPolish')));
t.ok('hero deviceorientation is listen-only (never requests permission)', /deviceorientation/.test(method('heroTiltRef')) && !/DeviceOrientationEvent\.requestPermission/.test(SRC));
t.ok('new helpers are called with a typeof guard (stubbed contexts)', /typeof this\.ghostClose === 'function'/.test(SRC) && /typeof this\.installPolish === 'function'/.test(SRC));
t.ok('haptic taps are throttled and use the guarded haptic()', /_hapT/.test(method('installPolish')) && /this\.haptic\('light'\)/.test(method('installPolish')));

(async () => {
  // ---- DOM ----
  const reqs = [];
  const s = await session({ url: 'file://' + path.join(REPO, 'index.html'), pinTiers: false, width: 390, height: 844, feed: false });
  const page = s.page;
  page.on('request', r => reqs.push(r.url()));
  await s.load(CSV);

  // elevation resolves to a real shadow in both themes, and the light one is softer
  const sh = async theme => page.evaluate(th => { document.documentElement.setAttribute('data-theme', th); const b = document.createElement('button'); b.className = 'ui-btn-tint'; document.body.appendChild(b); const v = getComputedStyle(b).boxShadow; const h = getComputedStyle(b).minHeight; b.remove(); return { v, h }; }, theme);
  const dk = await sh('dark'), lt = await sh('light');
  t.ok('dark theme button has a layered elevation shadow', dk.v !== 'none' && (dk.v.match(/rgba?\(/g) || []).length >= 3, dk.v);
  t.ok('light theme derives its shadow from its own token (differs from dark)', lt.v !== 'none' && lt.v !== dk.v, lt.v);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));

  // roster: the first 18 cells stagger, later ones do not
  await s.go('ROSTER');
  const st = await page.evaluate(() => { const rows = [...document.querySelectorAll('.rg-cell [data-swipe-row]')]; return { n: rows.length, first: getComputedStyle(rows[0]).animationName, late: rows.slice(18).map(r => getComputedStyle(r).animationName) }; });
  t.ok('roster has more than 18 rows in the fixture', st.n > 18, st.n);
  t.ok('the first row staggers in', st.first !== 'none', st.first);
  t.ok('rows after the 18th do not animate', st.late.length > 0 && st.late.every(n => n === 'none'), st.late.slice(0, 3));

  // detail sheet opens with the 3D rise; hero tilt and card tilt never call setState
  let setStates = 0;
  await s.logic(l => { const P = Object.getPrototypeOf(l), o = P.setState; window.__ss = 0; P.setState = function (...a) { window.__ss++; return o.apply(this, a); }; return true; });
  await page.locator('[data-swipe-row]').first().click();
  await page.waitForSelector('[aria-label="Pokemon details"]');
  const anim = await page.evaluate(() => getComputedStyle(document.querySelector('[aria-label="Pokemon details"]')).animationName);
  t.eq('the detail sheet uses the 3D rise', anim, 'sheetRise3d');
  await s.settled();
  const before = await page.evaluate(() => window.__ss);
  const box = await page.locator('.hero-img').first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  for (let i = 0; i < 12; i++) { await page.mouse.move(box.x + box.width / 2 + i * 6, box.y + box.height / 2 + i * 3); await page.waitForTimeout(16); }
  const lean = await page.evaluate(() => { const el = document.querySelector('[data-hero-key]') && document.querySelector('.hero-img').parentElement; const c = document.querySelector('.hero-img'); let n = c; while (n && !n.style.getPropertyValue('--px')) n = n.parentElement; return n ? n.style.getPropertyValue('--px') : ''; });
  t.ok('dragging the hero sets the parallax variable', lean !== '' && Math.abs(+lean) <= 1, lean);
  await page.mouse.up(); await page.waitForTimeout(100);
  t.eq('hero parallax made no setState calls', (await page.evaluate(() => window.__ss)) - before, 0);

  // closing: state is gone at once; any ghost is inert (no dialog role)
  await page.evaluate(() => window.__qaFindLogic().closeDetail());
  const closed = await page.evaluate(() => ({ open: !!window.__qaFindLogic().state.detailPoke, dialogs: document.querySelectorAll('[role=dialog][aria-label="Pokemon details"]').length }));
  t.ok('closing the sheet is immediate (no waiting on an animation)', closed.open === false && closed.dialogs === 0, closed);
  await s.settled();
  t.eq('the ghost is removed after it finishes', await page.evaluate(() => document.querySelectorAll('[data-ghost]').length), 0);

  // card tilt on a [data-tilt] card
  let tilt = null;
  for (const label of ['TODAY', 'PVP', 'RECS']) { await s.go(label); tilt = await page.evaluate(() => { const c = document.querySelector('[data-tilt]'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + 6, y: r.top + 6, w: r.width, h: r.height, vis: r.top > -9999 && r.width > 0 }; }); if (tilt && tilt.vis) break; tilt = null; }
  t.ok('some screen has a [data-tilt] card', !!tilt);
  if (tilt) {
    const ss0 = await page.evaluate(() => window.__ss);
    await page.evaluate(() => { const c = document.querySelector('[data-tilt]'); c.scrollIntoView({ block: 'center' }); });
    const r = await page.evaluate(() => { const c = document.querySelector('[data-tilt]').getBoundingClientRect(); return { x: c.left, y: c.top, w: c.width, h: c.height }; });
    await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2); await page.mouse.down();
    await page.mouse.move(r.x + r.w - 4, r.y + 4, { steps: 6 }); await page.waitForTimeout(80);
    const tr = await page.evaluate(() => document.querySelector('[data-tilt]').style.transform);
    const degs = (tr.match(/-?[\d.]+deg/g) || []).map(parseFloat);
    t.ok('pointer tilt leans the card by at most 6deg', degs.length === 2 && degs.every(d => Math.abs(d) <= 6.001) && degs.some(d => d !== 0), tr);
    await page.mouse.up(); await page.waitForTimeout(60);
    t.eq('card tilt made no setState calls', (await page.evaluate(() => window.__ss)) - ss0, 0);
    t.eq('the tilt is cleared on release', await page.evaluate(() => document.querySelector('[data-tilt]').style.transform), '');
  }

  // Reduce Motion: no tilt, no sheet animation
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await s.go('TODAY');
  const rr = await page.evaluate(() => { const c = document.querySelector('[data-tilt]'); if (!c) return 'none'; return getComputedStyle(c).animationName; });
  t.ok('under Reduce Motion the stagger is off', rr === 'none', rr);
  const c2 = await page.evaluate(() => { const c = document.querySelector('[data-tilt]'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (c2) {
    await page.mouse.move(c2.x, c2.y); await page.mouse.down(); await page.mouse.move(c2.x + 20, c2.y + 8, { steps: 3 }); await page.waitForTimeout(60);
    t.eq('under Reduce Motion the card does not tilt', await page.evaluate(() => document.querySelector('[data-tilt]').style.transform), '');
    await page.mouse.up();
  }

  // the raid party must not fetch a placeholder URL
  await s.go('RAID'); await page.waitForTimeout(300);
  t.ok('no request was made for an unresolved sprite placeholder', !reqs.some(u => /spriteRef|%7B%7B|\{\{/.test(u)), reqs.filter(u => /spriteRef|%7B%7B|\{\{/.test(u)).slice(0, 2));
  t.eq('no page errors', s.errors, []);
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
