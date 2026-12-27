#!/usr/bin/env node
/**
 * test_ios_capture.js - the live screen reading card of the iOS app (the text parser itself: test_ios_reader.js).
 * The card exists only inside the Capacitor shell with the ScreenCapture plugin; the browser app is unchanged. Video import stays.
 * Also pins what the cloud iOS build needs. Needs playwright for the page part (PW_CHROMIUM to point at a browser).
 */
const fs = require('fs'), path = require('path');
const { checker, serveRepo, REPO } = require('./lib/testkit');
const t = checker();
const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');

const wf = read('.github/workflows/ios-build.yml');
t.ok('built on the Xcode 27 runner', /runs-on: xcode-27\b/.test(wf));
t.ok('installs the plugin from the repo', wf.includes('npm i ../native/screen-capture'));
t.ok('sets the screen capture usage text and background mode', wf.includes('NSScreenCaptureUsageDescription') && wf.includes('["screen-capture","audio"]'));
t.ok('keeps the bundle id and name', wf.includes('"appId": "com.stupidpicasso.professor"') && wf.includes('"appName": "Professor"'));
t.ok('no entitlements file, no microphone', !/entitlements|NSMicrophoneUsageDescription/i.test(wf));
t.ok('the card ships in pokemon-lazy.js', read('pokemon-lazy.js').includes('data-screen-capture'));

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP page part (no playwright); ' + t.n + ' checks, ' + t.fail + ' failed'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const open = async native => {
    const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(String(e)));
    await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
    await page.addInitScript(n => {
      window.__noFirstRun = true;   // as the QA harness does
      if (!n) return;
      window.__calls = [];
      const say = (name, a) => { window.__calls.push(a ? name + ':' + a.mode : name); if (a) window.__data = a.data; };
      const status = { available: true, state: 'capturing', mode: 'ivs', frames: 7, backgroundFrames: 3, width: 1206, height: 2622, fps: 5, thumbnail: '', log: 'first frame', pip: 'on',
        read: { name: 'Cramorant', cp: 1191, hp: '109 / 109', moves: 'Peck / Hydro Pump', movesDone: true, caught: '', caughtDone: false, done: false, count: 1,
          reads: [{ id: 'r1', name: 'Cramorant', cp: 1191, hp: '109 / 109', weight: '20.69kg', height: '0.87m', fast: 'Peck', charged: ['Hydro Pump'], locationCard: 'yes' }] } };
      window.__status = status;
      window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: {
        start: a => { say('start', a); return Promise.resolve(); }, stop: () => { say('stop'); return Promise.resolve(); },
        status: () => Promise.resolve(status), clearReads: () => { say('clearReads'); return Promise.resolve(); },
        crop: () => Promise.resolve({ data: '/9j/2wBDAAEBAQE=' }),
        setFlag: a => { window.__calls.push('flag:' + a.id + ':' + a.flag + ':' + a.value); const x = status.read.reads.find(r => r.id === a.id); if (a.value) x[a.flag] = a.value; else delete x[a.flag]; return Promise.resolve(); }, copyLog: () => { say('copyLog'); return Promise.resolve(); },
        showWindow: () => { say('showWindow'); return Promise.resolve(); }, setDing: a => { window.__calls.push('ding:' + a.on); status.ding = a.on; return Promise.resolve(); }, copyReads: () => { say('copyReads'); return Promise.resolve(); }, clearLog: () => Promise.resolve() } } };
    }, native);
    await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
    await page.waitForSelector('nav[aria-label=Main] button', { timeout: 30000 });
    await page.waitForFunction(() => !!window.PokemonLazy, null, { timeout: 30000 });
    await page.locator('nav[aria-label=Main] button').filter({ hasText: 'Import' }).first().click();
    await page.waitForSelector('[data-scan-slot]', { state: 'attached' });
    await page.waitForTimeout(800);
    return { page, ctx, errs };
  };

  const web = await open(false);
  t.eq('browser: no capture card', await web.page.locator('[data-screen-capture]').count(), 0);
  await web.page.locator('.seg button').filter({ hasText: 'Photos and video' }).click(); await web.page.waitForTimeout(500);
  t.ok('browser: screen recording import is there', await web.page.getByText('Import screen recording', { exact: false }).isVisible());
  t.eq('browser: no page errors', web.errs, []);
  await web.ctx.close();

  const app = await open(true), card = app.page.locator('[data-screen-capture]');
  t.eq('app: one capture card', await card.count(), 1);
  t.ok('app: the card is visible', await card.isVisible());
  await app.page.locator('.seg button').filter({ hasText: 'Photos and video' }).click(); await app.page.waitForTimeout(500);
  t.ok('app: screen recording import stays', await app.page.getByText('Import screen recording', { exact: false }).isVisible());
  await app.page.locator('.seg button').filter({ hasText: 'Scan screen' }).click(); await card.waitFor();
  for (const name of ['Read details', 'Read IVs', 'Stop', 'Show window', 'Copy reads', 'Copy log']) await card.getByRole('button', { name, exact: true }).click();
  t.eq('app: the buttons call the plugin', await app.page.evaluate(() => window.__calls), ['start:details', 'start:ivs', 'stop', 'showWindow', 'copyReads', 'copyLog']);
  const dingBox = card.getByRole('checkbox', { name: 'Ding when a Pokemon is fully read' });
  const wasOn = await dingBox.isChecked();
  await dingBox.click();
  t.eq('app: the ding switch starts on and can be turned off', [wasOn, await dingBox.isChecked(), await app.page.evaluate(() => window.__calls.at(-1))], [true, false, 'ding:false']);
  // The data the card hands to the native reader works in the reader.
  const reader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'))();
  const data = JSON.parse(await app.page.evaluate(() => window.__data));
  reader.setData(data);
  // "Keep or transfer" also sends what only the app knows: the IV bar, the evolutions, the roster's best copies.
  await card.getByRole('button', { name: 'Keep or transfer', exact: true }).click();
  const keep = JSON.parse(await app.page.evaluate(() => window.__data)).keep;
  t.eq('app: the keep data', [keep.line, keep.sizes, keep.maxLevel > 39, (keep.evolves.Snorunt || []).sort(), keep.special.Tornadus, keep.special.Mew, keep.special.Snorunt],
    [41, 'extreme', true, ['Froslass', 'Glalie'], 'legendary', 'mythical', undefined]);
  t.ok('app: what the keep check holds, from the app\'s own rules', (keep.elite.Zubat || []).includes('sludge bomb'), keep.elite.Zubat);
  t.ok('app: form collectors and raid attackers are held', keep.holds.Unown === 'form collector species' && Object.values(keep.holds).includes('could be a raid attacker for you') && Object.keys(keep.elite).length > 100, [keep.holds.Unown, Object.keys(keep.holds).length, Object.keys(keep.elite).length]);
  // Every row of the game's evolution tables: the target, and what it goes on to, is checked for the source.
  const gap = await app.page.evaluate(evolves => {
    const m = window.PokemonMechanics, dex = n => m.resolveDexByName(String(n).split('|')[0]), of = {}, missing = [];
    Object.entries(evolves).forEach(([k, v]) => { of[dex(k)] = v.map(dex); });
    const rows = [...Object.entries(m.REAL_EVOLUTION_TABLE).map(([k, r]) => [k, r.to]), ...Object.entries(m.EVOLUTION_BRANCHES).flatMap(([k, v]) => v.map(r => [k, r.to]))];
    rows.forEach(([from, to]) => { const x = dex(from), y = dex(to); if (x == null || y == null || x === y) { if (x == null || y == null) missing.push('unknown ' + from + '>' + to); return; }
      [y, ...(of[y] || [])].forEach(d => { if (!(of[x] || []).includes(d)) missing.push(from + '>' + d); }); });
    return { rows: rows.length, missing };
  }, keep.evolves);
  t.eq('app: every evolution stage, branch and regional form is followed', [gap.rows > 400, gap.missing], [true, []]);
  t.eq('app: the chains', ['Eevee', 'Zigzagoon', 'Ralts', 'Pichu', 'Zubat'].map(n => (keep.evolves[n] || []).slice().sort().join(' ')),
    ['Espeon Flareon Glaceon Jolteon Leafeon Sylveon Umbreon Vaporeon', 'Linoone Obstagoon', 'Gallade Gardevoir Kirlia', 'Pikachu Raichu', 'Crobat Golbat']);
  t.eq('app: Little Cup takes the first stage only', ['Zubat', 'Azurill', 'Golbat', 'Crobat', 'Marill', 'Azumarill'].map(n => !!keep.little[n]), [true, true, false, false, false, false]);
  t.ok('app: Master species are sent', keep.master.Dialga === true && !keep.master.Zubat, Object.keys(keep.master).length);
  // Shadow raid attackers are the app's own raid role, against the roster's attackers: here one perfect Machamp.
  await app.page.evaluate(() => { const c = window.ScoutApp; window.__roster = c.effectiveRosterForMatch;
    c.effectiveRosterForMatch = () => [{ idx: 'm', name: 'Machamp', dex: 68, cp: 3000, hp: 160, atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100, ivMeasured: true, quickMove: 'Counter', chargeMove: 'Dynamic Punch', shadowPurified: '0', great: {}, ultra: {}, little: {} }]; });
  await card.getByRole('button', { name: 'Keep or transfer', exact: true }).click();
  const armed = JSON.parse(await app.page.evaluate(() => window.__data)).keep;
  await app.page.evaluate(() => { window.ScoutApp.effectiveRosterForMatch = window.__roster; });
  t.eq('app: a shadow Machop evolves into a raid attacker, a Magikarp does not', [armed.raid.Machop, armed.raid.Magikarp], [true, undefined]);
  t.eq('app: with no attackers in the roster nothing is kept for the raid role', Object.keys(keep.raid).length, 0);
  // The new keep rules: off until applied from the preview, which lists what flips; applying and going back change the app's own verdict.
  await app.page.evaluate(() => { const c = window.ScoutApp; window.__roster = c.effectiveRosterForMatch;
    const mon = (idx, name, dex, iv, more) => ({ idx, name, dex, cp: 10, hp: '10', atkIV: iv[0], defIV: iv[1], staIV: iv[2], ivAvg: (iv[0] + iv[1] + iv[2]) / 45 * 100, ivMeasured: true, lvlMin: 1, lvlMax: 1, shadowPurified: '0', great: {}, ultra: {}, little: {}, ...more });
    // Two Lickilicky at 41 and 45 of 45 beside a stronger Normal attacker; a shadow one at 80%+.
    const rank = { great: { rankPct: 50 }, ultra: { rankPct: 50 }, little: { rankPct: null } };
    const rows = [mon('a', 'Lickilicky', 463, [15, 15, 15], rank), mon('b', 'Lickilicky', 463, [14, 14, 13], rank), mon('g', 'Lickilicky', 463, [0, 15, 15], rank), mon('k', 'Slaking', 289, [15, 15, 15], { ...rank, quickMove: 'Yawn', chargeMove: 'Hyper Beam' }),
      mon('s', 'Lickilicky', 463, [12, 13, 12], { ...rank, shadowPurified: '1' })];
    window.__rows = rows; c.effectiveRosterForMatch = () => rows; });
  const reasons = () => app.page.evaluate(() => { const c = window.ScoutApp, x = c.keepContext(window.__rows, true); return window.__rows.map(p => c.keepReasons(p, x).slice()); });
  const before = await reasons();
  const flips = await app.page.evaluate(() => { const f = window.ScoutKeep.preview(window.ScoutApp); return { total: f.total, toTransfer: f.toTransfer.map(r => r.p.idx), toKeep: f.toKeep.map(r => r.p.idx) }; });
  t.eq('app: the preview changes nothing', [await reasons(), await app.page.evaluate(() => window.ScoutKeep.on())], [before, false]);
  await card.getByRole('button', { name: 'Preview new keep rules' }).click();
  const shown = await card.innerText();
  t.ok('app: the preview screen counts the flips and offers Apply or Not now', shown.includes(flips.total + ' Pokemon checked: ' + flips.toTransfer.length + ' go from Keep to Transfer, ' + flips.toKeep.length + ' from Transfer to Keep.') && shown.includes('Apply new rules') && shown.includes('Not now'), shown);
  await card.getByRole('button', { name: 'Apply new rules' }).click();
  await app.page.waitForTimeout(200);
  const after = await reasons();
  t.ok('app: a 41 of 45 copy held only for its 90% is listed Keep to Transfer', flips.toTransfer.includes('b'), [before, after, flips]);
  const flipped = before.map((r, i) => !!r.length !== !!after[i].length);
  t.eq('app: applied, the verdicts flip exactly as previewed', flipped.map((v, i) => v ? 'abgks'[i] : '').join(''), [...flips.toTransfer, ...flips.toKeep].sort().join(''));
  t.ok('app: applied, 43 of 45 is a reason of its own and 41 is not', after[0].some(x => x.includes('43 or more of 45')) && !after.flat().some(x => /^IV 9[01]%/.test(x)) && !after[4].includes('Shadow with good IVs'), after);
  await card.getByRole('button', { name: 'Keep or transfer', exact: true }).click();
  t.eq('app: applied, the live screen gets 43', JSON.parse(await app.page.evaluate(() => window.__data)).keep.line, 43);
  await card.getByRole('button', { name: 'Go back to the current rules' }).click();
  await app.page.waitForTimeout(200);
  t.eq('app: going back gives today\'s verdicts', await reasons(), before);
  await app.page.evaluate(() => { window.ScoutApp.effectiveRosterForMatch = window.__roster; });
  t.ok('app: best copies are IV sums', Object.values(keep.best).every(n => n >= 0 && n <= 45), keep.best);
  t.ok('app: species, multipliers and moves are sent', data.cpm.length > 90 && data.fast.includes('astonish') && data.charged.includes('disarming voice') && !data.charged.includes('weather bonus'), data.cpm.length);
  t.eq('app: the CPs the phone cut off are impossible, hundreds are not', [reader.possibleCp('Swablu', 84, 44), reader.possibleCp('Karrablast', 81, 56), reader.possibleCp('Swablu', 84, 440), reader.possibleCp('My 98er', 84, 44)], [false, false, true, null]);
  t.eq('app: the types line tells the Paldean Wooper', (data.forms.Wooper || {})['ground/poison'], 'paldea');
  const text = await card.innerText();
  t.ok('app: counters and log are shown', /frames 7 · while in background 3 · size 1206x2622 · 5 fps/.test(text) && text.includes('first frame'), text);
  await app.page.evaluate(() => { window.__status.mode = 'details'; window.ScoutCapture.refresh(); });
  await app.page.waitForTimeout(300);
  const reading = await card.innerText();
  t.ok('app: the current read with ticks and missing marks', reading.includes('✔ Name Cramorant') && reading.includes('✔ Moves Peck / Hydro Pump') && reading.includes('☐ Caught'), reading);
  t.eq('app: no list while capturing', await card.locator('li').count(), 0);
  await app.page.evaluate(() => { window.__status.state = 'idle'; window.ScoutCapture.refresh(); });
  await app.page.waitForTimeout(300);
  const item = card.locator('li');
  t.eq('app: the reads are listed after Stop', await item.locator('div').first().innerText(), 'Cramorant · CP 1191 · HP 109 / 109 · 20.69kg · 0.87m · Peck · Hydro Pump');
  t.eq('app: each read has its picture', await item.locator('img').count(), 1);
  t.ok('app: the guess is asked about, the others wait under Set flags', (await item.innerText()).includes('maybe special background') && !(await item.getByText('shiny', { exact: true }).isVisible()), await item.innerText());
  await item.getByRole('button', { name: 'special background No for Cramorant CP 1191' }).click();
  await app.page.waitForTimeout(400);
  await item.locator('summary').click();
  await item.getByRole('button', { name: 'shiny Yes for Cramorant CP 1191' }).click();
  await app.page.waitForTimeout(400);
  const answered = await item.innerText();
  t.ok('app: the answers are shown and Set flags stays open', answered.includes('special background: no') && answered.includes('shiny: yes') && !answered.includes('maybe'), answered);
  t.eq('app: the answers go to the reader', await app.page.evaluate(() => window.__calls.filter(c => c.startsWith('flag'))), ['flag:r1:background:no', 'flag:r1:shiny:yes']);
  await card.getByRole('button', { name: 'Clear reads', exact: true }).click();
  t.ok('app: Clear reads calls the plugin', await app.page.evaluate(() => window.__calls.includes('clearReads')));
  await app.page.locator('nav[aria-label=Main] button').filter({ hasText: 'Today' }).first().click();
  await app.page.waitForTimeout(500);
  t.eq('app: the card is not on other screens', await card.evaluateAll(a => a.filter(e => e.offsetParent).length), 0);
  t.eq('app: no page errors', app.errs, []);
  await app.ctx.close(); await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
