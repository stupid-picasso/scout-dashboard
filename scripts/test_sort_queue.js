#!/usr/bin/env node
/**
 * test_sort_queue.js - Box verdict words and the single Sort queue (Review / Transfer / Tag): one row per Pokemon with a reason, batch
 * select, game string, confirm, undo. The default transfer strings are the builder's own; a ticked subset selects only the ticked ones.
 * Needs playwright (PW_CHROMIUM to point at a browser). Run: node scripts/test_sort_queue.js [index.html]
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();
const mk = (idx, name, dex, iv, cp, extra) => ({ idx, name, dex, cp, hp: 60, atkIV: iv[0], defIV: iv[1], staIV: iv[2], ivAvg: (iv[0] + iv[1] + iv[2]) / 45 * 100,
  lvlMin: 20, lvlMax: 20, ivMeasured: true, great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, scanDate: new Date().toISOString().slice(0, 10), ...extra });

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false, width: 390, height: 844 });
  const page = s.page, wait = () => page.waitForTimeout(400);
  const logic = fn => page.evaluate('(' + fn + ')(window.__qaFindLogic())');
  const rows = () => page.locator('[data-sort-row]');
  const button = name => page.getByRole('button', { name, exact: true });
  const tap = async name => { if (!(await button(name).count())) return false; await button(name).first().click(); await wait(); return true; };
  const confirmTap = async name => { await page.getByRole('button', { name }).last().click(); await wait(); };

  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  await s.set({ roster: [], cutTarget: 100000, transferFreshAck: new Date().toISOString().slice(0, 10), addedPokemon: [
    mk('a1', 'Snorlax', 143, [15, 15, 15], 3000, { lucky: true }), mk('a2', 'Gyarados', 130, [15, 15, 15], 3001),
    mk('w1', 'Fearow', 22, [1, 2, 1], 2999), mk('w2', 'Raticate', 20, [2, 2, 2], 3010), mk('w3', 'Golbat', 42, [1, 1, 3], 3020),
    mk('tr', 'Arbok', 24, [3, 3, 3], 2900, { forTrade: true }),
    ...[1, 2, 3, 4].map(i => mk('k' + i, 'Lapras', 131, [15, 15, 15 - i], 2500 + i, { favorite: true }))] });
  await s.recalc();

  await s.set({ tab: 'roster' }); await wait();
  const words = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-swipe-row]')].map(e => [e.getAttribute('data-swipe-row'), (e.querySelector('[data-verdict]') || {}).textContent || ''])));
  t.eq('Box: lucky is Keep, junk is Transfer, marked-for-trade is Trade', [words.a1, words.w1, words.tr], ['Keep', 'Transfer', 'Trade']);
  t.ok('Box: every row carries one of the four words', Object.values(words).every(w => ['Keep', 'Transfer', 'Trade', 'Build'].indexOf(w) >= 0), words);

  await s.set({ tab: 'recommend' }); await wait();
  const keys = () => rows().evaluateAll(es => es.map(e => e.getAttribute('data-sort-row')));
  const cand = await logic('l => l.transferCandidates().map(c => String(c.p.idx))');
  t.eq('Transfer: one row per candidate, no more', (await keys()).slice().sort(), cand.slice().sort());
  const want = await logic('l => l.buildTransferBatches().batches.map(b => b.text)');
  t.ok('Transfer: the fixture makes a string', want.length > 0, want);
  await tap('Copy game string');
  const shown = () => page.locator('[data-sort-queue] .sq-card div[style*="user-select"]').allInnerTexts();
  t.eq('Transfer: with nothing ticked the strings are the builder\'s own', await shown(), want);
  await page.getByRole('button', { name: /^Clear \d+$/ }).click(); await wait();
  await page.getByRole('checkbox', { name: 'Select Raticate 3010 CP' }).check().catch(() => {}); await wait();
  const one = await shown();
  t.ok('Transfer: one row ticked makes a string for it alone', one.length === 1 && /raticate/.test(one[0]) && !/fearow|golbat/.test(one[0]), one);

  if (await tap('I transferred 1')) await confirmTap(/^YES, TRANSFERRED 1/);
  t.eq('Transfer: confirm removes just that one', await logic('l => [l.state.removedIds.map(String), l.effectiveRosterForMatch().some(p => p.idx === "w2")]'), [['w2'], false]);
  await tap('Undo');
  t.eq('Transfer: Undo brings it back', await logic('l => [l.state.removedIds.length, l.effectiveRosterForMatch().some(p => p.idx === "w2")]'), [0, true]);

  const ov = () => page.evaluate(() => [Object.values(window.__qaFindLogic().state.keeperOverrides || {}), Object.values(JSON.parse(localStorage.getItem('scout.keeperOverrides.v1') || '{}'))]);
  await s.set({ tab: 'keepreview' }); await wait();
  t.eq('Review: one row per kept copy', (await keys()).slice().sort(), ['k1', 'k2', 'k3', 'k4']);
  await tap('Select all');
  if (await tap('Keep 4')) await confirmTap(/^KEEP 4$/);
  t.eq('Review: batch Keep records and saves all four', (await ov()).map(x => x.join()), ['keep,keep,keep,keep', 'keep,keep,keep,keep']);
  await tap('Undo');
  t.eq('Review: Undo clears the choice, on disk too', (await ov()).map(x => x.length), [0, 0]);

  await s.set({ tab: 'tools', toolsMode: 'tags' }); await wait();
  const n = await rows().count();
  t.ok('Tag: a row per tag change, each saying which tag', n > 0 && (await rows().allInnerTexts()).every(x => /(Add|Remove) the tag /.test(x)), n);
  await tap('Select all');
  if (await tap('I tagged ' + n)) await confirmTap(/^YES, TAGGED$/);
  t.eq('Tag: confirmed changes leave the queue', await rows().count(), 0);
  await tap('Undo');
  t.eq('Tag: Undo puts them back', await rows().count(), n);

  await s.set({ tab: 'today', transferQueue: ['a1'] }); await wait();
  await tap('Transfer list · 1 queued›');
  if ((await logic('l => l.state.tab')) !== 'recommend') { await page.getByText('Transfer list · 1 queued').click().catch(() => {}); await wait(); }
  t.eq('Today: the transfer list link opens Sort > Transfer', await logic('l => l.state.tab'), 'recommend');
  const q = await rows().first().innerText().catch(() => '');
  t.ok('Transfer: a queued protected copy is first, warned, and cannot be ticked', /Snorlax/.test(q) && /would keep it: Lucky/.test(q) && (await rows().first().locator('input').count()) === 0, q);
  t.eq('Transfer: the any-Pokemon picker is here', await page.getByPlaceholder('Search Pokemon').count(), 1);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
