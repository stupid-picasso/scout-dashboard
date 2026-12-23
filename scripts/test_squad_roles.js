#!/usr/bin/env node
/**
 * test_squad_roles.js - Master "ready now" card, lead / safe swap / closer, the shields grid, and the memoised squad.
 *   Part 1 runs methods extracted from Scout Dashboard.dc.html; part 2 runs the real page (Chromium).
 *     node scripts/test_squad_roles.js     (SQUAD_SRC / SCOUT_INDEX=<path> run it against another copy; each part must fail on the old one)
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(process.env.SQUAD_SRC || path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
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
const NAMES = ['keepRules', 'teamQualityRules', 'squadTypeShare', 'squadMoveCoverage', 'pvpTeamFor', 'pvpBuilt', 'pvpSimRows', 'pvpSimCover', 'pvpSimThreats', 'pvpSimRoles', 'pvpSimGrid'];

// 1a. Master: an L20 S copy and three L40 B copies.
const SPECIES = ['Dialga', 'Metagross', 'Snorlax', 'Togekiss'];
function ctxOf(levels) {
  const ctx = { mechanics: m, state: {}, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  const roster = SPECIES.map((name, i) => ({ idx: name, name, dex: m.resolveDexByName(name), cp: 3000, lvl: levels[i] }));
  return Object.assign(ctx, {
    effectiveRosterForMatch: () => roster, needsAppraisal: () => false, isShadow: () => false, inBand: () => true,
    pvpFormName: p => p.name, copyGradeFor: () => null, typesOf: () => [], squadTypeShare: () => ({ penalty: 0, line: '' }), squadMoveCoverage: () => ({ penalty: 0, line: '' }),
    evalLevelOf: p => ({ level: p.lvl }), pvpSimRows: () => null, pvpSimMu: () => null,
    pvpAssess: p => p.name === 'Dialga' ? { rank: 99, tier: 'S', tierRank: 0, tierScore: 99, movesOk: true, wanted: [] } : { rank: 92, tier: 'B', tierRank: 2, tierScore: 70, movesOk: true, wanted: [] }
  });
}
const names = team => team ? team.members.map(c => c.p.name).sort() : null;
{
  const c = ctxOf([20, 40, 40, 40]);
  t.ok('1 the squad still takes the level 20 S copy', (names(c.pvpTeamFor('master')) || []).includes('Dialga'));
  t.eq('1 ready now takes only the built three', names(c.pvpTeamFor('master', null, null, { ready: true })), ['Metagross', 'Snorlax', 'Togekiss']);
  const short = ctxOf([20, 40, 38, 37.5]).pvpTeamFor('master', null, null, { ready: true });
  t.ok('1 fewer than three built: the ones that are, marked short (38 counts, 37.5 does not)', !!short && !!short.short && String(names(short)) === 'Metagross,Snorlax', short && names(short));
}
// 1b. Roles.
{
  const c = ctxOf([40, 40, 40, 40]);
  const n = 10, row = v => Array(n).fill(v);
  // Member 2 wins only with no shields; member 0 wins at one shield; member 1 is never badly lost.
  const one = [row(700), row(450), row(200)], zero = [row(400), row(400), row(800)];
  const r = c.pvpSimRoles ? c.pvpSimRoles(one, zero) : [];
  t.eq('2 lead, safe swap, closer in that order', r.map(x => [x.role, x.i]), [['LEAD', 0], ['SAFE SWAP', 1], ['CLOSER', 2]]);
  t.eq('2 one reason each, with the count', r.map(x => x.reason), ['beats 10 of 10 as a lead', 'rarely badly lost (10 of 10)', 'beats 10 of 10 with no shields']);
  const weak = c.pvpSimRoles ? c.pvpSimRoles([row(700), row(450), row(200)], [row(400), row(400), row(400)]) : [];
  t.ok('2 a role nobody fills says so', !!weak[2] && weak[2].reason === 'beats 0 of 10 with no shields \u00b7 weak in this role', weak[2]);
}
// 1c. Shields grid.
{
  const c = ctxOf([40, 40, 40, 40]);
  const g = c.pvpSimGrid ? c.pvpSimGrid([[550, 100, 449], [549, 200, 449], [450, 300, 449]], ['a', 'b', 'c']) : { rows: [], none: [] };
  t.eq('3 grid rows are the threats (two of three under 400), with Win / Close / Loss cells', g.rows, [{ id: 'b', cells: ['Loss', 'Loss', 'Loss'] }]);
  t.eq('3 no answer is every opponent all three are under 450 against', g.none, ['b', 'c']);
  const many = c.pvpSimGrid ? c.pvpSimGrid([Array(12).fill(100), Array(12).fill(100), Array(12).fill(500)], Array.from({ length: 12 }, (_, i) => 'o' + i)) : { rows: [] };
  t.eq('3 at most 8 rows', many.rows.length, 8);
}

// 2. The real page.
(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(ROOT, process.env.SCOUT_INDEX || 'index.html'), pinTiers: true, width: 390, height: 844, feed: false });
  await s.load(path.join(ROOT, 'scripts', 'fixtures', 'qa_roster.csv'));
  const wait = () => s.page.waitForTimeout(500);
  await s.set({ tab: 'pvp', league: 'great', pvpView: 'teams' }); await wait();
  const card = () => s.page.evaluate(() => { const e = document.querySelector('[data-squad-card]'); return e ? e.innerText : ''; });
  const text = await card();
  t.ok('4 the squad card names the three roles and says they are an estimate', ['LEAD', 'SAFE SWAP', 'CLOSER', 'estimate: 1v1 sim, no switching'].every(w => text.includes(w)), text.slice(0, 600));
  const grid = () => s.page.evaluate(() => { const g = document.querySelector('[data-shield-grid]'); if (!g) return null; return { text: g.innerText, pressed: [...g.querySelectorAll('button')].map(b => b.getAttribute('aria-pressed')), tall: [...g.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44), over: document.documentElement.scrollWidth > innerWidth }; });
  const g1 = await grid();
  t.ok('4 the shields control starts at 1, 44px targets, no sideways scroll', !!g1 && String(g1.pressed) === 'false,true,false' && g1.tall && !g1.over, g1);
  await s.logic(l => { l._runs = 0; const orig = l.squadTypeShare.bind(l); l.squadTypeShare = (...a) => { l._runs++; return orig(...a); }; l.setState({ squadShields: 2 }); }); await wait();
  const g2 = await grid();
  t.ok('4 picking 2 shields updates the grid', !!g2 && String(g2.pressed) === 'false,false,true', g2);
  await s.set({ tab: 'roster' }); await wait(); await s.set({ tab: 'pvp' }); await wait();
  t.eq('5 shields and tab switches do not build the squad again', await s.logic(l => l._runs), 0);
  const team = () => s.logic(l => l.renderVals().pvpTeam.members.map(x => x.displayName));
  const before = await team();
  // Edit one member: the worst IVs take it below the 90% rank, so it must leave the squad.
  await s.logic(l => { const v = l.pvpTeamFor('great').members[0]; l._gone = v.p.idx; l._runs = 0; l.patchMon(v.p.idx, { atkIV: 15, defIV: 0, staIV: 0, chargeMove: 'Return' }); }); await wait();
  const after = await team();
  const still = await s.logic(l => l.pvpTeamFor('great').members.some(c => c.p.idx === l._gone));
  t.ok('5 editing a squad member changes the squad', !still && String(before) !== String(after) && await s.logic(l => l._runs) > 0, [before, after]);

  // 6. Master: only the copies at level 38 or more play today.
  await s.set({ league: 'master' }); await wait();
  const master = await s.logic(l => { const v = l.renderVals(); return { ready: v.readyTeam && { title: v.readyTeam.title, n: v.readyTeam.members.length, short: v.readyTeam.short }, squad: v.pvpTeam && { title: v.pvpTeam.title, grid: !!v.pvpTeam.grid, noGrid: v.pvpTeam.noGrid } }; });
  t.ok('6 Master with no simulator data says the shield check is not available', !master.squad || (!master.squad.grid && /Shield check needs simulator data/.test(master.squad.noGrid)), master);
  await s.logic(l => { l.pvpTeamFor('master').members.forEach(c => l.patchMon(c.p.idx, { lvlMin: 20, lvlMax: 20 })); }); await wait();
  const play = await s.page.evaluate(() => [(document.querySelector('[data-play-today]') || {}).innerText || '', (document.querySelector('[data-squad-card]') || {}).innerText || '']);
  t.ok('6 an unbuilt squad is shown after a "Play today" card', /PLAY TODAY/.test(play[0]) && /AFTER POWER-UP/.test(play[1]) && /To L40: [\d,]+ dust/.test(play[1]), [play, master]);
  t.ok('6 no page errors', !(s.errors || []).length, s.errors);
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
