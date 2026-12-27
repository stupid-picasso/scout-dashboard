#!/usr/bin/env node
/**
 * test_ios_cp_hidden.js - a sprite covers digits of the CP for good: the live read works it out from the species and form,
 * HP, Power Up stardust and the digits seen (PokemonMechanics.cpCandidatesFor), and never saves a guess as a fact.
 * The example is from the owner's phone: Alolan Exeggutor, HP 163, 4,500 stardust, CP "2?67".
 */
const path = require('path');
const { checker, REPO, loadMechanics } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker(), m = loadMechanics();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });
const box = (text, x, cy, w) => ({ t: text, x, y: cy - 0.011, w, h: 0.022 });
const status = [line('9:41', 0.14, 0.03, 0.1)];
const normal = m.BASE_STATS[103], alola = m.BASE_STATS_BY_FORM['103_alola'];
const data = { species: { Exeggutor: [normal, alola] }, cpm: Object.values(m.CPM), fast: [], charged: [],
  forms: { Exeggutor: { 'grass/psychic': 'normal', 'dragon/grass': 'alola' } }, alt: { Exeggutor: { base: normal, forms: { alola } } } };
// "CP2" and "67" with the sprite's gap between them.
const split = [box('CP2', 0.33, 0.1, 0.12), box('67', 0.52, 0.1, 0.08)];
const page = (top, extra = []) => [...status, ...top, line('Exeggutor', 0.5, 0.44, 0.4, 0.035), line('163 / 163 HP', 0.5, 0.495, 0.3),
  line('101.5kg', 0.18, 0.56), line('9.8m', 0.82, 0.56), line('GRASS / DRAGON', 0.5, 0.6, 0.4), ...extra];
const dust = [line('POWER UP', 0.25, 0.75), line('4,500', 0.7, 0.75, 0.12)];
const make = () => { const x = createReader(); x.useMechanics(m, null); x.setData(data); return x; };
const feed = (r, lines, n = 3) => { let v; for (let i = 0; i < n; i++) v = r.feed(lines, W, H); return v; };

let r = make(), p = r.parse(page(split, dust), W, H);
t.eq('two boxes with a gap are not CP 267', [p.cp, p.cpSeen], [undefined, '2?67']);
t.eq('nor one line with a gap', r.parse(page([line('CP2 67', 0.5, 0.1)], dust), W, H).cpSeen, '2?67');
t.eq('"CP" and its digits in two boxes are still one CP', r.parse(page([box('CP', 0.4, 0.1, 0.05), box('2167', 0.455, 0.1, 0.14)], dust), W, H).cp, 2167);

let v = feed(r, page(split, dust));
t.eq('several CPs fit: the Pokemon is kept, with the choices', [v.count, r.text().split('\n')[1].split(',').slice(0, 3)], [1, ['Exeggutor', '', '163 / 163']]);
t.eq('the choices come from HP, dust, the Alola form and the digits', v.reads[0].cpChoices, [2167, 2267, 2367]);
t.ok('the window says hidden', /CP\|hidden|CP was hidden/.test(r.panel('reads').join(' ')), r.panel('reads'));
t.eq('seen again: still one', feed(r, page(split, dust), 6).count, 1);

// One candidate: filled, and said to be worked out. Three digits that no CP of this HP and dust is, held by only one that is.
const fits = m.cpCandidatesFor([alola], { hp: 163, dust: 4500 }).cps;
const holds = (cp, s) => { let i = 0; for (const c of String(cp)) if (c === s[i]) i++; return i === s.length; };
const lone = [...Array(900).keys()].map(n => n + 100).find(n => fits.filter(cp => holds(cp, String(n))).length === 1);
const only = fits.filter(cp => holds(cp, String(lone)))[0];
r = make(); v = feed(r, page([line('CP' + lone, 0.5, 0.1)], dust)); v = r.flush();
t.eq('one candidate is filled and marked worked out', [v.reads[0] && v.reads[0].cp, v.reads[0] && v.reads[0].cpFrom], [only, 'solved']);
t.eq('counted once', v.count, 1);

// A real CP seen later wins over the choices.
r = make(); feed(r, page(split, dust)); v = feed(r, page([line('CP2367', 0.5, 0.1)], dust), 3);
t.eq('a whole CP seen later is taken, in the same row', [v.count, v.reads[0].cp, v.reads[0].cpChoices], [1, 2367, undefined]);

// The app: the reader now needs its mechanics in every mode.
const swift = require('fs').readFileSync(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/TextReader.swift'), 'utf8');
t.ok('the background reader always loads pokemon-mechanics.js', /if let url = Bundle\.main\.url\(forResource: "pokemon-mechanics"/.test(swift));

// Saving, the Confirm maybes list and the appraisal, in the real app.
(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ width: 390, height: 844, feed: false, pinTiers: false });
  const errors = [];
  s.page.on('pageerror', e => errors.push(String(e)));
  await s.load(path.join(REPO, 'scripts/fixtures/smoke.csv'));
  await s.page.waitForFunction(() => !!window.ScoutLive);
  const read = { id: 'a', name: 'Exeggutor', cp: 0, cpChoices: [2167, 2267, 2367], hp: '163 / 163', form: 'alola', weight: '101.5kg', height: '9.8m' };
  const other = { ...read, id: 'b', weight: '88kg', height: '8.1m' };
  const rows = () => s.logic(l => l.effectiveRosterForMatch().filter(p => p.name === 'Exeggutor').map(p => ({ cp: p.cp, check: !!p.cpCheck, maybe: p.maybe || [], weight: p.weight, form: p.form })));
  const save = reads => s.logic((l, list) => { const L = window.ScoutLive, plan = L.plan(l, list); L.save(l, plan); return plan.map(e => e.status); }, reads);
  t.eq('two hidden reads of a species are two new rows', await save([read, other]), ['new', 'new']);
  await s.page.waitForTimeout(800);
  let got = await rows();
  t.eq('saved without a CP, waiting for an answer', got.map(x => [x.cp, x.check, x.maybe.includes('cp'), x.form]), [[null, true, true, 'alola'], [null, true, true, 'alola']]);
  t.eq('reading it again adds nothing', await save([read]), ['update']);
  await s.go('Import').catch(() => {});
  await s.page.getByRole('button', { name: 'Confirm maybes', exact: true }).click();
  const pick = s.page.locator('[data-live-maybe] button', { hasText: 'CP 2267' });
  await pick.first().waitFor({ timeout: 5000 }).catch(() => {});
  t.eq('Confirm maybes offers the choices for each', await pick.count(), 2);
  await pick.first().click();
  await s.page.waitForTimeout(800);
  got = await rows();
  t.eq('the pick is saved and that one no longer waits', got.map(x => [x.cp, x.maybe.includes('cp')]).sort(), [[2267, false], [null, true]].sort());

  // The appraisal of the other one: CP hidden there too. HP and IVs leave one of the choices.
  const iv = (() => { for (const L of m.LEVELS) for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let st = 0; st < 16; st++) {
    const cp = m.cpFor(alola, [a, d, st], L); if (cp === 2167 && m.hpFor(alola, st, L) === 163) return [a, d, st]; } })();
  const applied = await s.logic((l, x) => { const L = window.ScoutLive, plan = L.ivPlan(l, [x]); const out = L.ivApply(l, plan); return [plan[0].status, plan[0].settle || null, out.applied + (out.kept || 0)]; },
    { name: 'Exeggutor', cp: 0, cpChoices: [2167, 2267, 2367], hp: 163, weight: '88kg', iv, sure: true });
  await s.page.waitForTimeout(800);
  got = await rows();
  t.ok('the appraisal settles the CP from level and IVs', applied[0] === 'match' && got.some(x => x.weight === '88kg' && x.cp === applied[1] && !x.check), { applied, got });
  t.eq('no page errors', errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.log(e); process.exit(1); });
