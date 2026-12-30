#!/usr/bin/env node
/**
 * test_app_device_words.js - iPhone app with the screen's sentence case ON, as on the phone: the tag buttons stay away;
 * the power-up sheet closes only on a tap on the dark area; switched-off species are not in the top five; the Meta picks
 * become a list of what is not ready. Needs playwright.
 */
const fs = require('fs');
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

(async () => {
  const s = await session({ feed: false, sentenceCase: true, width: 402, height: 874, init: () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; } });
  await s.load(CSV); await s.page.waitForTimeout(2500);
  const top = await s.logic(l => (l.leagueTopSpecies(1500, 5, null, false, 'great') || []).map(r => r.name));
  t.eq('the top five has five, none switched off', [top.length, top.filter(n => /mimikyu|cramorant|morpeko|minior/i.test(n))], [5, []]);
  await s.set({ tab: 'roster' }); await s.page.waitForTimeout(900);
  await s.page.locator('[data-swipe-row]').first().click(); await s.page.waitForTimeout(1500);
  await s.page.evaluate(() => {
    const c = window.ScoutApp, mon = c.liveDetail();
    c.setState({ candyInventory: { ...c.state.candyInventory, [c.candyKeyFor(mon)]: { name: mon.name, candy: 500, xlCandy: 500 } } });
    c.patchMon(mon.idx, { lvlMin: 20, lvlMax: 20, atkIV: 15, defIV: 14, staIV: 13, pendingPowerUps: 0 });
  });
  await s.page.waitForTimeout(1500);
  const tags = await s.page.evaluate(() => { const h = document.querySelector('[data-dt-build]'); return h ? [h.firstElementChild.textContent.trim(), [...h.querySelectorAll('button')].filter(b => b.offsetHeight > 0).length] : null; });
  t.eq('the heading in sentence case, no tag buttons', tags, ['Build / done', 0]);
  await s.page.locator('[data-power]').click(); await s.page.waitForTimeout(500);
  const open = () => s.page.locator('[data-stepper]').count();
  // What a phone does when the sheet jumps under the finger: down on the box, the click lands on the dark area.
  await s.page.evaluate(() => { const b = document.querySelector('[data-stepper]'), i = b.querySelector('[data-candy]'); i.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.click(); });
  t.eq('a tap that started on the candy box does not close it', await open(), 1);
  await s.page.evaluate(() => { const b = document.querySelector('[data-stepper]'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.click(); });
  t.eq('a tap on the dark area does', await open(), 0);
  // The list itself, on a stand-in for the page's values.
  const src = fs.readFileSync(path.join(__dirname, '..', 'pokemon-mechanics.js'), 'utf8');
  const from = src.indexOf('function ownScreen(c)'), fn = src.slice(from, src.indexOf('const install = c =>', from));
  const show = members => { const c = { renderVals: () => ({ metaTeam: { title: 'META PICKS', members, summary: 'x' } }) }; new Function(fn + '; return ownScreen;')()(c); return c.renderVals().metaTeam; };
  const list = show([{ name: 'Altaria', clean: true }, { name: 'Floette', clean: false }]);
  t.eq('only what is not ready, under its own name', [list.title, list.members.map(x => x.name), list.summary], ['POWER UP / EVOLVE NEXT', ['Floette'], '']);
  t.eq('all ready: no list', show([{ name: 'Altaria', clean: true }]), null);
  await close(); t.exit();
})().catch(async e => { console.error(e); await close(); process.exit(1); });
