#!/usr/bin/env node
/**
 * test_states.js - saving Keep best or the bag size and exporting say that it worked (and a refused value does not), and
 * the Battle screens say what to do with no Pokemon loaded. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

(async () => {
  const s = await session({ feed: false, width: 390, height: 844 }), p = s.page;
  const said = () => p.evaluate(() => (document.querySelector('[data-scout-said]') || {}).textContent || '');
  const bare = () => p.locator('[data-empty-battle]').count();
  for (const tab of ['raid', 'attackers']) {
    await s.set({ tab }); await p.waitForTimeout(700);
    t.eq(tab + ' with no Pokemon says what to do', await bare(), 1);
  }
  await p.locator('[data-empty-battle] button').click(); await p.waitForTimeout(700);
  t.eq('its button goes to Import', (await s.state()).tab, 'scan');
  await s.load(CSV); await p.waitForTimeout(1500);
  await s.set({ tab: 'raid' }); await p.waitForTimeout(700);
  t.eq('with Pokemon loaded the note is gone', await bare(), 0);
  const save = async (name, draft) => {
    await p.evaluate(() => { const n = document.querySelector('[data-scout-said]'); if (n) n.remove(); });
    await s.logic((l, a) => new Promise(r => l.setState(a[1], () => { l[a[0]](); setTimeout(r, 300); })), [name, draft]);
    return said();
  };
  t.eq('saving Keep best says so', await save('saveCutTarget', { cutTargetDraft: '1200' }), 'Saved. Keep best is 1200.');
  t.eq('a refused Keep best does not claim a save', await save('saveCutTarget', { cutTargetDraft: 'abc' }), '');
  t.eq('saving the bag size says so', await save('saveBagCapacity', { bagCapacityDraft: '1475' }), 'Saved. Bag size is 1475.');
  await p.evaluate(() => { const n = document.querySelector('[data-scout-said]'); if (n) n.remove(); });
  await p.getByRole('button', { name: 'Export CSV' }).first().click(); await p.waitForTimeout(800);
  t.ok('exporting names the file', /^Exported scout-roster-.*\.csv\.$/.test(await said()), await said());
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
