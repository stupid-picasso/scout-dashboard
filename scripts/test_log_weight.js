#!/usr/bin/env node
/**
 * test_log_weight.js - the leads you log in MY TEAMS weight the squad's matchup term and threat list, per league, from 20 battles with a named lead.
 *   The weighting itself is shipped in pokemon-lazy.js (window.ScoutLogWeight); the component methods are extracted from Scout Dashboard.dc.html.
 *     node scripts/test_log_weight.js      (LOG_SRC=<path> / SCOUT_INDEX=<path> run it against another copy)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker, loadMechanicsContext } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.LOG_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();

// The shipped file, as the page gets it.
const lazy = { window: {} }; vm.createContext(lazy);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'pokemon-lazy.js'), 'utf8'), lazy);
const weigh = lazy.window.ScoutLogWeight;
t.ok('0 pokemon-lazy.js carries the weighting', typeof weigh === 'function');
global.window = { ScoutLogWeight: weigh };

function method(name) {
  const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
const NAMES = ['keepRules', 'teamQualityRules', 'squadTypeShare', 'squadMoveCoverage', 'pvpTeamFor', 'pvpSimCover', 'pvpSimThreats', 'logTune', 'pvpIdName', 'tallyTeam', 'setTeamLead'];
const SPECIES = ['Mimikyu', 'Altaria', 'Azumarill', 'Marowak', 'Malamar', 'Snorlax'];
const pool = m.pvpSimPool('great').slice(0, 60).map(o => o.id);
const N = pool.length;
// The first three each beat a third of the pool. Mimikyu misses opponent 9; Marowak is the same third but misses opponent 0 (which counts for more).
const rows = c => {
  const i = SPECIES.indexOf(c.p.name);
  return Array.from({ length: N }, (_, o) => ((i < 3 && o % 3 === i && !(i === 0 && o === 9)) || (i === 3 && o % 3 === 0 && o !== 0) ? 700 : 450));
};
function makeCtx(teams) {
  const ctx = { mechanics: m, state: { pvpMaxLevel: 50, savedTeams: teams || [] }, _rmemo: (tag, o, k, fn) => fn(), haptic() {} };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  const roster = SPECIES.map(name => ({ idx: name, name, dex: m.resolveDexByName(name), cp: 1495, quickMove: 'x' }));
  return Object.assign(ctx, {
    setState: p => Object.assign(ctx.state, p),
    effectiveRosterForMatch: () => roster, needsAppraisal: () => false, isShadow: () => false, inBand: () => true, leagueBand: () => ({ floor: 0 }),
    pvpFormName: p => p.name, copyGradeFor: () => null, typesOf: () => [], squadTypeShare: () => ({ penalty: 0, line: '' }), squadMoveCoverage: () => ({ penalty: 0, line: '' }),
    pvpAssess: () => ({ rank: 96, tier: 'S', tierRank: 0, tierScore: 50, movesOk: true, wanted: [] }), pvpSimMu: () => null, pvpSimRows: rows
  });
}
const names = team => team && team.members.map(c => c.p.name).sort();
const log = (n, opp) => Array.from({ length: n }, (_, i) => ({ r: 'l', opp, at: 'x' + i }));
const team = (entries, over) => ({ id: 'a', league: 'great', members: [], log: entries, ...(over || {}) });
const BEFORE = ['Altaria', 'Azumarill', 'Mimikyu'], AFTER = ['Altaria', 'Azumarill', 'Marowak'];
const tune = teams => { const c = makeCtx(teams); return c.logTune ? c.logTune('great') : null; };
const pick = teams => names(makeCtx(teams).pvpTeamFor('great'));

t.eq('1 no log: the pick', pick([]), BEFORE);
t.eq('1 19 battles change nothing', pick([team(log(19, pool[9]))]), BEFORE);
t.eq('1 20 battles change the pick', pick([team(log(20, pool[9]))]), AFTER);
t.eq('1 counted across teams', pick([team(log(10, pool[9])), team(log(10, pool[9]), { id: 'b' })]), AFTER);
t.eq('1 battles without a named lead do not count', pick([team(log(19, pool[9]).concat(log(30, '')))]), BEFORE);
t.eq('2 another league does not count', pick([team(log(20, pool[9]), { league: 'ultra' })]), BEFORE);
t.eq('2 a cup team does not count', pick([team(log(20, pool[9]), { cup: 'Holiday Cup' })]), BEFORE);
t.eq('2 a team saved under the league\'s own name does', pick([team(log(20, pool[9]), { cup: m.leagueOf('great').name })]), AFTER);

const less = tune([team(log(19, pool[9]))]);
t.ok('3 below 20: no weights, and the card says how many are left', !!less && less.mult === null && less.line === 'Log 1 more battle to tune this to what you face', less);
t.eq('3 nothing logged', (tune([]) || {}).line, 'Log 20 more battles to tune this to what you face');
const full = tune([team(log(15, pool[9]).concat(log(5, pool[4])))]);
t.ok('3 weight is 1 + 3 * share', !!full && full.mult && full.mult[9] === 3.25 && full.mult[4] === 1.75 && full.mult[0] === 1, full && full.mult && [full.mult[9], full.mult[4]]);
t.eq('3 the line', full && full.line, 'Weighted by your last 20 battles');
const out = tune([team(log(18, pool[9]).concat(log(2, 'not_in_pool_shadow')))]);
t.eq('3 a lead outside the simulated pool is listed, not simulated', out && out.line, 'Weighted by your last 20 battles. Not simulated (outside the top ' + N + '): Not In Pool (Shadow) (2)');
t.ok('3 it still counts in the share', !!out && out.mult.length === N && Math.abs(out.mult[9] - 3.7) < 1e-9, out && out.mult[9]);
const list = [team(log(20, pool[9]))];
t.ok('4 memoised on the log', !!tune(list) && tune(list).mult === tune(list).mult);
t.ok('4 a new log is read again', tune([team(log(19, pool[9]))]).mult === null);

{
  const c = makeCtx();
  const r = [[399, 100], [399, 100], [800, 100]];
  const ids = ['a', 'b'];
  t.eq('5 threat list: unweighted order', c.pvpSimThreats(r, ids).map(x => x.id), ['b', 'a']);
  t.eq('5 threat list: the weighted lead moves up', c.pvpSimThreats([[399, 390], [399, 390], [399, 390]], ids, [1, 4]).map(x => x.id), ['b', 'a']);
}
{
  // Two results in the same millisecond: the pick lands on its own entry.
  const Real = Date;
  global.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [0])); } static now() { return 0; } };
  const c = makeCtx([{ id: 'a', wins: 0, losses: 0, members: [] }]);
  c.tallyTeam('a', 'losses'); const first = c.state.teamLead.at;
  c.tallyTeam('a', 'losses'); const second = c.state.teamLead.at;
  global.Date = Real;
  const l = () => c.state.savedTeams[0].log;
  t.ok('6 entries have their own id', !!l()[0].id && l()[0].id !== l()[1].id && l()[0].at === l()[1].at, l());
  c.setTeamLead('a', first, 'quagsire');
  t.eq('6 updated by id', l().map(e => e.opp), ['quagsire', '']);
  c.setTeamLead('a', second, 'azumarill');
  t.eq('6 and the other', l().map(e => e.opp), ['quagsire', 'azumarill']);
  c.state.savedTeams = [{ id: 'a', members: [], log: [{ r: 'l', opp: '', at: 'old' }] }];
  c.setTeamLead('a', 'old', 'quagsire');
  t.eq('6 an old entry without an id still updates', l().map(e => e.opp), ['quagsire']);
}

// 7. The real page: the card line before and after 20 logged battles.
(async () => {
  delete global.window;
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(ROOT, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false });
  await s.load(path.join(ROOT, 'scripts', 'fixtures', 'qa_roster.csv'));
  const wait = () => s.page.waitForTimeout(800);
  await s.set({ tab: 'pvp', league: 'great', pvpView: 'teams' }); await wait();
  const card = () => s.page.evaluate(() => (document.querySelector('[data-squad-card]') || {}).innerText || '');
  t.ok('7 the card asks for battles', (await card()).includes('Log 20 more battles to tune this to what you face'), await card());
  await s.logic(l => l.setState({ savedTeams: [{ id: 'a', name: 'A', league: 'great', members: [], wins: 0, losses: 20, log: Array.from({ length: 20 }, (_, i) => ({ r: 'l', opp: l.mechanics.pvpSimPool('great')[9].id, at: 'x' + i })) }] })); await wait();
  t.ok('7 and says when it is weighted', (await card()).includes('Weighted by your last 20 battles'), await card());
  t.eq('7 no page errors', s.errors || [], []);
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
