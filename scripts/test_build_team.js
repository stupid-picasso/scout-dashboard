#!/usr/bin/env node
/**
 * test_build_team.js - Build your own squad: locked picks in pvpTeamFor, the slots and picker, roles/grid/save for the picks.
 *   Part 1 runs methods extracted from Scout Dashboard.dc.html; part 2 runs the real page (Chromium).
 *     node scripts/test_build_team.js     (BUILD_SRC / SCOUT_INDEX=<path> run it against another copy; each part must fail on the old one)
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.BUILD_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();

function method(name) {
  const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}

// 1. Locked picks. Skarmory is unranked and unmeasured, so the automatic squad never takes it.
{
  const SPECIES = ['Dialga', 'Metagross', 'Snorlax', 'Togekiss', 'Skarmory'];
  const ctx = { mechanics: m, state: {}, _rmemo: (tag, o, k, fn) => fn() };
  ['keepRules', 'teamQualityRules', 'pvpTeamFor', 'pvpSimRows', 'pvpSimCover', 'pvpSimThreats'].forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  const roster = SPECIES.map(name => ({ idx: name, name, dex: m.resolveDexByName(name), cp: 3000 }));
  Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: p => p.name === 'Skarmory', isShadow: () => false, inBand: () => true,
    pvpFormName: p => p.name, copyGradeFor: () => null, typesOf: () => [], squadTypeShare: () => ({ penalty: 0, line: '' }), squadMoveCoverage: () => ({ penalty: 0, line: '' }),
    pvpSimRows: () => null, pvpSimMu: () => null,
    pvpAssess: p => p.name === 'Skarmory' ? null : { rank: 99, tier: 'S', tierRank: 0, tierScore: { Dialga: 99, Metagross: 98, Snorlax: 97, Togekiss: 60 }[p.name], movesOk: true, wanted: [] }
  });
  const names = opts => { const r = ctx.pvpTeamFor('master', null, null, opts); return r ? r.members.map(c => c.p.name).sort() : null; };
  t.eq('1 no locked pick: the best three, as before', names(), ['Dialga', 'Metagross', 'Snorlax']);
  t.eq('1 one locked pick stays in and the rest is filled', names({ locked: ['Togekiss'] }), ['Dialga', 'Metagross', 'Togekiss']);
  t.eq('1 two locked picks', names({ locked: ['Togekiss', 'Skarmory'] }), ['Dialga', 'Skarmory', 'Togekiss']);
  t.eq('1 three locked picks are the team', names({ locked: ['Snorlax', 'Skarmory', 'Togekiss'] }), ['Skarmory', 'Snorlax', 'Togekiss']);
}

// 2. The real page.
(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(ROOT, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false });
  await s.load(path.join(ROOT, 'scripts', 'fixtures', 'qa_roster.csv'));
  const wait = () => s.page.waitForTimeout(500);
  await s.set({ tab: 'pvp', league: 'great', pvpView: 'teams' }); await wait();
  const open = s.page.getByRole('button', { name: 'BUILD YOUR OWN' });
  t.eq('2 a Build button by Save', await open.count(), 1);
  if (await open.count() !== 1) { await close(); t.exit(); return; }
  await open.click(); await wait();
  const view = () => s.page.evaluate(() => ({
    slots: [...document.querySelectorAll('[data-build-slot] > span')].map(e => e.innerText),
    picks: [...document.querySelectorAll('[data-build-pick] > span:first-child')].map(e => e.innerText),
    card: (document.querySelector('[data-squad-card]') || {}).innerText || '',
    small: [...document.querySelectorAll('[data-build] button, [data-build] input')].filter(b => b.getBoundingClientRect().height < 44).length,
    over: document.documentElement.scrollWidth > innerWidth
  }));
  let v = await view();
  t.ok('2 three empty slots, a picker, no squad card yet', String(v.slots) === 'Empty,Empty,Empty' && v.picks.length > 3 && !v.card, v);
  t.ok('2 44px targets, no sideways scroll', !v.small && !v.over, v);
  const input = s.page.locator('[data-build] input');
  const pick = async i => { await s.page.locator('[data-build-pick]').nth(i).click(); await wait(); };
  const species = label => label.split(' \u00b7 ')[0];
  // The last pickable row is one the automatic squad would not take.
  const auto = await s.logic(l => l.pvpTeamFor('great').members.map(c => c.p.name));
  const odd = v.picks.map(species).reverse().find(n => !auto.includes(n));
  await input.pressSequentially(odd.split(' (')[0].toLowerCase()); await wait();
  t.ok('2 typing searches and keeps focus', await s.page.evaluate(() => !!document.activeElement && !!document.activeElement.value) && (await view()).picks.every(x => x.toLowerCase().includes(odd.split(' (')[0].toLowerCase())), await view());
  await pick(0);
  v = await view();
  t.ok('2 the pick fills a slot and its species leaves the list', species(v.slots[0]) === odd && !v.picks.map(species).includes(odd), v);
  await s.page.getByRole('button', { name: 'Fill the rest' }).click(); await wait();
  v = await view();
  t.ok('2 Fill the rest keeps the pick', v.slots.map(species).includes(odd) && !v.slots.includes('Empty') && /YOUR TEAM/.test(v.card), v);
  const members = () => s.logic(l => l.renderVals().pvpTeam.members.map(x => x.displayName).sort());
  const first = await members();
  t.ok('2 roles, shields grid and threats for the picks', /LEAD/.test(v.card) && /SAFE SWAP/.test(v.card) && /CLOSER/.test(v.card) && /Opponent/.test(v.card) && /Shared weaknesses/.test(v.card), v.card);
  // Swap one pick by hand: the card (and its memo) follows the locked picks.
  await s.page.locator('[data-build-slot] button').nth(2).click(); await wait();
  v = await view();
  const dropped = first.find(n => !v.slots.map(species).includes(n));
  const next = v.picks.map(species).findIndex(n => !first.includes(n));
  const added = species(v.picks[next]);
  await pick(next);
  const second = await members();
  t.ok('2 a different third pick gives a different team', second.includes(added) && !second.includes(dropped) && String(second) !== String(first), [first, second, added]);
  await s.page.getByRole('button', { name: 'SAVE THIS TEAM' }).click(); await wait();
  t.eq('2 Save keeps these three', await s.logic(l => l.state.savedTeams.map(x => x.members.map(y => y.name).sort())), [second.map(n => n.split(' (')[0]).sort()]);
  await s.set({ league: 'ultra' }); await wait();
  t.ok('2 another league has its own squad, not the picks', await s.page.evaluate(() => !document.querySelector('[data-build]')));
  await s.set({ league: 'great' }); await wait();
  await s.page.getByRole('button', { name: 'Close', exact: true }).click(); await wait();
  v = await view();
  t.ok('2 Close brings the automatic squad back', !v.slots.length && /BEST GREAT LEAGUE TEAM/.test(v.card), v.card.slice(0, 80));
  t.ok('2 no page errors', !(s.errors || []).length, s.errors);
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
