#!/usr/bin/env node
/**
 * test_round5_slots.js — round 5: the PvP screen's "Slots with no keeper" card. slotGapRows() reads the existing cupBuildRows for Little, Great,
 * Ultra and Master (the top 10 species of each open league) and keeps the GET / APPRAISE / WEAK / EVOLVE rows, grouped by league.
 * Methods are extracted from Scout Dashboard.dc.html and run on synthetic rosters against the real pokemon-mechanics.js tables.
 *   node scripts/test_round5_slots.js            (ROUND5_SLOTS_SRC=<file> runs it against another copy of the page source)
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(process.env.ROUND5_SLOTS_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();

function method(name) {
  const re = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm');
  const mt = re.exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...mt[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(start + 1, j));
}
const NAMES = ['slotGapRows', 'memoDeps', 'MEMO_UI_KEYS', 'sameDeps', 'leagueTopSpecies', 'cupBuildRows', 'squashPvpId', 'dexFromPvpokeId'];
function makeCtx(roster, extra) {
  const ctx = { mechanics: m, state: { roster } };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, {
    effectiveRosterForMatch: () => ctx.state.roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, leagueUsable: () => true, freshRank: () => null,
    evoInfoFor: () => null, evalLevelOf: () => ({ level: null }), gradeBaseFor: () => null, ivsOf: () => null, pvpFormName: (p, lk) => (lk !== 'little' && p[lk] && p[lk].evolvesTo) || p.name,
    makeSpriteRefByDex: dex => 'sprite' + dex, openDetail: p => { ctx.opened = p; }
  }, extra || {});
  return ctx;
}
const has = makeCtx([]).slotGapRows;
const rowsOf = (ctx, lk) => { const g = ctx.slotGapRows ? ctx.slotGapRows().find(x => x.league === lk) : null; return g ? g.rows : []; };
const namesOf = (ctx, lk) => rowsOf(ctx, lk).map(r => r.name);
const topOf = (lk, n) => makeCtx([]).leagueTopSpecies(m.leagueOf(lk).gmCp, n || 10, null, false, lk);
const plain = r => !/_/.test(r.id);
// An owned copy of a top species, ranked rankPct in the given league (and its evolved form there).
const own = (name, lk, rankPct, o) => ({ idx: name + lk + rankPct, name, dex: m.resolveDexByName(name), [lk]: { rankPct, evolvesTo: name }, ...o });

t.ok('slotGapRows exists', typeof has === 'function');
if (typeof has !== 'function') t.exit();

// ---- missing species -> GET, in all four leagues, grouped ---------------------------------------------------------------------------------
{
  const ctx = makeCtx([]);
  const groups = ctx.slotGapRows();
  t.eq('an empty box has a group for each of the four open leagues, in order', groups.map(g => g.league), ['little', 'great', 'ultra', 'master']);
  t.eq('their labels', groups.map(g => g.label), ['Little Cup', 'Great League', 'Ultra League', 'Master League']);
  t.ok('every row is GET with the card fields', groups.every(g => g.rows.length === 10 && g.rows.every(r => r.status === 'GET' && r.name && r.tier && r.color && r.detail && typeof r.onClick === 'function' && 'spriteRef' in r && 'initial' in r)));
  t.eq('the Great rows are the top ten of the Great table', namesOf(ctx, 'great'), topOf('great').map(r => r.name));
  t.eq('the Master rows are the top ten of the Master table', namesOf(ctx, 'master'), topOf('master').map(r => r.name));
}

// ---- an owned good copy -> no row; other statuses -----------------------------------------------------------------------------------------
{
  const gTop = topOf('great').find(plain), gName = gTop.name;
  const good = own(gName, 'great', 97);
  t.ok('fixture: the top plain Great species resolves a dex', good.dex != null, gName);
  let ctx = makeCtx([good]);
  t.ok('an owned 97% copy leaves no row for that species', !namesOf(ctx, 'great').includes(gName) && namesOf(ctx, 'great').length === 9, namesOf(ctx, 'great'));
  t.ok('the Little group is untouched by a Great copy', rowsOf(ctx, 'little').length === 10);
  // estimated IVs
  ctx = makeCtx([own(gName, 'great', 97, { est: true })]);
  let r = rowsOf(ctx, 'great').find(x => x.name === gName);
  t.ok('estimated IVs -> APPRAISE', !!r && r.status === 'APPRAISE' && /Appraise/.test(r.detail), r);
  // weak spread
  ctx = makeCtx([own(gName, 'great', 62)]);
  r = rowsOf(ctx, 'great').find(x => x.name === gName);
  t.ok('a 62% rank spread -> WEAK', !!r && r.status === 'WEAK' && /62%/.test(r.detail), r);
  // a decent (80-90) and a ready copy are not gaps
  ctx = makeCtx([own(gName, 'great', 85)]);
  t.ok('a 85% copy (DECENT) is not a gap', !namesOf(ctx, 'great').includes(gName));
  // clicking an owned row opens that copy; a GET row does nothing
  ctx = makeCtx([own(gName, 'great', 62)]);
  const wr = rowsOf(ctx, 'great').find(x => x.name === gName); wr.onClick();
  t.ok('clicking a WEAK row opens the copy', !!ctx.opened && ctx.opened.name === gName);
  ctx = makeCtx([]); ctx.slotGapRows()[1].rows[0].onClick();
  t.ok('clicking a GET row opens nothing', ctx.opened === undefined);
}

// ---- pre-evolution owned -> EVOLVE -------------------------------------------------------------------------------------------------------------
{
  const alt = topOf('great').find(r => r.name === 'Altaria');
  t.ok('fixture: Altaria is in the Great top ten', !!alt);
  const swablu = { idx: 'sw', name: 'Swablu', dex: m.resolveDexByName('Swablu'), great: { rankPct: 95, evolvesTo: 'Altaria' } };
  const ctx = makeCtx([swablu], { evoInfoFor: () => ({ need: 25 }) });
  const r = rowsOf(ctx, 'great').find(x => x.name === 'Altaria');
  t.ok('an owned Swablu on an Altaria slot -> EVOLVE with the candy and the rank', !!r && r.status === 'EVOLVE' && /Evolve your Swablu \(25 candy\), 95% rank as Altaria/.test(r.detail), r);
}

// ---- Master and Little only have PvPoke's top 80 ------------------------------------------------------------------------------------------------
{
  const ctx = makeCtx([]);
  const g = Object.fromEntries(ctx.slotGapRows().map(x => [x.league, x]));
  t.ok('Master says it is PvPoke’s top 80', /top 80 Master species/.test(g.master.note), g.master.note);
  t.eq('Great and Ultra have no short-table note', [g.great.note, g.ultra.note], ['', '']);
  // a league listing fewer than ten says how many
  const short = makeCtx([], { leagueTopSpecies: (cp, n, c, mega, lk) => (lk === 'master' ? [{ name: 'Metagross', id: 'metagross', dex: 376, tier: 'S', score: 95 }] : topOf(lk, n)) });
  const sg = short.slotGapRows().find(x => x.league === 'master');
  t.ok('a Master list shorter than ten says how many are ranked', !!sg && /^Only 1 species are ranked for Master League/.test(sg.note), sg && sg.note);
}

// ---- no gaps -> no group (the card is hidden) --------------------------------------------------------------------------------------------
{
  const all = { great: topOf('great'), little: topOf('little'), ultra: topOf('ultra'), master: topOf('master') };
  const roster = [];
  Object.keys(all).forEach(lk => all[lk].forEach(r => roster.push(own(r.name.replace(/ \(Shadow\)$/, ''), lk, 99, { shadow: / \(Shadow\)$/.test(r.name), form: '', idx: lk + r.id }))));
  const ctx = makeCtx(roster);
  const left = ctx.slotGapRows().map(g => g.league + ':' + g.rows.map(x => x.name + ' ' + x.status).join(','));
  t.ok('most slots filled leaves few or no groups (rows left are forms the synthetic box cannot name)', left.length < 4, left);
  t.eq('a box that fills nothing but Great leaves the other three groups', makeCtx([own(topOf('great').find(plain).name, 'great', 99)]).slotGapRows().map(g => g.league), ['little', 'great', 'ultra', 'master']);
}

// ---- memo: cached per roster, never leaks between rosters --------------------------------------------------------------------------------
{
  const gName = topOf('great').find(plain).name;
  const ctx = makeCtx([]);
  const a = ctx.slotGapRows();
  t.ok('the same state returns the cached groups', ctx.slotGapRows() === a);
  ctx.state = { roster: [own(gName, 'great', 97)] };
  const b = ctx.slotGapRows();
  t.ok('a new state (another roster) is recomputed', b !== a);
  t.ok('the first roster showed the gap, the second does not', namesOf({ slotGapRows: () => a }, 'great').includes(gName) === true && !b.find(g => g.league === 'great').rows.some(r => r.name === gName));
  ctx.state = { roster: [] };
  t.ok('going back to the empty roster shows the gap again, not the stale second roster', ctx.slotGapRows().find(g => g.league === 'great').rows.some(r => r.name === gName));
  // two contexts do not share a cache
  const c1 = makeCtx([own(gName, 'great', 97)]), c2 = makeCtx([]);
  c1.slotGapRows();
  t.ok('separate component instances keep separate caches', c2.slotGapRows().find(g => g.league === 'great').rows.some(r => r.name === gName));
}

// ---- the card is wired into the page ---------------------------------------------------------------------------------------------------------
t.ok('the template has the collapsed card (a closed details) titled from slotGapTitle', /<details data-slot-gaps style=/.test(SRC) && !/<details data-slot-gaps[^>]* open/.test(SRC) && /slotGapTitle: 'Slots with no keeper'/.test(SRC));
t.ok('the card reuses the cup list row markup and sits in the PvP screen before the squad card', SRC.indexOf('data-slot-gaps') > SRC.indexOf('{{ isPvp }}') && SRC.indexOf('data-slot-gaps') < SRC.indexOf('<sc-if value="{{ pvpTeam }}"'));
t.ok('the vals export the groups', /slotGaps, hasSlotGaps: slotGaps\.length > 0/.test(SRC) && /const slotGaps = this\.slotGapRows\(\)/.test(SRC));

t.exit();
