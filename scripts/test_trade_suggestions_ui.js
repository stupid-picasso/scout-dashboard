#!/usr/bin/env node
/**
 * test_trade_suggestions_ui.js - the Suggest trades review on the Tags screen, in headless Chromium on the real index.html.
 * Opens More > Rename & search > Tags with no Pokemon marked, taps Suggest trades, checks the review renders and is capped, unticks one row,
 * marks the rest, and checks the Trade group appears, the "Now paste..." line shows, Undo works, and the render count settles (no loop).
 * USAGE: node scripts/test_trade_suggestions_ui.js [roster.csv]     (default scripts/fixtures/qa_roster.csv; TS_SHOTS=<dir> saves 390px screenshots)
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const fs = require('fs'), os = require('os');
// Without a roster argument: the QA fixture plus five weak copies of one species, so there are always extras to review and mark.
function fixtureWithExtras() {
  const lines = fs.readFileSync(path.join(__dirname, 'fixtures', 'qa_roster.csv'), 'utf8').replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
  const base = lines[2].split(',');
  const extra = [0, 1, 2, 3, 4].map(i => { const c = base.slice(); c[0] = String(900 + i); c[5] = String(2400 - i * 20); c[7] = String(1 + i); c[8] = '11'; c[9] = '13'; c[10] = String((1 + i + 24) / 45 * 100); return c.join(','); });
  const out = path.join(os.tmpdir(), 'scout-trade-suggest-' + process.pid + '.csv');
  fs.writeFileSync(out, lines.concat(extra).join('\n') + '\n');
  return out;
}
const CSV = process.argv[2] || fixtureWithExtras();
const t = checker();
(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: false, width: 390, height: 844, feed: false });
  const page = s.page;
  await s.load(CSV);
  await s.go('TOOLS');
  await s.set({ toolsMode: 'tags' });
  await page.waitForSelector('[data-trade-suggest]');
  t.eq('no Trade group before anything is marked', await page.locator('[data-tag-group="TRADE"]').count(), 0);
  const btn = page.getByRole('button', { name: 'Suggest trades' });
  t.eq('Suggest trades is visible with nothing marked', await btn.count(), 1);
  await s.logic(l => { const P = Object.getPrototypeOf(l), o = P.render; if (o) { window.__rc = 0; P.render = function (...a) { window.__rc++; return o.apply(this, a); }; } return !!o; });
  await btn.click();
  await page.waitForSelector('[data-trade-suggest] input[type=checkbox]');
  const info = await s.logic(l => { const r = l.tradeSugCurrent(); return { total: r.total, groups: r.groups.length, rows: document.querySelectorAll('[data-trade-suggest] label input[type=checkbox]').length }; });
  t.ok('the review lists extras (or the empty state)', info.total > 0 ? info.rows > 2 : (await page.getByText('No extras: every species has just the copies you keep.').count()) === 1, info);
  t.ok('rows are capped at 60 plus the two option boxes', info.rows <= 62, info);
  t.ok('a Keeping line is shown per species', info.total === 0 || (await page.getByText(/^Keeping: CP /).count()) > 0);
  if (process.env.TS_SHOTS) { for (const th of ['dark', 'light']) { await page.evaluate(x => document.documentElement.setAttribute('data-theme', x), th); await s.settled(); await page.locator('[data-trade-suggest]').screenshot({ path: path.join(process.env.TS_SHOTS, 'suggest-390-' + th + '.png') }); } await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); }
  if (info.total > 0) {
    const before = await s.logic(l => l.tradeWorthCurrent().worth);
    t.ok('nothing is ticked at first', (await page.getByRole('button', { name: 'Mark 0 for trade' }).count()) === 1);
    await page.getByRole('button', { name: 'Tick all shown' }).click();
    await page.locator('[data-trade-suggest] label input[type=checkbox]').nth(2).uncheck();
    const picked = await page.getByRole('button', { name: /^Mark \d+ for trade$/ }).textContent();
    t.eq('unticking one row lowers the mark count by one', picked, 'Mark ' + (before - 1) + ' for trade');
    const marks = await s.logic(l => { const ids = l.tradeSugCurrent().groups.reduce((a, g) => a.concat(g.rows.map(r => l.keepReasons(l.effectiveRosterForMatch().find(p => p.idx === r.idx), l.keepContext(l.effectiveRosterForMatch())).filter(x => x !== 'Shiny').length)), []); return ids.every(n => n === 0); });
    t.ok('every suggested copy has no keep reason', marks);
    await page.getByRole('button', { name: /^Mark \d+ for trade$/ }).click();
    await page.waitForSelector('[data-tag-group="TRADE"]');
    t.ok('the Trade group appears after marking', (await page.locator('[data-tag-group="TRADE"]').count()) === 1);
    t.eq('the marked count is the ticked count', await s.logic(l => l.effectiveRosterForMatch().filter(p => p.forTrade).length), before - 1);
    t.ok('the "Now paste the Trade tag string" line shows', (await page.getByText(/Now paste the Trade tag string in the game search and tag them/).count()) === 1);
    await s.settled();
    const r0 = await page.evaluate(() => window.__rc || 0);
    await page.waitForTimeout(1200);
    const r1 = await page.evaluate(() => window.__rc || 0);
    t.ok('render count settles after marking', r1 - r0 <= 3, [r0, r1]);
    t.ok('the unticked copy is still offered and the marked ones are not', await s.logic(l => { const ids = l.tradeSugCurrent().groups.reduce((a, g) => a.concat(g.rows.map(r => r.idx)), []); const marked = new Set(l.effectiveRosterForMatch().filter(p => p.forTrade).map(p => p.idx)); return ids.length >= 1 && ids.every(i => !marked.has(i)); }));
    await s.logic(l => { l.performUndo(); return true; });
    await page.waitForFunction(() => window.__qaFindLogic().effectiveRosterForMatch().every(p => !p.forTrade));
    t.ok('Undo clears the marks', true);
  }
  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
