#!/usr/bin/env node
/**
 * test_queue_last_copy.js - the Transfer queue never releases every copy of a PvP-played Pokemon: the best one stays.
 * Needs playwright (PW_CHROMIUM to point at a browser). Run: node scripts/test_queue_last_copy.js [index.html]
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();
const mk = (idx, name, dex, iv, cp, great, extra) => ({ idx, name, dex, cp, hp: 60, atkIV: iv[0], defIV: iv[1], staIV: iv[2], ivAvg: (iv[0] + iv[1] + iv[2]) / 45 * 100,
  lvlMin: 20, lvlMax: 20, ivMeasured: true, great: { rankPct: great }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, scanDate: new Date().toISOString().slice(0, 10), ...extra });

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false, width: 390, height: 844 });
  const logic = (fn, a) => s.page.evaluate(([f, a]) => (new Function('l', 'a', 'return (' + f + ')(l, a)'))(window.__qaFindLogic(), a), [String(fn), a]);

  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  // No copy of these stays for any other reason. Fearow and Skarmory are played species, Raticate is not.
  // Four strong attackers, so none of the small fry holds a raid role.
  const roster = [
    mk('x1', 'Rayquaza', 384, [15, 15, 15], 3800, 0, { shiny: true }), mk('x2', 'Regigigas', 486, [15, 15, 15], 4400, 0, { shiny: true }), mk('x3', 'Roserade', 407, [15, 15, 15], 3000, 0, { shiny: true }),
    mk('x4', 'Metagross', 376, [15, 15, 15], 3700, 0, { shiny: true }), mk('x5', 'Kyogre', 382, [15, 15, 15], 4100, 0, { shiny: true }),
    mk('f1', 'Fearow', 22, [15, 0, 0], 900, 0), mk('f2', 'Fearow', 22, [10, 4, 4], 901, 0),
    mk('m1', 'Skarmory', 227, [15, 0, 0], 1001, 0), mk('m2', 'Skarmory', 227, [10, 4, 4], 1000, 0),
    mk('r1', 'Raticate', 20, [15, 0, 0], 700, 0), mk('r2', 'Raticate', 20, [13, 1, 2], 701, 0)];
  await s.set({ roster: [], addedPokemon: roster, cutTarget: 100000, transferFreshAck: new Date().toISOString().slice(0, 10) });
  await s.recalc();

  const run = () => logic(l => {
    const ros = l.effectiveRosterForMatch(), ctx = l.keepContext(ros);
    return { queued: l.transferCandidates().map(c => String(c.p.idx)).sort(), words: ['f2', 'm2'].map(i => l.boxVerdict(ros.find(p => p.idx === i), ctx)),
      strings: l.buildTransferBatches().batches.flatMap(b => b.pokemon.map(p => p.idx)) };
  });
  const v = await run();
  t.eq('the best copy of each played species stays, the rest and the unplayed species are released', v.queued, ['f1', 'm1', 'r1', 'r2']);
  t.eq('the Box reads Keep for the held copies', v.words, ['Keep', 'Keep']);
  t.ok('the game strings leave them out', !v.strings.includes('f2') && !v.strings.includes('m2'), v.strings);

  // The trainer's own "release it" still wins; the next best copy stays instead.
  await logic(l => l.setKeeperOverride(l.effectiveRosterForMatch().find(p => p.idx === 'f2'), 'release'));
  await s.page.waitForTimeout(300);
  const w = (await run()).queued;
  t.ok('a chosen release is released and the other copy is held', w.includes('f2') && !w.includes('f1'), w);

  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
