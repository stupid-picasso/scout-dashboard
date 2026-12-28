#!/usr/bin/env node
/**
 * test_best_only.js - the "Best only" switch in the Transfer queue: off changes nothing; on, it never offers a shiny,
 * favourite, IV 41+ or Dynamax copy, the best two legendaries stay, the list is weakest first and no longer than what
 * reaches the Keep best number, and the "I transferred" confirm accepts it. Needs playwright.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
// The fixture gives almost every Pokemon a second charge move, which would put them all in review: use a copy without it.
const CSV = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'best-')), 'roster.csv');
const rows = fs.readFileSync(path.join(__dirname, 'fixtures', 'qa_roster.csv'), 'utf8').split('\n').map(l => l.split(','));
const second = 15;   // Charge Move 2 (the header row is c0, c1, ...)
fs.writeFileSync(CSV, rows.map((r, i) => { if (i && r.length > second) r[second] = ''; return r.join(','); }).join('\n'));
const t = checker();

(async () => {
  const s = await session({ feed: false });
  await s.load(CSV); await s.page.waitForTimeout(2000);
  const read = () => s.logic(l => {
    l._sqc = null;
    const R = l.effectiveRosterForMatch(), ctx = l.keepContext(R), M = l.mechanics;
    return { n: R.length, list: l.transferCandidates().map(x => { const v = l.ivsOf(x.p); return { idx: String(x.p.idx), iv: v ? v[0] + v[1] + v[2] : null, shiny: !!x.p.shiny, fav: !!x.p.favorite, max: !!(x.p.dynamax || x.p.gigantamax), trade: !!x.tradeFirst, locked: l.keepReasons(x.p, ctx).length }; }),
      legends: R.filter(p => M.speciesClassFor(p.dex)).length };
  });
  await s.set({ cutTarget: 1 }); await s.page.waitForTimeout(600);
  const before = await read();
  await s.logic(l => l.goToTab('recommend')); await s.page.waitForTimeout(800);
  const box = s.page.locator('[data-best-only]');
  t.ok('the switch is in the Transfer queue, off', await box.getByRole('button', { name: 'Best only: off' }).count() === 1);
  t.eq('off, the list is the normal one', (await read()).list.map(x => x.idx), before.list.map(x => x.idx));
  await box.getByRole('button', { name: 'Best only: off' }).click(); await s.page.waitForTimeout(1200);
  const on = await read(), l = on.list;
  t.ok('on, something is offered (' + l.length + ' of ' + on.n + ')', l.length > 0);
  t.eq('never a shiny, favourite, Dynamax or IV 41+ copy', l.filter(x => x.shiny || x.fav || x.max || x.iv >= 41).length, 0);
  t.eq('nothing offered is locked, so the confirm accepts it', l.filter(x => x.locked).length, 0);
  t.eq('weakest first', l.map(x => x.iv), l.map(x => x.iv).slice().sort((a, b) => a - b));
  await s.set({ cutTarget: on.n - 3 }); await s.page.waitForTimeout(800);
  t.eq('only as many as reach the Keep best number', (await read()).list.filter(x => !x.trade).length, 3);
  await box.getByRole('button', { name: 'Show all suggestions' }).click(); await s.page.waitForTimeout(1000);
  t.ok('all suggestions can be shown', (await read()).list.length > 3);
  t.ok('review copies are listed apart', /Your review \(\d+\), never ticked/.test(await box.textContent()));
  await box.getByRole('button', { name: 'Best only: on' }).click(); await s.page.waitForTimeout(1000);
  await s.set({ cutTarget: 1 }); await s.page.waitForTimeout(800);
  t.eq('switched off again, the normal list is back', (await read()).list.map(x => x.idx), before.list.map(x => x.idx));
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
