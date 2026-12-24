#!/usr/bin/env node
/**
 * test_r12_speed.js - r12 package 5, on the real page (Chromium): an edit and an AI job's busy flag no longer redo the whole analysis,
 * and the quicker rank maths gives the same numbers as the plain way of working them out.
 * USAGE: node scripts/test_r12_speed.js     SCOUT_INDEX=<abs path> runs it on another page (the two cache checks must fail on the old one)
 */
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();
  await s.page.waitForFunction(() => window.PokemonLazy);
  await s.page.waitForTimeout(1500);

  // The minute is part of every cache key, so it is held still while the caches are compared.
  const c = await s.logic(async l => {
    const now = Date.now(); const real = Date.now; Date.now = () => now;
    const set = u => new Promise(r => l.setState(u, r));
    try {
      await set({ themeToast: 'a' });
      const before = l.effectiveRosterForMatch();
      await set({ candyAiBusy: true });
      const busy = l.effectiveRosterForMatch() === before;
      await set({ candyAiBusy: false });
      const p = before[0];
      await new Promise(r => l.patchMon(p.idx, { favorite: !p.favorite }, { after: r }));
      return { busy, kept: !!l._effRoster && !!l._keepCtx, fresh: l.effectiveRosterForMatch()[0].favorite === !p.favorite };
    } finally { Date.now = real; }
  });
  t.ok('an AI job starting keeps the analysis already made', c.busy);
  t.ok('an edit does not drop the analysis its own render just made', c.kept);
  t.ok('and the edit is in it', c.fresh);

  const m = await s.logic(l => {
    const P = window.PokemonMechanics, bad = [];
    const bases = Object.values(P.BASE_STATS).filter((b, i) => i % 97 === 0);
    bases.forEach(base => ['little', 'great', 'ultra', 'master'].forEach(lk => [false, true].forEach(sh => {
      const all = [];
      for (let a = 0; a <= 15; a++) for (let d = 0; d <= 15; d++) for (let h = 0; h <= 15; h++) all.push([a, d, h]);
      const picks = all.filter((v, i) => i % 911 === 0);
      picks.forEach(ivs => {
        const st = P.spreadStanding(base, ivs, lk, sh); if (!st) return;
        const cap = P.LEAGUE_CAPS[lk], sb = P.shadowAdjustedBase(base, sh), max = P.bestStatProductUnderCap(base, cap, sh);
        const levels = P.LEVELS.filter(x => x <= 50);
        let own = 0;
        for (let i = levels.length - 1; i >= 0; i--) if (P.cpFor(base, ivs, levels[i]) <= cap) { own = P.ownBestStatProductUnderCap(base, ivs, cap, sh); break; }
        if (Math.abs(st.rank - Math.min(100, own / max * 100)) > 1e-9) bad.push([base, ivs, lk, sh, 'rank']);
        const atOrAbove = all.filter(v => P.rankPctForLeague(base, v, lk, sh) >= st.rank - 1e-9).length / 4096 * 100;
        if (Math.abs(st.topPct - atOrAbove) > 1e-9) bad.push([base, ivs, lk, sh, st.topPct, atOrAbove]);
      });
    })));
    return { n: bases.length, bad: bad.slice(0, 3) };
  });
  t.ok('the share of spreads at or above a rank matches a count over all 4096', m.n > 5 && !m.bad.length, m);
  t.eq('no page error', s.errors || [], []);

  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
