#!/usr/bin/env node
/**
 * test_flow_verdicts.js - iPhone app: what the floating window is told to say about a Pokemon of the roster is what Clean up
 * says: TRANSFER only for those Clean up offers, never for a favourite, shiny, lucky or unmeasured one. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => {
  const ok = () => Promise.resolve();
  window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: { start: a => { window.__sent = JSON.parse(a.data); return ok(); }, stop: ok,
    status: () => Promise.resolve({ available: true, state: 'idle', mode: 'keep', read: { reads: [] } }), showWindow: ok, copyReads: ok, copyLog: ok, clearLog: ok, setFlag: ok, clearReads: ok } } };
};

(async () => {
  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await s.load(CSV); await p.waitForTimeout(3000);
  // Three low copies of one species beside a good one, each of the three protected in one way, and plain low ones.
  await s.call('setState', { cutTarget: 1 });
  const low = (idx, cp, extra) => ({ idx, name: 'Pidgey', dex: 16, cp, hp: 40, atkIV: 0, defIV: 0, staIV: 0, ivAvg: 0, ivMeasured: true, lvlMin: 10, lvlMax: 10, shadowPurified: '0', weight: '1.80kg', height: '0.30m', great: {}, ultra: {}, little: {}, ...extra });
  const flock = [low('good', 300, { atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100 }), low('plain', 101, { staIV: 1, ivAvg: 100 / 45 }), low('plain2', 102, { staIV: 2, ivAvg: 200 / 45 }), low('fav', 103, { favorite: true }),
    low('shiny', 104, { shiny: true }), low('lucky', 105, { lucky: true, atkIV: 12, defIV: 12, staIV: 12, ivAvg: 80 }), low('noiv', 106, { atkIV: null, defIV: null, staIV: null, ivAvg: null, ivMeasured: false })];
  await s.set({ addedPokemon: flock }); await p.waitForTimeout(2000);
  await p.locator('nav[aria-label=Main] button').filter({ hasText: /import/i }).first().click();
  await p.locator('[data-screen-capture]').getByRole('button', { name: /keep or transfer/i }).click();
  await p.waitForFunction(() => window.__sent, null, { timeout: 30000 });
  const got = await s.call('effectiveRosterForMatch');
  t.ok('control: the whole roster is there', got.length > 60, got.length);
  const told = await p.evaluate(() => window.__sent.keep.verdicts);
  const h = await p.evaluateHandle(() => window.__qaFindLogic());
  const cleanUp = await h.evaluate(c => c.transferCandidates().map(x => x.p.idx));
  const key = q => [q.name, q.cp, q.hp, q.atkIV + '/' + q.defIV + '/' + q.staIV].join('|');
  const word = idx => { const q = got.find(x => x.idx === idx); return q && told[key(q)] ? told[key(q)][0] : 'none'; };
  t.ok('control: Clean up offers something, and the window is told TRANSFER for it', cleanUp.includes('plain2') && word('plain2') === 'TRANSFER', { cleanUp, plain2: word('plain2') });
  const wrong = got.filter(q => told[key(q)] && (told[key(q)][0] === 'TRANSFER') !== cleanUp.includes(q.idx)).filter(q => !got.some(o => o !== q && key(o) === key(q)));
  t.eq('TRANSFER is said exactly for what Clean up offers, over the whole roster', wrong.map(q => q.name + ' ' + q.cp), []);
  t.eq('a favourite, a shiny and a lucky one are never TRANSFER', ['fav', 'shiny', 'lucky'].map(word).filter(w => w === 'TRANSFER'), []);
  t.eq('and Clean up does not offer them or one without IVs', cleanUp.filter(i => ['fav', 'shiny', 'lucky', 'noiv'].includes(i)), []);
  t.eq('one without IVs gets no verdict', word('noiv'), 'none');
  t.eq('no page errors', s.errors, []);
  await s.ctx.close(); await close(); t.exit();
})().catch(e => { console.error(e); process.exit(1); });
