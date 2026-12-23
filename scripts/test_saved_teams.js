#!/usr/bin/env node
/**
 * test_saved_teams.js - MY TEAMS: tappable members, rename, a battle log with the opponent's lead, and a shields test.
 *   Part 1 runs methods extracted from Scout Dashboard.dc.html; part 2 runs the real page (Chromium).
 *     node scripts/test_saved_teams.js     (TEAMS_SRC / SCOUT_INDEX=<path> run it against another copy; each part must fail on the old one)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.TEAMS_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();

function method(name) {
  const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
function ctxOf(teams) {
  const ctx = { state: { savedTeams: teams }, undo: [], haptic() {} };
  ctx.setState = p => Object.assign(ctx.state, p);
  ctx.offerUndo = (label, keys) => ctx.undo.push([label, String(keys)]);
  ['tallyTeam', 'setTeamLead', 'renameTeam', 'teamLossLine', 'pvpIdName'].forEach(n => { const f = method(n); ctx[n] = f ? f.bind(ctx) : () => undefined; });
  return ctx;
}

// 1. The log.
{
  const c = ctxOf([{ id: 'a', name: 'A', members: [], wins: 0, losses: 0 }, { id: 'b', name: 'B', members: [], wins: 0, losses: 0 }]);
  const team = () => c.state.savedTeams[0];
  c.tallyTeam('a', 'losses');
  t.ok('1 a loss is counted, logged, and asks for their lead', team().losses === 1 && (team().log || []).length === 1 && team().log[0].r === 'l' && team().log[0].opp === '' && !!c.state.teamLead && c.state.teamLead.id === 'a', [team(), c.state.teamLead]);
  t.eq('1 it can be undone', c.undo, [['Added a loss', 'savedTeams']]);
  c.setTeamLead('a', team().log && team().log[0].at, 'quagsire_shadow');
  t.ok('1 the picked lead goes on that entry and the box closes', !!team().log && team().log[0].opp === 'quagsire_shadow' && c.state.teamLead === null, team());
  t.eq('1 most-lost line', c.teamLossLine(team()), 'You lose most to: Quagsire (Shadow) (1)');
  const tick = () => { for (const n = Date.now(); Date.now() === n;); };   // entries are told apart by their time: give each logged loss its own millisecond
  for (let i = 0; i < 2; i++) { tick(); c.tallyTeam('a', 'losses'); c.setTeamLead('a', (c.state.teamLead || {}).at, 'azumarill'); }
  t.eq('1 the lead you lose to most often', c.teamLossLine(team()), 'You lose most to: Azumarill (2)');
  t.ok('1 the other team is untouched', !c.state.savedTeams[1].log && c.state.savedTeams[1].losses === 0, c.state.savedTeams[1]);
  for (let i = 0; i < 205; i++) c.tallyTeam('a', 'wins');
  t.ok('1 the log keeps the last 200, the counters keep counting', team().log.length === 200 && team().wins === 205 && team().losses === 3, [team().log.length, team().wins]);
  t.eq('1 no losses with a lead, no line', ctxOf([]).teamLossLine({ log: 'junk' }), '');
}
// 2. Rename.
{
  const c = ctxOf([{ id: 'a', name: 'Great team', members: [] }]);
  c.renameTeam('a', '  Sunday squad ');
  t.eq('2 renamed, trimmed', c.state.savedTeams[0].name, 'Sunday squad');
  c.renameTeam('a', '   ');
  t.eq('2 an empty name changes nothing', c.state.savedTeams[0].name, 'Sunday squad');
}
// 3. Two devices: different teams both survive. The same team changed on both offline keeps one side (merge is per team).
{
  const merge = method('mergeSyncList');
  const self = { SYNC_MERGE_KEYS: ['savedTeams'], syncItemKey: (k, x) => x.id };
  const a = { id: 'a', members: [], wins: 0 }, b = { id: 'b', members: [], wins: 0 };
  const logged = x => ({ ...x, wins: 1, log: [{ r: 'w', opp: '', at: '2026-12-23T00:00:00Z' }] });
  const out = merge.call(self, 'savedTeams', [a, b], [logged(a), b], [a, logged(b)]);
  t.eq('3 each device logged a different team: both logs survive', out.map(x => (x.log || []).length), [1, 1]);
}

// 4. The real page.
(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(ROOT, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false });
  await s.load(path.join(ROOT, 'scripts', 'fixtures', 'qa_roster.csv'));
  const wait = () => s.page.waitForTimeout(500);
  await s.set({ tab: 'pvp', league: 'great', pvpView: 'teams' }); await wait();
  await s.logic(l => l.saveTeam(l.pvpTeamFor('great'))); await wait();
  const card = () => s.page.evaluate(() => (document.querySelector('[data-my-teams]') || {}).innerText || '');
  const press = async label => { const b = s.page.locator('[data-my-teams] button', { hasText: label }).first(); if (!await b.count()) return false; await b.click(); await wait(); return true; };
  const members = s.page.locator('[data-team-member]');
  t.eq('4 one button per member', await members.count(), 3);
  if (await members.count() === 3) {
    const first = await members.first().innerText();
    t.ok('4 a member shows CP and moves', /\d+ CP/.test(first) && /(recommended moves|needs )/.test(first), first);
    await members.first().click(); await wait();
    t.ok('4 tapping a member opens its detail', await s.logic(l => !!l.state.detailPoke));
    await s.set({ detailPoke: null }); await wait();
  }
  if (await press('Rename')) { await s.page.locator('[data-my-teams] input').first().fill('Sunday squad'); await press('Save name'); }
  t.ok('4 rename from the screen', (await card()).includes('Sunday squad'), await card());
  await press('+ LOSS');
  const lead = s.page.locator('[data-team-lead] input');
  t.ok('4 a loss asks for their lead', await lead.count() === 1);
  if (await lead.count()) {
    await lead.pressSequentially('quag'); await wait();
    t.ok('4 typing keeps the focus in the search box', await s.page.evaluate(() => !!document.activeElement && document.activeElement.value === 'quag'));
    await press('Quagsire');
  }
  t.ok('4 the line names what you lose to', /You lose most to: Quagsire/.test(await card()), await card());
  await press('Test');
  const grid = () => s.page.evaluate(() => { const g = document.querySelector('[data-team-grid]'); return g && { text: g.innerText, pressed: String([...g.querySelectorAll('button')].map(b => b.getAttribute('aria-pressed'))) }; });
  const g = await grid();
  t.ok('4 Test shows the shields grid for this team', !!g && g.pressed === 'false,true,false' && /Opponent/.test(g.text), g);
  const small = await s.page.evaluate(() => [...document.querySelectorAll('[data-my-teams] button, [data-my-teams] [role=button]')].filter(b => b.getBoundingClientRect().height < 44).map(b => b.innerText));
  t.eq('4 every control is at least 44px tall', small, []);
  t.ok('4 no sideways scroll', await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // A cup with its own table is never simulated. The table is the test's own, so a data refresh cannot remove it.
  await s.page.evaluate(() => { const M = window.PokemonMechanics; M.PVP_CUP_TABLES['qa@1500'] = M.PVP_TIER_GREAT; });
  const day = n => new Date(Date.now() + n * 86400000).toISOString();
  await s.set({ league: 'season', seasonSel: null, feed: { source: 'qa', fetchedAt: day(0), events: [], gbl: [{ start: day(-1), end: day(5), season: 'QA', leagues: [{ name: 'QA Cup', cp: 1500, mega: false, rules: [], pvpoke: 'qa@1500' }] }] } }); await wait();
  const cup = await s.page.evaluate(() => (document.querySelector('[data-squad-card]') || {}).innerText || '');
  t.ok('5 a squad with no simulator data says it uses the counter lists', /From PvPoke.s counter lists/.test(cup) && !/simulated matchups/.test(cup), cup.slice(0, 300));
  t.ok('4 no page errors', !(s.errors || []).length, s.errors);
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
