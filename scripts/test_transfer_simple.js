#!/usr/bin/env node
/**
 * test_transfer_simple.js - Transfer queue: rows start ticked, Never transfer, unlock groups to reach Keep best.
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
  // Four 3-star Raticate no league wants: locked until 3-star is unlocked.
  await s.set({ roster: [], cutTarget: 2, bagCapacity: 20, transferFreshAck: new Date().toISOString().slice(0, 10), addedPokemon: [
    mk('a1', 'Snorlax', 143, [15, 15, 15], 3000, { lucky: true }),
    mk('h1', 'Fearow', 22, [15, 15, 15], 3100), mk('hl', 'Fearow', 22, [10, 10, 10], 2100, { lucky: true }),
    mk('rl', 'Raticate', 20, [10, 10, 10], 2000, { lucky: true }),
    ...[1, 2, 3, 4].map(i => mk('r' + i, 'Raticate', 20, [15, 14, 13], 3000 + i)),
    mk('w1', 'Fearow', 22, [1, 2, 1], 2999), mk('w2', 'Golbat', 42, [1, 1, 3], 3020)] });
  await s.recalc();
  await s.set({ tab: 'recommend' }); await wait();
  const state = () => logic('l => ({ n: l.transferCandidates().length, ids: l.transferCandidates().map(c => String(c.p.idx)).sort(), open: l.state.cutUnlock || [] })');
  const ticked = () => page.locator('[data-sort-row] input:checked').count();
  const before = await state();
  t.eq('the queue starts with every row that can be ticked already ticked', await ticked(), await page.locator('[data-sort-row] input').count());
  t.ok('rows offer Never transfer and no Keep for now', (await button('Never transfer').count()) > 0 && (await button('Keep for now').count()) === 0);

  await tap('Reach 2');
  await page.waitForTimeout(800);
  const after = await state();
  t.ok('Reach: groups open and more is listed', after.open.includes('stars3') && after.n > before.n, [before, after]);
  t.ok('Reach: the lucky one is never listed', !after.ids.includes('a1'), after.ids);
  t.ok('Reach: the lucky Raticate is never listed', !after.ids.includes('rl'), after.ids);

  t.ok('Reach: a 100% is never listed', !after.ids.includes('h1'), after.ids);

  const first = await rows().first().getAttribute('data-sort-row');
  await rows().first().getByRole('button', { name: 'Never transfer' }).click(); await page.waitForTimeout(800);
  t.ok('Never transfer: it leaves the queue and is saved as Keep', !(await state()).ids.includes(first) && (await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('scout.keeperOverrides.v1') || '{}')).join())) === 'keep');

  await tap('Lock 3-star');
  t.ok('Lock puts the group back', !(await state()).open.includes('stars3'));
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
