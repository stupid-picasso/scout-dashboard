#!/usr/bin/env node
/**
 * test_coach_tools.js - the coach tools (event prep, battle review, raid prep, plain-words search, why, trades, stardust, free
 * space): the app's rules make the lists, everything works without a key, and nothing made up gets through. No real Gemini.
 */
const path = require('path');
const { checker, REPO } = require('./lib/testkit');
const { session, close } = require('./qa/qa_lib');
const t = checker();
const feed = { source: 'test', fetchedAt: '2026-12-01T00:00:00Z', gbl: [], events: [{ id: 'cd', name: 'Test Community Day', type: 'community-day',
  start: '2026-12-05T14:00:00.000', end: '2026-12-05T17:00:00.000', spawns: ['Pikachu', 'Caterpie'], bonuses: ['Test bonus'] }] };

(async () => {
  const s = await session({ width: 390, height: 844, feed: false, pinTiers: false });
  const errors = [];
  s.page.on('pageerror', e => errors.push(String(e)));
  await s.load(path.join(REPO, 'scripts/fixtures/smoke.csv'));
  await s.page.waitForFunction(() => !!window.ScoutTools);
  await s.set({ feed });
  const show = async (tab, key) => {
    await s.set({ tab });
    const d = s.page.locator(`[data-tool="${key}"]`);
    await d.waitFor({ timeout: 8000 });
    if (!await d.evaluate(e => e.open)) await d.locator('summary').click();
    await s.page.waitForTimeout(400);
    return d;
  };
  const go = async (d, value) => { await d.locator('input').fill(value); await d.locator('input + button').click(); await s.page.waitForTimeout(600); return d.innerText(); };

  let d = await show('today', 'event');
  let text = await d.innerText();
  t.ok('event prep: the next event, what to catch, evolve and save', /Test Community Day/.test(text) && /Catch/.test(text) && /Evolve/.test(text) && /Save/.test(text) && /Test bonus/.test(text), text);
  d = await show('today', 'dust');
  const spent = await s.logic(l => window.ScoutTools.dustList(l, 200000).reduce((a, x) => a + x.dust, 0));
  t.ok('stardust: never more than was typed', spent > 0 && spent <= 200000 && /of 200,000 stardust/.test(await go(d, '200000')), spent);
  t.eq('nothing fits in 1 stardust', await s.logic(l => window.ScoutTools.dustList(l, 1).length), 0);

  d = await show('pvp', 'team');
  t.ok('battle log: says what to log when there is none', /Save a team of three/.test(await d.innerText()));
  await s.logic(l => {
    const m = l.effectiveRosterForMatch().filter(p => p.cp && p.cp <= 1500).slice(0, 3).map(p => ({ idx: p.idx, name: p.name, cp: p.cp }));
    const e = (r, opp, n) => ({ id: 'e' + n, r, opp, at: '2026-12-01T0' + n + ':00:00Z' });
    l.setState({ savedTeams: [{ id: 't1', name: 'Test team', league: 'great', members: m, wins: 1, losses: 2, log: [e('w', '', 1), e('l', 'azumarill', 2), e('l', 'azumarill', 3)] }] });
  });
  await d.locator('summary').click(); await d.locator('summary').click(); await s.page.waitForTimeout(800);
  text = await d.innerText();
  t.ok('the log: record and who beats the team', /Test team: 1 won, 2 lost/.test(text) && /Azumarill \(2\)/.test(text) && /Simulated/.test(text), text);

  d = await show('raid', 'raid');
  t.ok('raid prep: at most three builds, each a gap', await d.locator('[data-tool-row]').count() <= 3 && /a raid team is 6/.test(await d.innerText()), await d.innerText());

  d = await show('roster', 'search');
  text = await go(d, 'electric over 100');
  t.ok('plain words without a key: the filter used is shown', /Filter used \(the app\): electric · CP 100 or more · 1 found/.test(text) && /Pikachu CP 800/.test(text), text);
  const clean = await s.logic(l => window.ScoutTools.cleanFilter({ names: ['zzz', 'Pikachu'], types: ['cheese', 'Fire'], flags: { shiny: true, hacked: true }, stars: [9, 3], cpMin: 'x', cpMax: 100, evil: 1 }, ['pikachu']));
  t.eq('an AI filter keeps only known fields', clean, { names: ['pikachu'], types: ['fire'], flags: { shiny: 1 }, stars: [3], cpMin: null, cpMax: 100 });

  d = await show('recommend', 'free');
  const free = await s.logic(l => { const safe = window.ScoutTools.freeList(l, 50), ctx = l.keepContext(window.ScoutCoach.rosterOf(l)); return safe.filter(p => l.keepReasons(p, ctx).length).length; });
  t.ok('free space lists only what no rule keeps', free === 0 && /safe to transfer/.test(await go(d, '5')));
  d = await show('keepreview', 'trade');
  t.ok('trade helper opens', /spare|You keep/i.test(await d.innerText()), await d.innerText());
  const kept = await s.logic(l => window.ScoutTools.tradeList(l).filter(x => { const p = window.ScoutCoach.rosterOf(l).find(y => y.idx === x.idx); return p.favorite || p.shiny; }).length);
  t.eq('never a favourite or a shiny', kept, 0);

  const ok = await s.logic(l => {
    const T = window.ScoutTools, r = window.ScoutCoach.rosterOf(l), f = { pokemon: 'Pikachu', cp: 800, reasons: ['Raid attacker role'] };
    return [T.textOk('Pikachu at 800 CP is a raid attacker.', f, r), T.textOk('It has 999 attack.', f, r), T.textOk('Mewtwo is better.', f, r), T.textOk('You can transfer it.', f, r)];
  });
  t.eq('plain words: a made-up number, species or transfer is not shown', ok, [true, false, false, false]);

  await s.set({ tab: 'roster' });
  await s.logic(l => l.openDetail(l.effectiveRosterForMatch()[0]));
  const why = s.page.locator('[data-why]');
  await why.waitFor({ timeout: 8000 });
  await why.getByRole('button', { name: /^Why / }).click();
  t.ok('why: the app\'s own reasons on the verdict', (await why.innerText()).includes('•'), await why.innerText());
  t.eq('no key: nothing asks the AI', await s.page.getByRole('button', { name: /Ask the coach|In plain words/ }).count(), 0);
  await s.close();

  const k = await session({ width: 390, height: 844, feed: false, pinTiers: false });
  k.page.on('pageerror', e => errors.push(String(e)));
  let calls = 0;
  await k.page.route(/generativelanguage\.googleapis\.com/, async route => {
    let payload = null;
    try { const parts = JSON.parse(route.request().postData()).contents[0].parts; payload = JSON.parse(parts[parts.length - 1].text); } catch (e) {}
    const reply = o => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
    if (payload && payload.request) { calls++; return reply({ types: ['electric'], flags: { hacked: true } }); }
    if (payload && payload.task) { calls++; const c = payload.candidates[1]; return reply([{ id: c.id, pokemon: c.pokemon, action: c.do, why: 'Coach reason.' }, { id: 'catch:Mew', pokemon: 'Mew', action: 'Catch Mew', why: 'x' }]); }
    return reply([]);
  });
  await k.load(path.join(REPO, 'scripts/fixtures/smoke.csv'));
  await k.page.waitForFunction(() => !!window.ScoutTools);
  await k.set({ feed, geminiKey: 'AIzaQAFAKE000000000000000000000000000000', geminiKeys: ['AIzaQAFAKE000000000000000000000000000000'], tab: 'today' });
  const e = k.page.locator('[data-tool="event"]');
  await e.locator('summary').click();
  t.eq('opening a tool asks nothing', calls, 0);
  await e.getByRole('button', { name: 'Ask the coach' }).click();
  await k.page.waitForTimeout(1500);
  text = await e.innerText();
  t.ok('on a tap: the checked answer, without the invented one', /Coach reason/.test(text) && !/Catch Mew\b/.test(text) && calls === 1, { calls, text });
  const found = await k.logic(l => window.ScoutTools.search(l, 'my electric ones').then(r => [r.by, r.filter.types, Object.keys(r.filter.flags), r.list.length]));
  t.eq('plain words with a key: the AI filter, cleaned, applied by code', found, ['AI', ['electric'], [], 1]);
  t.eq('no page errors', errors, []);
  await k.close(); await close();
  t.exit();
})().catch(async e => { console.log(e); await close(); process.exit(1); });
