#!/usr/bin/env node
/**
 * test_flow_durable.js - what the owner did is still there after the app is restarted: Pokemon saved from a screen read, IVs,
 * deletions, "Add it back", an undone save; and a device backup brings all of it back after the data is gone. Needs playwright.
 */
const { checker, serveRepo } = require('./lib/testkit');
const t = checker();

const R = (name, cp, hp, extra) => ({ name, cp, hp: hp + ' / ' + hp, weight: '6.00kg', height: '0.30m', fast: 'Tackle', charged: ['Body Slam'], date: '12/22/2026', ...extra });

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const errs = [];
  let ctx, page;
  // A phone with nothing stored yet.
  const install = async () => {
    if (ctx) await ctx.close();
    ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }); page = await ctx.newPage();
    page.on('pageerror', e => errs.push(String(e)));
    await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
    await page.addInitScript(() => { window.__noFirstRun = true; window.__noImportGate = true; });
    await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
    await ready();
  };
  const pause = () => page.waitForTimeout(1500);
  const run = (fn, arg) => page.evaluate(fn, arg);
  const ready = async () => { await page.waitForFunction(() => window.ScoutApp && window.ScoutLive && window.ScoutApp.mechanics, null, { timeout: 30000 }); await pause(); };
  const restart = async () => { await pause(); await page.reload({ waitUntil: 'load' }); await ready(); };
  const rows = () => run(() => window.ScoutApp.effectiveRosterForMatch().map(p => [p.name, p.cp, p.hp, p.atkIV, p.defIV, p.staIV].join(' ')).sort());
  const save = reads => run(list => { const c = window.ScoutApp; window.__last = window.ScoutLive.save(c, window.ScoutLive.plan(c, list)); }, reads);
  const plan = reads => run(list => window.ScoutLive.plan(window.ScoutApp, list).map(e => e.status + ':' + (e.why || '')), reads);

  await install();
  const reads = [R('Squirtle', 323, 64), R('Wooper', 200, 80), R('Pidgey', 100, 40)];
  await save(reads);
  await restart();
  t.eq('saved screen reads are there after a restart', (await rows()).map(r => r.split(' ').slice(0, 3).join(' ')), ['Pidgey 100 40', 'Squirtle 323 64', 'Wooper 200 80']);

  await run(() => { const c = window.ScoutApp, p = c.effectiveRosterForMatch().find(q => q.name === 'Wooper'); c.patchMons({ [p.idx]: { atkIV: 1, defIV: 14, staIV: 13, ivMeasured: true } }, { push: 'now' }); });
  await run(() => { const c = window.ScoutApp, p = c.effectiveRosterForMatch().find(q => q.name === 'Pidgey'); c.setState({ removedIds: [p.idx] }, () => c.pushNow()); });
  await restart();
  const kept = await rows();
  t.eq('IVs and a deletion are still there after a restart', kept.map(r => r.replace(/ +$/, '')), ['Squirtle 323 64', 'Wooper 200 80 1 14 13']);
  t.eq('the deleted one stays deleted when it is read again', await plan([reads[2]]), ['skip:you deleted or transferred it']);

  // A device backup, then a fresh install, then the file is restored.
  const text = await run(() => window.ScoutApp.deviceBackupText());
  await install();
  t.eq('control: a fresh install has nothing', [await rows(), await run(() => [Object.keys(window.ScoutApp.state.ivOverrides || {}).length, (window.ScoutApp.state.removedIds || []).length])], [[], [0, 0]]);
  await run(s => { window.ScoutApp.onRestoreFile({ target: { files: [new File([s], 'backup.json', { type: 'application/json' })], value: '' } }); }, text);
  await page.waitForFunction(() => window.ScoutApp.state.restorePending || window.ScoutApp.state.backupError, null, { timeout: 10000 });
  t.eq('nothing changes before the restore is confirmed', await rows(), []);
  await run(() => window.ScoutApp.confirmRestore());
  await restart();
  t.eq('the backup brings back the Pokemon and their IVs, and they stay after a restart', await rows(), kept);
  t.eq('and the deletion', await plan([reads[2]]), ['skip:you deleted or transferred it']);

  // "Add it back" (its two steps), and it stays back.
  await run(r => { const c = window.ScoutApp, e = window.ScoutLive.plan(c, [r])[0]; c.setState({ removedIds: c.removedIdsWithout(e.back) }, () => c.pushNow()); }, reads[2]);
  await restart();
  t.eq('added back and still there after a restart', (await rows()).filter(r => r.startsWith('Pidgey')).length, 1);

  // An undone save stays undone.
  await save([R('Zubat', 55, 30)]);
  t.eq('control: saved', (await rows()).filter(r => r.startsWith('Zubat')).length, 1);
  await pause();
  await run(() => window.__last.undo());
  await restart();
  t.eq('an undone save does not come back after a restart', (await rows()).map(r => r.split(' ')[0]), ['Pidgey', 'Squirtle', 'Wooper']);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
