#!/usr/bin/env node
/**
 * test_ios_native.js - what only the installed iOS app does: backup files, event reminders, opening the game after a search
 * string, reading screenshots from Photos. The native plugin is a stand-in; the browser app must not change.
 */
const { checker, serveRepo } = require('./lib/testkit');
const t = checker();

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const open = async native => {
    const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
    await page.addInitScript(n => {
      window.__noFirstRun = true;
      if (!n) return;
      const files = window.__files = { documents: {}, folder: {} };
      window.__opened = []; window.__reminders = []; window.__imports = 0; window.__folder = '';
      const ok = v => Promise.resolve(v || {});
      window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: {
        status: () => ok({ available: true, state: 'idle', read: { reads: [] } }), crop: () => ok({ data: '' }),
        filesList: a => ok({ names: Object.keys(files[a.place]), folder: window.__folder }),
        fileWrite: a => { files[a.place][a.name] = a.text; return ok(); }, fileRead: a => ok({ text: files[a.place][a.name] }),
        fileDelete: a => { delete files[a.place][a.name]; return ok(); },
        folderPick: () => { window.__folder = 'iCloud Professor'; return ok({ folder: window.__folder }); },
        remindersSet: a => { window.__reminders.push(a.list); return ok({ granted: true, scheduled: a.list.length }); },
        openGame: a => { window.__opened.push(a.text); return ok({ opened: window.__opened.length < 2 }); },
        importPhotos: a => { window.__imports++; window.__importData = !!a.data; return ok({ read: 2, picked: 2 }); }
      } } };
    }, native);
    await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => window.ScoutApp && window.ScoutApp.mechanics && window.PokemonLazy, null, { timeout: 30000 });
    await page.locator('nav[aria-label=Main] button').filter({ hasText: 'More' }).first().click();
    await page.locator('.flat button').filter({ hasText: 'Settings' }).first().click();
    await page.waitForSelector('[data-open-line]');
    await page.waitForTimeout(800);
    return { page, ctx, errs };
  };

  const web = await open(false);
  t.eq('browser: no card, nothing hooked', await web.page.evaluate(() => [document.querySelectorAll('[data-native-extras]').length, !!window.ScoutNative, !!window.ScoutApp.copyText.opensGame]), [0, false, false]);
  await web.ctx.close();

  const { page, ctx, errs } = await open(true), card = page.locator('[data-native-extras]');
  t.eq('app: one card in Settings', await card.count(), 1);
  const names = place => page.evaluate(p => Object.keys(window.__files[p]).sort(), place);
  await page.evaluate(() => window.ScoutNative.backup());
  t.eq('an empty roster writes nothing', await names('documents'), []);

  const mons = n => Array.from({ length: n }, (_, i) => ({ idx: 'm' + i, name: 'Pidgey', dex: 16, cp: 100 + i, hp: 40 }));
  const set = n => page.evaluate(m => { const c = window.ScoutApp; c.setState({ roster: [], removedIds: [], addedPokemon: m, geminiKey: 'AIzaSECRETSECRET', geminiKeys: ['AIzaSECRETSECRET'], githubToken: 'ghp_SECRET' }); }, mons(n));
  await set(5); await page.waitForTimeout(300);
  await page.evaluate(() => window.ScoutNative.backup());
  const first = await names('documents');
  const text = await page.evaluate(n => window.__files.documents[n], first[0]);
  t.ok('a dated copy with its count', first.length === 1 && /^professor-auto-\d{4}-\d\d-\d\dT[\d-]{8}-5\.json$/.test(first[0]), first);
  t.ok('the full roster is in it, no key or token', JSON.parse(text).data.addedPokemon.length === 5 && !/SECRET/.test(text));
  await set(2); await page.waitForTimeout(1100);
  await page.evaluate(() => window.ScoutNative.backup());
  t.eq('a smaller roster does not replace the bigger copy', (await names('documents')).map(n => n.split('-').pop()), ['5.json', '2.json']);
  await set(0); await page.waitForTimeout(300);
  await page.evaluate(() => window.ScoutNative.backup());
  t.eq('a cleared roster writes nothing and removes nothing', (await names('documents')).length, 2);
  const pruned = await page.evaluate(() => { const old = []; for (let d = 1; d <= 12; d++) old.push('professor-auto-2026-11-' + String(d).padStart(2, '0') + 'T10-00-00-' + (d === 1 ? 900 : 10) + '.json');
    const gone = window.ScoutNative.stale(old.concat('professor-auto-2026-12-01T10-00-00-10.json'), 'professor-auto-2026-12-01T10-00-00-10.json', 10); return [gone.length, gone.includes(old[0]), gone.includes(old[11])]; });
  t.eq('old copies are thinned, the biggest and the newest stay', pruned, [4, false, false]);
  t.ok('last backup is shown', /Last backup .+ · 2 Pokemon/.test(await card.innerText()), await card.innerText());

  await set(3); await page.waitForTimeout(300);
  await card.getByRole('button', { name: 'Pick a folder' }).click();
  await page.waitForTimeout(600);
  t.ok('the picked folder gets the copy too, and is named', (await names('folder')).length === 1 && (await card.innerText()).includes('iCloud Professor'), await names('folder'));

  await card.getByRole('button', { name: 'Show backups' }).click();
  await card.getByRole('button', { name: /^Restore .+ · 5 Pokemon$/ }).first().click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.waitForTimeout(600);
  t.eq('restore brings the roster back', await page.evaluate(() => window.ScoutApp.effectiveRosterForMatch().length), 5);

  const n = await page.evaluate(() => window.__reminders.length);
  const box = card.getByRole('checkbox', { name: 'Remind me about events' });
  t.eq('reminders are off and nothing is scheduled', [await box.isChecked(), await page.evaluate(() => window.__reminders.flat().length)], [false, 0]);
  const list = await page.evaluate(() => {
    const now = new Date('2026-12-26T12:00:00').getTime(), p = { lead: 60, day: true, hour: true, other: false };
    const ev = (name, type, start) => ({ name, type, start, end: start });
    const many = Array.from({ length: 80 }, (_, i) => ev('Raid Hour ' + i, 'raid-hour', '2027-01-' + String(1 + (i % 28)).padStart(2, '0') + 'T18:00:00.000'));
    const one = window.ScoutNative.reminders([ev('Old', 'community-day', '2026-12-20T14:00:00.000'), ev('January Community Day', 'community-day', '2027-01-03T14:00:00.000'),
      ev('Season', 'season', '2027-03-01T10:00:00.000'), ev('Holiday', 'event', '2026-12-29T10:00:00.000')], now, p);
    return { one: one.map(r => [r.title, new Date(r.at).getHours(), /2:00/.test(r.body)]), many: window.ScoutNative.reminders(many, now, p).length };
  });
  t.eq('one hour before, local time; past, season and switched-off kinds left out; 60 at most', list, { one: [['January Community Day', 13, true]], many: 60 });
  await page.evaluate(() => window.ScoutApp.setState({ feed: { source: 't', fetchedAt: new Date().toISOString(), gbl: [], events: [{ name: 'Next Community Day', type: 'community-day', start: '2099-01-03T14:00:00.000', end: '2099-01-03T17:00:00.000' }] } }));
  await box.click(); await page.waitForTimeout(500);
  t.eq('switched on: the feed event is scheduled', await page.evaluate(() => window.__reminders.at(-1).map(r => r.title)), ['Next Community Day']);
  await page.evaluate(() => { window.ScoutApp.setState({ feed: { source: 't', fetchedAt: new Date().toISOString(), gbl: [], events: [{ name: 'Moved Day', type: 'community-day', start: '2099-02-03T14:00:00.000', end: '2099-02-03T17:00:00.000' }] } }); });
  await page.waitForTimeout(300); await page.evaluate(() => window.ScoutNative.remind());
  t.eq('a new feed reschedules', await page.evaluate(() => window.__reminders.at(-1).map(r => r.title)), ['Moved Day']);
  await box.click(); await page.waitForTimeout(500);
  t.eq('switched off: all removed', await page.evaluate(() => window.__reminders.at(-1)), []);
  t.ok('the list is only sent when it changes', (await page.evaluate(() => window.__reminders.length)) - n <= 4);

  await page.evaluate(() => window.ScoutApp.copyText('cp100&pidgey', 'keep0'));
  await page.waitForTimeout(200);
  t.eq('a search string opens the game', await page.evaluate(() => window.__opened), ['cp100&pidgey']);
  await page.evaluate(() => window.ScoutApp.copyText('cp101', 'search'));
  await page.waitForTimeout(300);
  t.ok('when it does not open, the app says the text is copied', await page.getByText('Copied. Pokémon GO could not be opened', { exact: false }).isVisible());
  await page.evaluate(() => { window.ScoutApp.copyText('a list', 'leftall'); window.ScoutApp.copyText('My tag', 'tagnametsstr'); });
  await card.getByRole('checkbox', { name: 'Open it after copying a search string' }).click();
  await page.evaluate(() => window.ScoutApp.copyText('cp102', 'search'));
  t.eq('not for other copies, not when switched off', await page.evaluate(() => window.__opened.length), 2);

  await page.locator('nav[aria-label=Main] button').filter({ hasText: 'Import' }).first().click();
  await page.locator('[data-screen-capture]').getByRole('button', { name: 'Read screenshots' }).click();
  await page.waitForTimeout(500);
  t.ok('screenshots are read on the phone with the reader data', (await page.evaluate(() => window.__imports === 1 && window.__importData)) && (await page.locator('[data-screen-capture]').innerText()).includes('Read 2 of 2 screenshots'));
  t.eq('app: no page errors', errs, []);
  await ctx.close(); await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
