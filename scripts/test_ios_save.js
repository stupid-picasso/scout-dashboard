#!/usr/bin/env node
/**
 * test_ios_save.js - screen reads saved to the roster (ScoutLive in pokemon-lazy.js): preview, save, undo, no doubles, the choice when
 * several rows fit, the tag pass, the "maybe" list in Bulk update, and that a "maybe" or a Pokemon without IVs is never offered for
 * transfer or cut. Needs playwright (PW_CHROMIUM to point at a browser).
 */
const { checker, serveRepo } = require('./lib/testkit');
const t = checker();

const R = (id, name, cp, hp, extra) => ({ id, name, cp, hp: hp + ' / ' + hp, weight: '6.00kg', height: '0.30m', fast: 'Tackle', charged: ['Body Slam'], ...extra });

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch (e) { t.exit('SKIP (no playwright)'); return; }
  const o = { args: ['--no-sandbox'] }; if (process.env.PW_CHROMIUM) o.executablePath = process.env.PW_CHROMIUM;
  const br = await chromium.launch(o), srv = await serveRepo();
  const ctx = await br.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.route(/(gstatic\.com|googleapis\.com|firebaseio\.com|firebaseapp\.com|jsdelivr\.net|githubusercontent\.com)/, r => r.abort());
  await page.addInitScript(() => {
    window.__noFirstRun = true;
    const status = window.__status = { available: true, state: 'idle', mode: 'details', read: { reads: [] } };
    const ok = () => Promise.resolve();
    window.__kept = null;
    window.Capacitor = { isNativePlatform: () => true, Plugins: { ScreenCapture: {
      start: ok, stop: ok, status: () => Promise.resolve(status), showWindow: ok, copyReads: ok, copyLog: ok, clearLog: ok, setFlag: ok,
      crop: () => Promise.resolve({ data: '/9j/2wBDAAEBAQE=' }), clearReads: a => { window.__kept = a.keep; return ok(); } } } };
  });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.ScoutApp && window.ScoutLive && window.ScoutApp.mechanics, null, { timeout: 30000 });
  const wait = () => page.waitForTimeout(500);
  const run = (fn, arg) => page.evaluate(fn, arg);
  await run(() => window.ScoutApp.setState({ roster: [], addedPokemon: [], ivOverrides: {}, removedIds: [], importHold: [] }));
  await wait();
  const rows = () => run(() => window.ScoutApp.effectiveRosterForMatch().map(p => ({ idx: p.idx, name: p.name, cp: p.cp, hp: p.hp, form: p.form, shiny: !!p.shiny, background: !!p.background,
    bgSus: !!p.backgroundSuspected, lucky: !!p.lucky, shadow: p.shadowPurified, maybe: p.maybe || [], quickMove: p.quickMove, weight: p.weight, catchDate: p.catchDate, dynamax: !!p.dynamax, maxGuardLevel: p.maxGuardLevel })));

  await page.locator('nav[aria-label=Main] button').filter({ hasText: 'More' }).first().click();
  await page.locator('.flat button').filter({ hasText: 'Settings' }).first().click();
  const card = page.locator('[data-screen-capture]');
  await card.waitFor();
  const reads = [
    R('a', 'Squirtle', 323, 64, { shadow: 'yes', locationCard: 'yes', date: '12/22/2026' }),
    R('b', 'Wooper', 200, 80, { types: 'POISON / GROUND', form: 'paldea', lucky: 'yes', dmax: 'dynamax', maxAttack: 'Max Ooze', maxAttackLevel: '1', guardLevel: '2', spiritLevel: '0' }),
    { id: 'c', name: '', cp: 0, hp: '' }];
  const show = async (list, mode) => { await run(a => { window.__status.read = { reads: a.list }; window.__status.mode = a.mode; window.ScoutCapture.refresh(); }, { list, mode: mode || 'details' }); await wait(); };
  const tap = async name => { await card.getByRole('button', { name, exact: true }).click(); await wait(); };
  await show(reads);
  await tap('Save to roster');
  let text = await card.innerText();
  t.ok('preview: counts before anything is written', text.includes('2 new · 0 updated · 1 unsure · 1 skipped') && (await rows()).length === 0, text);
  await tap('Save');
  let now = await rows();
  t.eq('saved: two new rows', now.map(p => p.name + ' ' + p.cp + ' ' + p.hp), ['Squirtle 323 64', 'Wooper 200 80']);
  const [sq, wo] = now;
  t.eq('saved: what is certain is set', [sq.shadow, sq.catchDate, sq.quickMove, sq.weight, wo.form, wo.lucky, wo.dynamax, wo.maxGuardLevel], ['1', '2026-12-22', 'Tackle', '6.00kg', 'paldea', true, true, 2]);
  t.eq('saved: the guess is a maybe, not the flag', [sq.maybe, sq.background, sq.bgSus, wo.maybe], [['background'], false, false, []]);

  await tap('Undo');
  t.eq('undo takes the save back', await rows(), []);
  await tap('Save to roster'); await tap('Save');
  await tap('Save to roster');
  text = await card.innerText();
  t.ok('the same reads again are updates', text.includes('0 new · 2 updated'), text);
  await tap('Save');
  t.eq('and add no doubles', (await rows()).length, 2);
  await show([{ ...reads[0], cp: 360, hp: '68 / 68' }]);
  await tap('Save to roster');
  t.ok('a powered-up copy of the same size updates', (await card.innerText()).includes('0 new · 1 updated'), await card.innerText());
  await tap('Cancel');

  // Two rows that cannot be told apart: the owner picks.
  await run(() => { const c = window.ScoutApp, a = c.state.addedPokemon; c.setState({ addedPokemon: [...a, { ...a[0], idx: 'twin' }] }); });
  await wait();
  await show([{ ...reads[0], locationCard: '' }, R('d', 'Pidgey', 100, 40)]);
  await tap('Save to roster');
  text = await card.innerText();
  t.ok('several rows fit: it asks', text.includes('1 new · 0 updated · 1 unsure') && text.includes('Which one is Squirtle CP 323?'), text);
  await card.getByRole('combobox', { name: /Which one is Squirtle/ }).selectOption('twin');
  await tap('Save');
  t.eq('only the chosen row is updated, the other read is added', (await rows()).map(p => p.name), ['Squirtle', 'Wooper', 'Squirtle', 'Pidgey']);
  await run(() => window.ScoutApp.setState({ removedIds: ['twin'] }));
  await wait();
  await run(() => { const c = window.ScoutApp; c.setState({ removedIds: ['twin', c.state.addedPokemon.find(p => p.name === 'Pidgey').idx] }); });
  await wait();
  await show([R('d', 'Pidgey', 100, 40)]);
  await tap('Save to roster');
  t.ok('a deleted Pokemon stays deleted', (await card.innerText()).includes('you deleted or transferred it'), await card.innerText());
  await tap('Cancel');

  // Tag pass.
  await show([R('e', 'Wooper', 200, 80), R('f', 'Zubat', 55, 30)], 'tag:shiny');
  await tap('Check the tag pass');
  text = await card.innerText();
  t.ok('tag pass: matched and not found listed', text.includes('1 matched · 0 to choose · 1 not found') && text.includes('Zubat CP 55: not in your roster'), text);
  await tap('Tag as shiny');
  t.eq('tag pass: confirmed shiny, nothing added', (await rows()).map(p => p.name + ':' + p.shiny), ['Squirtle:false', 'Wooper:true']);
  await show([reads[0]]);
  await tap('Clear reads');
  t.eq('clear keeps the pictures still waiting for an answer', await run(() => window.__kept), ['a']);

  // A read never completed (swiped early) is new as a "maybe"; the POWER UP cost is kept with the item.
  await run(() => { window.ScoutApp.setState({ addedPokemon: [], removedIds: [] }); });
  await wait();
  const early = [R('g', 'Zubat', 55, 30, { dust: '2500', partial: undefined })];
  await run(a => { window.__status.read = { reads: a, partial: ['g'] }; window.__status.mode = 'details'; window.ScoutCapture.refresh(); }, early);
  await wait();
  t.eq('the POWER UP cost goes to the import', await run(r => window.ScoutLive.plan(window.ScoutApp, [r])[0].item, early[0]).then(it => Object.values(it).includes(2500)), true);
  await tap('Save to roster'); await tap('Save');
  t.eq('a partly read Pokemon is saved as maybe', (await rows()).map(p => [p.name, p.maybe]), [['Zubat', ['read']]]);
  t.ok('and listed as partly read', (await card.innerText()).includes('partly read'), await card.innerText());

  // Appraisals: matched on name, CP and max HP; the app's own rule checks them; Undo.
  const real = (idx, extra) => ({ idx, name: 'Snorunt', dex: 361, cp: 370, hp: 77, shadowPurified: '0', weight: '12.82kg', height: '0.60m', ivMeasured: false, atkIV: null, defIV: null, staIV: null, great: {}, ultra: {}, little: {}, ...extra });
  const A = (extra) => ({ id: 'iv-1', name: 'Snorunt', cp: 370, hp: 77, weight: '12.82kg', date: '12/23/2026', iv: [15, 11, 12], sure: true, ...extra });
  const appraise = async (ivs, list) => {
    await run(l => window.ScoutApp.setState({ roster: l, addedPokemon: [], ivOverrides: {}, removedIds: [] }), list);
    await wait();
    await run(x => { window.__status.read = { reads: [], ivs: x }; window.__status.mode = 'ivs'; window.ScoutCapture.refresh(); }, ivs);
    await wait();
    await tap('Apply IVs');
  };
  const ivsOf = () => run(() => window.ScoutApp.effectiveRosterForMatch().map(p => [p.idx, p.atkIV, p.defIV, p.staIV, !!p.ivMeasured]));
  await appraise([A(), A({ id: 'iv-2', name: 'Zubat' })], [real('s1'), real('s2', { weight: '9.00kg' })]);
  text = await card.innerText();
  t.ok('preview: the weight picks between twins; unknown listed', text.includes('1 matched · 0 to check · 0 to choose · 1 not found') && (await ivsOf())[0][1] === null, text);
  await tap('Apply');
  t.eq('applied to the right one, as measured', await ivsOf(), [['s1', 15, 11, 12, true], ['s2', null, null, null, false]]);
  await tap('Undo');
  t.eq('undo takes them back', (await ivsOf()).map(x => x[1]), [null, null]);
  await appraise([A({ weight: '' })], [real('s1', { catchDate: '2026-12-01' }), real('s2', { catchDate: '2026-12-23' })]);
  await tap('Apply');
  t.eq('the catch date picks between twins', (await ivsOf()).map(x => x[1]), [null, 15]);
  await appraise([A({ iv: [2, 2, 2] })], [real('s1')]);
  await tap('Apply');
  t.ok('IVs that do not fit CP and HP are not written', (await ivsOf())[0][1] === null && (await card.innerText()).includes('do not fit'), await ivsOf());
  await appraise([A()], [real('s1', { ivDust: 10000, ivDustCp: 370 })]);
  t.ok('a POWER UP cost of another level holds them back', (await card.innerText()).includes('do not fit its POWER UP cost'), await card.innerText());
  await tap('Cancel');
  await appraise([A({ sure: false })], [real('s1')]);
  await tap('Apply');
  t.ok('an unsure read goes to the appraisal pick list, not straight in', await run(() => window.ScoutApp.state.videoImport && window.ScoutApp.state.videoImport.mode === 'appraisal'), await card.innerText());
  await run(() => window.ScoutApp.setState({ videoImport: null }));

  // A "maybe" and a Pokemon without IVs are never offered for transfer or cut, however bad they look.
  const offered = () => run(() => {
    const c = window.ScoutApp, r = c.effectiveRosterForMatch(), keep = c.keepContext(r), low = r.filter(p => p.name === 'Pidgey');
    const out = new Set();
    c.buildTransferBatches().batches.forEach(b => b.pokemon.forEach(p => out.add(p.idx)));
    c.transferCandidates().forEach(x => out.add(x.p.idx));
    c.sqCandidates().forEach(x => out.add(x.p.idx));
    c.cutSafeSummary(r, r.length).show.forEach(x => out.add(x.p.idx));
    return { offered: low.map(p => p.idx).filter(i => out.has(i)), held: low.filter(p => c.keepReasons(p, keep).length).map(p => p.idx) };
  });
  const bad = (idx, cp, extra) => ({ idx, name: 'Pidgey', dex: 16, cp, hp: 40, atkIV: 0, defIV: 0, staIV: 0, ivAvg: 0, ivMeasured: true, lvlMin: 10, lvlMax: 10, shadowPurified: '0', weight: '1.80kg', height: '0.30m',
    great: {}, ultra: {}, little: {}, ...extra });
  const flock = [bad('good', 300, { atkIV: 15, defIV: 15, staIV: 15, ivAvg: 100 }), bad('plain', 100, { atkIV: 1, defIV: 1, staIV: 2, ivAvg: 8.9 }), bad('maybe', 101, { atkIV: 1, defIV: 2, staIV: 1, ivAvg: 8.9, maybe: ['shiny'] }),
    bad('noiv', 102, { atkIV: null, defIV: null, staIV: null, ivAvg: null, ivMeasured: false })];
  await run(list => window.ScoutApp.setState({ roster: list, addedPokemon: [], ivOverrides: {}, removedIds: [], cutTarget: 1 }), flock);
  await wait();
  let got = await offered();
  t.ok('control: a plain 0% copy is offered', got.offered.includes('plain'), got);
  t.ok('a "maybe" is never offered', !got.offered.includes('maybe') && got.held.includes('maybe'), got);
  t.ok('a Pokemon without IVs is never offered', !got.offered.includes('noiv') && got.held.includes('noiv'), got);

  // Bulk update: the list, with the picture, and yes / no for the ticked ones.
  await run(() => { const c = window.ScoutApp; c.patchMons({ plain: { maybe: ['shiny'], liveRead: 'a' } }); c.goToTab('bulk'); });
  const box = page.locator('[data-live-maybe]');
  await box.waitFor();
  await wait();
  t.ok('bulk update lists the maybes with a picture', (await box.innerText()).includes('Maybe shiny (2)') && (await box.locator('img:visible').count()) === 1, await box.innerText());
  await box.getByRole('button', { name: 'Yes, shiny' }).click();
  await wait();
  t.ok('nothing ticked: it says so', (await box.innerText()).includes('Nothing is ticked'), await box.innerText());
  await box.locator('label').filter({ hasText: 'CP 100' }).locator('input').check();
  await box.getByRole('button', { name: 'Yes, shiny' }).click();
  await wait();
  let after = await box.innerText();
  t.ok('the answered one leaves the list at once, and it says what was done', after.includes('Maybe shiny (1)') && !after.includes('CP 100') && after.includes('1 confirmed shiny'), after);
  now = await rows();
  t.eq('yes: the flag is set on the ticked one only', now.filter(p => p.name === 'Pidgey').map(p => [p.idx, p.shiny, p.maybe.length]), [['good', false, 0], ['plain', true, 0], ['maybe', false, 1], ['noiv', false, 0]]);
  await box.getByRole('button', { name: 'Select all' }).click();
  await box.getByRole('button', { name: 'No', exact: true }).click();
  await wait();
  t.eq('no: not shiny, nothing waiting', (await rows()).filter(p => p.shiny || p.maybe.length).map(p => p.idx), ['plain']);
  after = await box.innerText();
  t.ok('nothing left in the list, the undo stays', !after.includes('Maybe shiny (') && after.includes('1 marked not shiny') && after.includes('Undo last answer'), after);
  await box.getByRole('button', { name: 'Undo last answer' }).click();
  await wait();
  t.eq('the answer can be undone', (await rows()).filter(p => p.maybe.length).map(p => p.idx), ['maybe']);
  t.ok('and the list shows it again', (await box.innerText()).includes('Maybe shiny (1)'), await box.innerText());

  // The caught box's heading sets "How it was caught".
  await run(() => window.ScoutApp.setState({ roster: [], addedPokemon: [], ivOverrides: {}, removedIds: [] }));
  await wait();
  const how = async extra => run(([r, feed]) => {
    const c = window.ScoutApp, e = window.ScoutLive.plan(c, [r]);
    return new Promise(done => c.setState({ feed }, () => {
      const out = window.ScoutLive.save(c, window.ScoutLive.plan(c, [r]));
      setTimeout(() => { const p = c.effectiveRosterForMatch().find(x => x.cp === r.cp); const got = p && p.caughtHow || ''; out.undo(); setTimeout(() => done(got), 100); }, 200);
    }));
  }, [R('h', 'Pidgey', 100, 40, extra), { events: [{ name: 'GO Battle Day: Test', start: '2026-12-10T10:00:00', end: '2026-12-10T22:00:00' }] }]);
  const cases = [['CAUGHT AT A MAX BATTLE', 'maxBattle'], ['REMOTELY CAUGHT AT A MEGA RAID', 'floor10'], ['HATCHED', 'floor10'], ['CAUGHT ON A FIELD RESEARCH TASK', 'floor10'],
    ['CAUGHT IN THE WILD', 'wild'], ['CAUGHT IN THE GBL HOLIDAY CUP: GREAT LEAGUE EDITION', 'gblReward'], ['CAUGHT THROUGH A GO PASS', ''], ['RECEIVED', ''], ['SOMETHING NEW', '']];
  for (const [caught, want] of cases) t.eq('how caught: ' + caught, await how({ caught, date: '12/22/2026' }), want);
  t.eq('a GBL reward on a GO Battle Day has no floor', await how({ caught: 'CAUGHT IN THE GBL', date: '12/10/2026' }), '');
  t.eq('a GBL reward with no date: unknown', await how({ caught: 'CAUGHT IN THE GBL' }), '');
  t.eq('received in a trade: unknown', await how({ caught: 'HATCHED', traded: 'yes', date: '12/22/2026' }), '');

  const floors = await run(() => {
    const c = window.ScoutApp, f = o => c.originFloorOf(o), rec = { name: 'Pidgey', dex: 16 };
    const item = { cp: 0, hp: 0, atkIV: 10, defIV: 10, staIV: 10, ivCandidateSets: [[10, 9, 11], [10, 9, 11], [10, 9, 11]] };
    const solve = c.mechanics.solveIVs, base = c.baseStatCandidates(rec)[0].base, one = solve(base, c.mechanics.cpFor(base, [9, 10, 10], 20), c.mechanics.hpFor(base, 10, 20));
    Object.assign(item, { cp: c.mechanics.cpFor(base, [9, 10, 10], 20), hp: c.mechanics.hpFor(base, 10, 20) });
    return {
      floors: [f({ caughtHow: 'maxBattle' }), f({ caughtHow: 'gblReward' }), f({ caughtHow: 'floor10', shadowPurified: '1' }), f({ caughtHow: 'floor10', shadowPurified: '2' }),
        f({ caughtHow: 'maxBattle', shadowPurified: '0' }), f({ caughtHow: 'wild', shadowPurified: '2' }), f({ shadowPurified: '2' }), f({ shadowPurified: '1' })],
      pruned: c.unsureSpreadChoices({ ...rec, caughtHow: 'floor10' }, item).map(x => x.spread[0]),
      open: c.unsureSpreadChoices(rec, item).map(x => x.spread[0])
    };
  });
  t.eq('floors: max battle, GBL, shadow raid 6, purified +2', floors.floors, [10, 10, 6, 8, 10, 2, 2, 0]);
  t.ok('unsure picks respect the floor and are never pruned to nothing', floors.open.includes(9) && floors.pruned.length > 0 && (floors.pruned.every(a => a >= 10) || floors.pruned.length === floors.open.length), floors);

  // A Shadow without IVs has no rank: the verdict does not say 0%. The "How it was caught" list has every choice.
  await run(() => window.ScoutApp.setState({ roster: [], addedPokemon: [{ idx: 's', name: 'Tornadus', dex: 641, cp: 1845, hp: 120, shadowPurified: '1' }, { idx: 's2', name: 'Tornadus', dex: 641, cp: 1800, hp: 119 }] }));
  await wait();
  const chip = await run(() => { const c = window.ScoutApp, p = c.effectiveRosterForMatch().find(x => x.idx === 's'); c.openDetail(p); return c.verdictFor(p); });
  t.ok('no IVs: no 0% rank', !/\b0(\.0)?% rank/.test(JSON.stringify(chip)), chip);
  await wait();
  t.eq('the choices are listed', await page.locator('select[aria-label="How it was caught"] option').allInnerTexts(),
    ['How caught: unknown', 'Wild', 'Wild, weather boosted', 'Hatched, raid or research', 'Max Battle', 'GBL reward', 'Trade, Good Friends', 'Trade, Great Friends', 'Trade, Ultra Friends', 'Trade, Best Friends']);
  await page.keyboard.press('Escape');
  await run(() => window.ScoutApp.closeDetail && window.ScoutApp.closeDetail());
  await wait();
  // Bulk update, "Read live": the tiles of an in-game search are matched, asked about where two fit, marked and undone.
  await run(() => window.ScoutApp.setState({ roster: [], ivOverrides: {}, removedIds: [], addedPokemon: [
    { idx: 'a', name: 'Sneasel', dex: 215, cp: 862, hp: 70 }, { idx: 'b', name: 'Sneasel', dex: 215, cp: 1169, hp: 90 }, { idx: 'c', name: 'Sneasel', dex: 215, cp: 1169, hp: 91 }], costumeFlag: 'shadow', costumePending: null }));
  await run(() => window.ScoutApp.goToTab('bulk'));
  const live = page.locator('[data-grid-live]');
  await live.waitFor();
  t.eq('all six flags', await page.locator('button[aria-pressed]').filter({ hasText: /^(Costume|Background|Shiny|Shadow|Purified|Lucky)$/ }).count(), 6);
  t.ok('screenshots and recording are still there', (await page.locator('input[aria-label="Search results recording"]').count()) === 1 && (await page.locator('input[aria-label="Shadow search screenshots"]').count()) === 1);
  await run(() => { window.__status.mode = 'grid'; window.__status.read = { tiles: [{ name: 'Sneasel', cp: 862, n: 1 }, { name: 'Sneasel', cp: 1169, n: 1 }, { name: 'Zubat', cp: 55, n: 1 }] }; });
  await live.getByRole('button', { name: 'Stop and match' }).click();
  await wait();
  const pend = () => run(() => window.ScoutApp.state.costumePending);
  t.eq('matched one, one not found, the twins left to the owner', [(await pend()).idxs, (await pend()).unmatched, await live.locator('input[type=checkbox]').count()], [['a'], ['Zubat 55'], 2]);
  await live.locator('label').filter({ hasText: 'HP 91' }).locator('input').check();
  await wait();
  await page.getByRole('button', { name: 'MARK 2 AS SHADOW' }).click();
  await wait();
  const sh = () => run(() => window.ScoutApp.effectiveRosterForMatch().filter(p => p.shadowPurified === '1').map(p => p.idx).sort());
  t.eq('marked the sure one and the chosen twin', await sh(), ['a', 'c']);
  await page.getByRole('button', { name: /^undo$/i }).first().click();
  await wait();
  t.eq('and undone', await sh(), []);
  t.eq('the other flags patch', await run(() => ['lucky', 'purified'].map(f => window.ScoutApp.flagPatch(f))), [{ lucky: true }, { shadowPurified: '2', shadowPurifiedOwner: true }]);
  // A read that proved there is no Dynamax badge: this Sableye no longer shows "Dynamax?".
  const tagOf = () => run(() => { const c = window.ScoutApp, p = c.effectiveRosterForMatch().find(q => q.name === 'Sableye'); return p && c.maxTagFor(p); });
  await run(() => { const c = window.ScoutApp; window.ScoutLive.save(c, window.ScoutLive.plan(c, [{ name: 'Sableye', cp: 829, hp: '90 / 90', noDmax: 'yes' }])); });
  await wait();
  t.eq('no badge read: no Dynamax chip', await tagOf(), '');
  await run(() => { const c = window.ScoutApp; window.ScoutLive.save(c, window.ScoutLive.plan(c, [{ name: 'Sableye', cp: 700, hp: '80 / 80', candy: '156', fast: 'Shadow Claw', caught: 'HATCHED', maybeShiny: 'yes' }])); });
  await wait();
  t.eq('a page read to the end with nothing about Max: no chip either; sparkles make a maybe-shiny', await run(() => { const c = window.ScoutApp, p = c.effectiveRosterForMatch().find(q => q.name === 'Sableye' && q.cp === 700); return [c.maxTagFor(p), !!p.shiny, p.maybe]; }), ['', false, ['shiny']]);
  t.eq('no page errors', errs, []);
  await br.close(); srv.close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
