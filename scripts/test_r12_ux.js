#!/usr/bin/env node
/**
 * test_r12_ux.js - on the real page (Chromium): the roster search filters after a pause while the typed text shows at once,
 * a sprite is only fetched when it comes near the screen, and an empty search or picker says that nothing matches.
 * USAGE: node scripts/test_r12_ux.js     SCOUT_INDEX=<path> runs it on another build (it must fail on the old one)
 */
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();
  const page = s.page, wait = ms => page.waitForTimeout(ms);
  await page.waitForFunction(() => window.PokemonLazy);
  const set = u => s.logic((l, v) => new Promise(r => l.setState(v, r)), u);
  await set({ tab: 'roster' });
  await wait(1500);

  // Sprites: far rows keep the lazy remote address, rows on screen get the shipped file.
  const sprites = () => page.evaluate(() => [...document.querySelectorAll('img')].filter(i => i.getAttribute('src') && i.parentElement.getBoundingClientRect().height)
    .map(i => ({ top: i.parentElement.getBoundingClientRect().top, file: /^sprites\//.test(i.getAttribute('src')), lazy: i.loading === 'lazy' })));
  const im = await sprites(), near = im.filter(i => i.top >= 0 && i.top < 844), far = im.filter(i => i.top > 844 + 600);
  t.ok('the rows on screen load the shipped sprite', near.length > 0 && near.every(i => i.file), near);
  t.ok('a row far below is not fetched yet', far.length > 0 && far.every(i => !i.file && i.lazy), { far: far.length, fetched: far.filter(i => i.file).length });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.evaluate(() => { const i = [...document.querySelectorAll('img')].filter(x => x.getAttribute('src') && x.parentElement.getBoundingClientRect().height).pop(); i.parentElement.scrollIntoView(); });
  await wait(800);
  const end = (await sprites()).filter(i => i.top >= 0 && i.top < 844);
  t.ok('and is fetched once it is scrolled to', end.length > 0 && end.every(i => i.file), end);

  // Search: the text at once, the filter after the pause.
  const box = page.locator('input[placeholder="Search roster"]');
  await box.scrollIntoViewIfNeeded();
  const now = await box.evaluate(el => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'zzzz');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise(r => setTimeout(() => r(el.value), 30));
  });
  t.eq('the typed text shows at once', now, 'zzzz');
  t.eq('the list is not filtered on the key press itself', await s.logic(l => l.state.search), '');
  await wait(600);
  t.eq('it is filtered after the pause', await s.logic(l => l.state.search), 'zzzz');
  await set({ search: 'pika' });
  t.eq('a search set from elsewhere shows in the box', await box.inputValue(), 'pika');
  await box.fill('abc'); await set({ search: 'mew' }); await wait(600);
  t.eq('and drops a key press still waiting', [await box.inputValue(), await s.logic(l => l.state.search)], ['mew', 'mew']);
  await set({ search: '' });

  // Nothing matches: each of these says so.
  const says = async re => re.test(await page.evaluate(() => document.body.innerText));
  await set({ tab: 'bestiv', bestIvQuery: 'zzzz' }); await wait(300);
  t.ok('Best IV says no species matches', await says(/no matching species/i));
  await set({ tab: 'dittorank', dtQuery: 'zzzz' }); await wait(300);
  t.ok('Ditto says no species matches', await says(/no matching species/i));
  await set({ tab: 'tools', toolsMode: 'rename', renameQuery: 'zzzz' }); await wait(300);
  t.ok('Rename says nothing matches', await says(/no matching pokemon with known ivs/i));
  await set({ tab: 'pvp', pvpBuild: { league: await s.logic(l => l.state.league), picks: [], q: 'zzzz' } }); await wait(500);
  t.ok('the team picker says nothing matches', await says(/no matching pokemon\./i));
  await set({ tab: 'roster', pvpBuild: null });
  await s.logic(l => { const p = l.effectiveRosterForMatch()[0]; l.openDetail(p); l.openMovePicker(p, 'quickMove', 'fast'); });
  await wait(600);
  await set({ movePickerFilter: 'zzzz' }); await wait(300);
  t.ok('the move picker says no move matches', await says(/no matching move/i));
  t.eq('no page error', s.errors || [], []);

  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
