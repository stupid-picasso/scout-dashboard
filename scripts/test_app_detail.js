#!/usr/bin/env node
/**
 * test_app_detail.js - iPhone app: the details page puts level and IVs under the name, keeps tags and edits behind one row
 * each, and powers up several levels at once with the total cost. The web page is unchanged. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const native = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; };

async function openFirst(s) {
  const p = s.page;
  await s.load(CSV); await p.waitForTimeout(1500); await s.set({ tab: 'roster' }); await p.waitForTimeout(900);
  await p.locator('[data-swipe-row]').first().click(); await p.waitForTimeout(1500);
}

(async () => {
  const web = await session({ feed: false, width: 390, height: 844 });
  await openFirst(web);
  t.eq('web page: no stepper and no edit row', await web.page.locator('[data-stepper], [data-dt-edit]').count(), 0);
  await web.close();

  const s = await session({ feed: false, width: 390, height: 844, init: native }), p = s.page;
  await openFirst(s);
  // A pinned level with measured IVs and plenty in the bag.
  await p.evaluate(() => {
    const c = window.ScoutApp, mon = c.liveDetail();
    c.setState({ stardustBalance: 1000000, candyInventory: { ...c.state.candyInventory, [c.candyKeyFor(mon)]: { name: mon.name, candy: 500, xlCandy: 500 } } });
    c.patchMon(mon.idx, { lvlMin: 20, lvlMax: 20, atkIV: 15, defIV: 14, staIV: 13, pendingPowerUps: 0 });
  });
  await p.waitForTimeout(1200);
  const top = sel => p.evaluate(sel => { const n = document.querySelector('[aria-label="Pokemon details"] ' + sel); return n ? Math.round(n.getBoundingClientRect().top) : null; }, sel);
  const iv = await top('[data-dt-pos="iv"]'), hp = await top('[data-dt-pos="hp"]'), name = await top('[data-dt-pos="name"]');
  t.ok('level and IVs sit between the name and HP', name < iv && iv < hp, { name, iv, hp });
  const seen = sel => p.locator(sel).first().isVisible();
  t.eq('the trade, shiny and shadow cards are put away', await seen('[data-dt-card]'), false);
  await p.locator('[data-dt-edit]').click(); await p.waitForTimeout(300);
  t.eq('the edit row shows them', await seen('[data-dt-card]'), true);
  t.eq('the tag buttons are put away', await seen('[data-dt-build] button'), false);
  await p.locator('[data-dt-head]').click(); await p.waitForTimeout(300);
  t.eq('and stay away when the row is opened: the app sets the tag itself', await seen('[data-dt-build] button'), false);

  const sum = () => p.evaluate(() => {
    const c = window.ScoutApp, m = c.mechanics, mon = c.liveDetail();
    const o = { lucky: !!mon.lucky, shadow: c.isShadow(mon), purified: c.isPurified(mon) };
    const cost = m.powerUpCostBetween(20, 21.5, o);
    return { cost, cp: m.cpFor(c.baseStatsOf(mon), c.ivsOf(mon), 21.5), lv: mon.lvlMin, dust: c.state.stardustBalance };
  });
  const before = await sum();
  t.eq('the page shows one Power up button: no sheet yet, old button hidden', [await p.locator('[data-power]').count(), await p.locator('[data-stepper]').count(), await seen('.go-cost')], [1, 0, false]);
  await p.locator('[data-power]').click(); await p.waitForTimeout(300);
  t.eq('it opens a sheet', await p.locator('[data-stepper]').count(), 1);
  t.eq('the candy boxes are in the sheet, not on the page', [await seen('[data-stepper] [data-candy]'), await p.locator('[aria-label="Pokemon details"] .go-body input[inputmode="numeric"]').first().isVisible()], [true, false]);
  await p.locator('[data-candy]').fill('123'); await p.locator('[data-xl]').fill('45'); await p.locator('[data-set]').click(); await p.waitForTimeout(800);
  const bag = await p.evaluate(() => { const c = window.ScoutApp, r = c.candyRecFor(c.liveDetail().name) || {}; return [r.candy, r.xlCandy]; });
  t.eq('SET in the sheet saves candy and XL', [bag, await p.locator('[data-candy]').inputValue()], [[123, 45], '123']);
  await p.locator('[data-cancel]').click(); await p.waitForTimeout(300);
  t.eq('cancel closes it and nothing is spent', [await p.locator('[data-stepper]').count(), (await sum()).lv], [0, 20]);
  await p.locator('[data-power]').click(); await p.waitForTimeout(300);
  t.eq('minus is off at one power up', await p.locator('[data-less]').isDisabled(), true);
  await p.locator('[data-more]').click(); await p.locator('[data-more]').click(); await p.waitForTimeout(200);
  const text = await p.locator('[data-stepper]').innerText();
  t.ok('three power ups: level, new CP and total stardust', text.includes('21.5') && text.includes(String(before.cp)) && text.includes(before.cost.dust.toLocaleString()), { text, before });
  await p.locator('[data-done]').click(); await p.waitForTimeout(1500);
  const after = await sum();
  t.eq('recording moves the level by all three', after.lv, 21.5);
  t.eq('and takes the total stardust once', after.dust, before.dust - before.cost.dust);
  t.eq('the sheet closes after recording', await p.locator('[data-stepper]').count(), 0);
  await p.locator('[data-power]').click(); await p.waitForTimeout(300);
  await p.locator('[data-max]').click(); await p.waitForTimeout(300);
  t.ok('the most I can afford goes further than one step', /\b([2-9]|\d\d) power ups/.test(await p.locator('[data-stepper]').innerText()));
  await p.evaluate(() => window.ScoutApp.setState({ stardustBalance: 10 })); await p.waitForTimeout(800);
  t.eq('short of stardust: recording is off', await p.locator('[data-done]').isDisabled(), true);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
