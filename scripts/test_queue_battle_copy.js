#!/usr/bin/env node
/**
 * test_queue_battle_copy.js - the Transfer queue never releases the copy that ranks higher in PvP while keeping a lower-ranked one of the same Pokemon
 * (species and form, normal and shadow apart). The better copy stays instead, nothing else is released in its place, and every screen agrees.
 * Needs playwright (PW_CHROMIUM to point at a browser). Run: node scripts/test_queue_battle_copy.js [index.html]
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
  // Pairs where one copy is kept for something other than battle (shiny), and the other has the better league spread. Plus a plain junk pair and a lone junk.
  // Four strong attackers, so none of the small fry holds a raid role. Fearow and Skarmory are Great League tier S / B and Arbok B; Marill is played as
  // Azumarill (S); Luvdisc is unranked and Raticate tier C, so no league plays them.
  const roster = [
    mk('x1', 'Rayquaza', 384, [15, 15, 15], 3800, 0, { shiny: true }), mk('x2', 'Regigigas', 486, [15, 15, 15], 4400, 0, { shiny: true }), mk('x3', 'Roserade', 407, [15, 15, 15], 3000, 0, { shiny: true }),
    mk('x4', 'Metagross', 376, [15, 15, 15], 3700, 0, { shiny: true }), mk('x5', 'Kyogre', 382, [15, 15, 15], 4100, 0, { shiny: true }),
    mk('fk', 'Fearow', 22, [15, 0, 0], 900, 0, { shiny: true }), mk('fb', 'Fearow', 22, [10, 4, 4], 901, 0),
    mk('gk', 'Skarmory', 227, [10, 4, 4], 1000, 0, { shiny: true }), mk('gw', 'Skarmory', 227, [15, 0, 0], 1001, 0),   // here the kept copy IS the better one
    mk('mk', 'Marill', 183, [15, 0, 0], 200, 0, { shiny: true }), mk('mb', 'Marill', 183, [10, 4, 4], 201, 0),     // weak itself, played once evolved
    mk('wk', 'Luvdisc', 370, [15, 0, 0], 1000, 0, { shiny: true }), mk('wb', 'Luvdisc', 370, [10, 4, 4], 1001, 0),     // the spare ranks higher, nobody plays it
    mk('r1', 'Raticate', 20, [15, 0, 0], 700, 0), mk('r2', 'Raticate', 20, [13, 1, 2], 701, 0),                  // no copy stays
    mk('a1', 'Arbok', 24, [15, 0, 0], 800, 0, { shiny: true }), mk('a2', 'Arbok', 24, [10, 4, 4], 801, 0), mk('a3', 'Arbok', 24, [12, 2, 3], 802, 0)];
  await s.set({ roster: [], addedPokemon: roster, cutTarget: 100000, transferFreshAck: new Date().toISOString().slice(0, 10) });
  await s.recalc();

  const v = await logic(l => {
    const ros = l.effectiveRosterForMatch(), ctx = l.keepContext(ros), cand = l.transferCandidates(), q = new Set(cand.map(c => String(c.p.idx)));
    const rank = p => { const b = l.bestLeagueInfo(p); return b ? Math.round(b.rankPct * 10) / 10 + ' ' + b.label : null; };
    return { queued: [...q].sort(), ranks: Object.fromEntries(ros.map(p => [p.idx, rank(p)])),
      reasons: l.sqRows('recommend', {}).filter(r => q.has(r.key)).map(r => r.reason),
      words: Object.fromEntries(ros.map(p => [p.idx, l.boxVerdict(p, ctx)])),
      sheet: Object.fromEntries(ros.map(p => [p.idx, /TRANSFER|TRADE/.test(l.verdictFor(p).verdict)])),
      safe: l.buildOptimizePlan(ros).transferSafe.map(p => p.idx), strings: l.buildTransferBatches().batches.flatMap(b => b.pokemon.map(p => p.idx)) };
  });
  const num = i => parseFloat(v.ranks[i]);
  t.ok('fixture: the spare Fearow, Marill, Luvdisc and Arbok rank above the shiny ones, the spare Skarmory below', num('fb') > num('fk') && num('mb') > num('mk') && num('wb') > num('wk') && num('a2') > num('a1') && num('a2') > num('a3') && num('a3') > num('a1') && num('gw') < num('gk'), v.ranks);
  t.ok('the better Fearow is not released', !v.queued.includes('fb'), v.queued);
  t.ok('a lower-ranked copy than the one that stays is still released', v.queued.includes('gw'), v.queued);
  t.ok('pairs with no copy staying are both released', v.queued.includes('r1') && v.queued.includes('r2'), v.queued);
  t.ok('the best of three stays; the middle one, now below it, is still released', !v.queued.includes('a2') && v.queued.includes('a3'), v.queued);
  t.ok('a copy played only once it evolves is kept too', !v.queued.includes('mb'), v.queued);
  t.ok('a weak species is not held: the higher-ranked Luvdisc goes back to the queue', v.queued.includes('wb'), v.queued);
  t.eq('nothing is released in their place', v.queued, ['a3', 'gw', 'r1', 'r2', 'wb']);
  t.eq('the only "#1 of n ... keeping your X CP" row left is the weak one', v.reasons.filter(r => /#1 of \d+.*keeping your/.test(r)).map(r => /keeping your (\d+) CP/.exec(r)[1]), ['1000']);
  t.eq('the Box reads Keep for the held copies', [v.words.fb, v.words.a2], ['Keep', 'Keep']);
  t.eq('the detail sheet does not say transfer or trade for them', [v.sheet.fb, v.sheet.a2], [false, false]);
  t.ok('the Today plan and the game strings leave them out', !v.safe.includes('fb') && !v.safe.includes('a2') && !v.strings.includes('fb') && !v.strings.includes('a2'), v);

  // The trainer's own "release it" still wins.
  await logic(l => l.setKeeperOverride(l.effectiveRosterForMatch().find(p => p.idx === 'fb'), 'release'));
  await s.page.waitForTimeout(300);
  t.ok('a copy the trainer chose to release is still released', await logic(l => l.transferCandidates().some(c => c.p.idx === 'fb')));

  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
