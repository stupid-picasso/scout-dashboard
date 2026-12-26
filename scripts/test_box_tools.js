#!/usr/bin/env node
/**
 * test_box_tools.js - scan health, gone Pokemon, import history with a safe undo, storage meter, collection album, Elite TM and
 * second-move order, team card, and the level arc on the detail sheet. Real app in Chromium; no network.
 */
const path = require('path');
const { checker, REPO } = require('./lib/testkit');
const { session, close } = require('./qa/qa_lib');
const t = checker();

(async () => {
  const s = await session({ width: 390, height: 844, feed: false, pinTiers: false });
  const errors = [];
  s.page.on('pageerror', e => errors.push(String(e)));
  await s.load(path.join(REPO, 'scripts/fixtures/smoke.csv'));
  await s.page.waitForFunction(() => !!window.ScoutBox && !!window.ScoutApp.__boxWatch);
  await s.logic(() => { window.__noImportGate = true; });
  const open = async (tab, key) => {
    await s.set({ tab });
    const d = s.page.locator(`[data-tool="${key}"]`);
    await d.waitFor({ timeout: 8000 });
    if (await d.evaluate(e => e.open)) await d.locator('summary').first().click();
    await d.locator('summary').first().click();
    await s.page.waitForTimeout(500);
    return d;
  };
  const size = () => s.logic(l => window.ScoutCoach.rosterOf(l).length);
  const read = (name, cp) => s.logic((l, a) => { l.mergeVideoImport([{ name: a.name, cp: a.cp, hp: 100, dex: l.mechanics.resolveDexByName(a.name), weight: 10, height: 1 }]); }, { name, cp });

  await s.logic(l => { const p = l.effectiveRosterForMatch()[0]; l.setState({ ivOverrides: { ...l.state.ivOverrides, [p.idx]: { quickMove: null, cp: null } } }); });
  let d = await open('media', 'health');
  t.ok('scan health counts what is missing', /1 to rescan\. Missing CP 1 · moves 1 · date 0 · IV \d/.test(await d.innerText()), await d.innerText());

  await s.logic(l => l.setState({ ivOverrides: {} }));

  // ---- history and undo ----
  const before = await size();
  d = await open('media', 'gone');
  await d.getByRole('button', { name: 'Start a full rescan' }).click();
  await read('Snorlax', 1234);
  await s.page.waitForTimeout(700);
  t.eq('an import adds a row', await size(), before + 1);
  const h = await s.logic(() => window.ScoutBox.history().map(x => x.items.map(i => [i.kind, i.name])));
  t.eq('it is written in the history', h[0], [['new', 'Snorlax']]);
  d = await open('media', 'gone');
  t.ok('gone: nothing is offered before the whole-storage tick', /1 read, \d+ not seen/.test(await d.innerText()) && await d.getByRole('button', { name: /Remove \d/ }).count() === 0, await d.innerText());
  await d.getByText('This was my whole storage').click();
  await s.page.waitForTimeout(300);
  t.eq('after the tick: unpicked, so nothing goes', await d.locator('input[type=checkbox]:checked').count(), 1);
  await d.getByRole('button', { name: 'Remove 0 picked' }).click();
  t.eq('Remove with nothing picked removes nothing', await size(), before + 1);
  await d.locator('input[type=checkbox]').nth(1).check();
  await d.getByRole('button', { name: 'Remove 1 picked' }).click();
  await s.page.waitForTimeout(900);
  t.eq('the picked one is removed', await size(), before);
  d = await open('media', 'gone');
  await d.getByRole('button', { name: /Undo: bring back 1/ }).click();
  await s.page.waitForTimeout(700);
  t.eq('and comes back', await size(), before + 1);

  d = await open('media', 'history');
  await d.getByRole('button', { name: 'Undo this import' }).first().click();
  await s.page.waitForTimeout(700);
  t.eq('undo takes the import back', await size(), before);
  await read('Snorlax', 1234);
  await s.page.waitForTimeout(500);
  t.eq('the same Pokemon can be read again', await size(), before + 1);
  await read('Snorlax', 1234);   // a later import touches the same row
  await s.page.waitForTimeout(500);
  const older = await s.logic(l => { const list = window.ScoutBox.history(); return window.ScoutBox.undo(l, list[1].id); });
  t.eq('an older import does not undo what a later one touched', [older.undone, older.kept, await size()], [0, 1, before + 1]);

  d = await open('scan', 'storage');
  await d.locator('input').fill('100'); await d.getByRole('button', { name: 'Save' }).click();
  t.ok('storage meter', new RegExp((before + 1) + ' of 100').test(await d.innerText()), await d.innerText());
  d = await open('roster', 'album');
  t.ok('album: shiny, costume, background, lucky, missing', /Shiny · \d+[\s\S]*Costume · \d+[\s\S]*Special background · \d+[\s\S]*Lucky · \d+[\s\S]*Species missing · \d+/.test(await d.innerText()), await d.innerText());
  d = await open('keepreview', 'moves');
  t.ok('move spend order opens', /Spend Elite TMs|second move|No ranked copy/i.test(await d.innerText()), await d.innerText());

  await s.logic(l => { const m = l.effectiveRosterForMatch().filter(p => p.cp && p.cp <= 1500).slice(0, 3).map(p => ({ idx: p.idx, name: p.name, cp: p.cp })); l.setState({ savedTeams: [{ id: 't1', name: 'Mine', league: 'great', members: m }] }); });
  d = await open('pvp', 'share');
  await d.getByRole('button', { name: 'Mine' }).click();
  await d.locator('img[alt="Team card"]').waitFor({ timeout: 10000 });
  t.eq('the team card is a picture of that size', await d.locator('img[alt="Team card"]').evaluate(i => new Promise(r => (i.complete ? r() : (i.onload = r))).then(() => [i.naturalWidth, i.naturalHeight])), [1080, 1350]);

  await s.set({ tab: 'roster' });
  const arc = async p => {
    await s.logic((l, over) => l.openDetail({ ...l.effectiveRosterForMatch()[0], ...over }), p);
    await s.page.waitForTimeout(600);
    return s.page.evaluate(() => { const a = document.querySelector('[data-level-arc]'), c = document.querySelector('[data-level-dot]'); return { aria: a && a.getAttribute('aria-label'), x: c && Number(c.getAttribute('cx')) }; });
  };
  const top = await arc({});
  t.eq('level 50 of 50: the dot is at the end of the arc', [top.aria, top.x], ['Level 50 of 50', 260]);
  t.ok('weight, types and height in one row', /kg[\s\S]*WEIGHT[\s\S]*m[\s\S]*HEIGHT/.test(await s.page.locator('[data-wth]').innerText()));
  t.eq('no page errors', errors, []);
  await s.close(); await close();
  t.exit();
})().catch(async e => { console.log(e); await close(); process.exit(1); });
