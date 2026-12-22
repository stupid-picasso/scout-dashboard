#!/usr/bin/env node
/** test_three_star_protect.js - a measured 3-star or better is never released just for being over the Keep best target,
 *  and no extra Pokemon is released in its place. Run: node scripts/test_three_star_protect.js [index.html] */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();
const mk = (idx, name, dex, iv, cp) => ({ idx, name, dex, cp, hp: 60, atkIV: iv[0], defIV: iv[1], staIV: iv[2], ivAvg: (iv[0] + iv[1] + iv[2]) / 45 * 100,
  lvlMin: 20, lvlMax: 20, ivMeasured: true, great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, scanDate: new Date().toISOString().slice(0, 10) });

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  // Six Fearow: four strong (3-star), two weak. Target 1 puts five of them over.
  await s.set({ roster: [], cutTarget: 1, addedPokemon: [
    mk('s1', 'Fearow', 22, [15, 15, 14], 1400), mk('s2', 'Fearow', 22, [14, 13, 13], 1300), mk('s3', 'Fearow', 22, [13, 12, 12], 1200),
    mk('s4', 'Fearow', 22, [12, 13, 12], 1100), mk('w1', 'Fearow', 22, [1, 2, 1], 900), mk('w2', 'Fearow', 22, [2, 1, 1], 800)] });
  await s.recalc();
  const r = await s.logic(l => {
    const roster = l.effectiveRosterForMatch();
    return { soft: l.transferCandidates().filter(c => /over your Keep best|Bottom of your Keep best/.test(c.why)).map(c => String(c.p.idx)),
      float: [...l.floatCut(l.keepContext(roster)).set].map(String), shown: l.cutSafeSummary(roster, roster.length - 1).show.map(x => String(x.p.idx)) };
  });
  const strong = ids => ids.filter(i => /^s/.test(i));
  t.eq('floating keep line releases no 3-star', strong(r.float), []);
  t.eq('cut list offers no 3-star', strong(r.shown), []);
  t.eq('no 3-star is offered for being over the target', strong(r.soft), []);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
