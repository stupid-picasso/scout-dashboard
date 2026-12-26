#!/usr/bin/env node
/**
 * test_coach.js - the weekly coach on Today: built from the app's own rules, the AI only chooses among their ids, and
 * nothing it makes up gets through. No real Gemini: the request is stubbed.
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
  await s.go('Today').catch(() => {});
  await s.page.waitForTimeout(1500);
  const card = s.page.locator('[data-coach]');
  t.ok('Today has the This week card, asking for a goal first', await card.count() === 1 && /What is your focus/.test(await card.innerText()));
  t.ok('the morning briefing is gone', await s.page.getByRole('button', { name: /Brief me/ }).count() === 0);

  // No key: the rules alone make the list.
  await card.getByRole('button', { name: 'A mix', exact: true }).click();
  await card.getByRole('button', { name: 'Make my week' }).click();
  await s.page.waitForTimeout(1500);
  const rows = card.locator('[data-coach-item]');
  t.ok('without a key: a plan from the app rules', await rows.count() >= 1 && await rows.count() <= 5 && /from the app rules/.test(await card.innerText()), await card.innerText());
  t.ok('each action says where it comes from', (await card.innerText()).split('From:').length - 1 === await rows.count());

  const facts = await s.logic(l => {
    const C = window.ScoutCoach, roster = C.rosterOf(l), snap = C.snapshot(l, roster, l.state), again = C.snapshot(l, roster, l.state);
    const safe = C.safeTransfers(l, roster), ctx = l.keepContext(roster);
    return { ids: snap.candidates.map(x => x.id), again: again.candidates.map(x => x.id), json: JSON.stringify(snap).length,
      owned: snap.candidates.every(x => roster.some(p => p.idx === x.idx)),
      kept: snap.candidates.filter(x => x.kind === 'transfer').filter(x => l.keepReasons(roster.find(p => p.idx === x.idx), ctx).length).length,
      safe: safe.length, key: JSON.stringify(snap).indexOf('AIza') };
  });
  t.ok('the snapshot has stable, unique ids for owned Pokemon', facts.ids.length > 0 && new Set(facts.ids).size === facts.ids.length && JSON.stringify(facts.ids) === JSON.stringify(facts.again) && facts.owned, facts);
  t.eq('no transfer candidate has a reason to keep it', facts.kept, 0);

  // The validator: made-up ids, names and numbers are dropped, never repaired.
  const v = await s.logic(l => {
    const C = window.ScoutCoach, roster = C.rosterOf(l), snap = C.snapshot(l, roster, l.state);
    const c = snap.candidates.find(x => x.kind !== 'transfer'), d = snap.candidates.find(x => x.idx !== c.idx && x.kind !== 'transfer') || c;
    const ctx = { safe: new Set(), names: C.namesOf(roster).concat('zzyzxmon') };
    const good = { id: c.id, pokemon: c.pokemon, action: c.do, why: 'Good value.' };
    const run = a => { const r = C.validate(a, snap, roster, ctx); return [r.items.length, r.dropped]; };
    return { good: run([good]), id: run([{ ...good, id: 'pw:999999' }]), mon: run([{ ...good, pokemon: 'Zzyzxmon' }]),
      named: run([{ ...good, why: 'Better than Zzyzxmon.' }]), number: run([{ ...good, why: 'Gains 987654 CP.' }]),
      release: run([{ ...good, action: 'Transfer ' + c.pokemon }]), twice: run([good, good]), junk: run({ hello: 1 }),
      cost: C.validate([{ ...good, cost: 'free', payoff: 'wins' }], snap, roster, ctx).items[0].cost === c.cost };
  });
  t.eq('a true item passes', v.good, [1, 0]);
  t.eq('a made-up id, a made-up Pokemon, a made-up name in the text', [v.id, v.mon, v.named], [[0, 1], [0, 1], [0, 1]]);
  t.eq('a made-up number, release talk on another kind, a repeat, junk', [v.number, v.release, v.twice, v.junk], [[0, 1], [0, 1], [1, 1], [0, 0]]);
  t.ok('cost and payoff come from the app, not the model', v.cost);

  // Ticks are saved; a row opens the Pokemon.
  await rows.first().locator('input[type=checkbox]').check();
  t.eq('the tick is stored', await s.page.evaluate(() => JSON.parse(localStorage.getItem('scout.coach.v1')).weeks[0].items.filter(x => x.done).length), 1);
  await rows.first().locator('button').click();
  await s.page.waitForTimeout(500);
  t.ok('tapping an action opens its detail sheet', await s.logic(l => !!l.state.detailPoke));
  await s.close();

  // With a key: one call, its answer checked; a second look asks nothing.
  const k = await session({ width: 390, height: 844, feed: false, pinTiers: false });
  let calls = 0, sent = '';
  await k.page.route(/generativelanguage\.googleapis\.com/, async route => {
    const post = route.request().postData() || '';
    let payload = null;
    try { const body = JSON.parse(post); const parts = body.contents[body.contents.length - 1].parts; payload = JSON.parse(parts[parts.length - 1].text); } catch (e) {}
    // Other AI jobs of the app get an empty answer.
    if (!payload || !payload.candidates) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] } }] }) });
    calls++;
    sent = post;
    const c = payload.candidates[payload.candidates.length - 1];
    const answer = [{ id: c.id, action: c.do, pokemon: c.pokemon, why: 'Chosen by the coach.' }, { id: 'pw:999999', action: 'Power up Mewtwo', pokemon: 'Mewtwo', why: 'no' }];
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }) });
  });
  await k.load(path.join(REPO, 'scripts/fixtures/smoke.csv'));
  await k.page.evaluate(() => localStorage.setItem('scout.coach.v1', JSON.stringify({ goal: { focus: 'mix', minutes: 120 }, weeks: [] })));
  await k.set({ geminiKey: 'AIzaQAFAKE000000000000000000000000000000', geminiKeys: ['AIzaQAFAKE000000000000000000000000000000'] });
  await k.go('Today').catch(() => {});
  const kc = k.page.locator('[data-coach]');
  await k.page.waitForFunction(() => /ordered and explained by AI/.test((document.querySelector('[data-coach]') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
  const text = await kc.innerText();
  t.ok('with a key: the checked AI answer leads the list', /ordered and explained by AI/.test(text) && /Chosen by the coach/.test(text) && !/Mewtwo\nno/.test(text), text);
  t.eq('the invented item is counted as dropped', await k.page.evaluate(() => JSON.parse(localStorage.getItem('scout.coach.v1')).weeks[0].dropped), 1);
  t.ok('the key is not in what is sent as data', !/AIzaQAFAKE/.test(sent));
  await k.set({ view: 'roster' });
  await k.go('Today').catch(() => {});
  await k.page.waitForTimeout(1500);
  t.eq('one automatic call a week', calls, 1);
  const chat = await k.logic(l => window.ScoutCoach.chatLine(l));
  t.ok('the chat gets the same facts', /^THIS WEEK/.test(chat) && !/AIza/.test(chat));
  t.eq('no page errors', errors, []);
  await k.close();
  await close();
  t.exit();
})().catch(async e => { console.log(e); await close(); process.exit(1); });
