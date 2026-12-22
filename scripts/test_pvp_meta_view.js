#!/usr/bin/env node
/**
 * test_pvp_meta_view.js - the PvP tab's Meta view: the cup's S/A/B species with your best copy, the ideal 3 against your best 3, the
 * freshness line, and the pasted creator list. Pure pieces (pokemon-mechanics.js helpers, and methods extracted from the page and run on
 * synthetic rosters against the real tier tables), then a Chromium smoke: PvP -> Meta on a real roster draws a capped list, never calls
 * setState while rendering, and the render count settles.
 *   node scripts/test_pvp_meta_view.js     (META_CSV=<roster.csv> runs the smoke on another roster)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker, loadMechanicsContext } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();

function body(name) {
  const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return { args: mt[1].split(',').map(s => s.trim()).filter(Boolean), text: SRC.slice(start + 1, j) };
}
const method = name => { const b = body(name); return b ? new Function(...b.args, b.text) : null; };

// ---- freshness ----
{
  const f = d => m.metaFreshness('2026-12-16', d);
  t.eq('freshness: 15 days old is stale', [f('2026-12-01').age, f('2026-12-01').stale], [15, true]);
  t.eq('freshness: exactly 10 days is not stale', f('2026-12-06').stale, false);
  t.eq('freshness: 11 days is stale', f('2026-12-05').stale, true);
  t.ok('freshness: the label names the date', /refreshed 2026-12-01 \(15 days ago\)/.test(f('2026-12-01').label), f('2026-12-01').label);
  t.eq('freshness: no date is stale and says so', [f(null).stale, /no refresh date/.test(f(null).label)], [true, true]);
  t.eq('freshness: the real stamp is read by default', m.metaFreshness('2026-12-16').asOf, m.PVP_TIER_ASOF);
}

// ---- creator list ----
{
  const e = m.parseCreatorList('1. Dunsparce\n2) Lickilicky\n- Annihilape (Shadow)\n• Pyroar, Flabébé; mr. mime\nAlolan Ninetales\nShadow Machamp\nType: Null\n3. dunsparce\nnotamon');
  t.eq('parse: names with numbering, bullets, commas, parentheses; repeats dropped', e.map(x => x.name), ['Dunsparce', 'Lickilicky', 'Annihilape', 'Pyroar', 'Flabébé', 'mr. mime', 'Ninetales', 'Machamp', 'Type: Null', 'notamon']);
  t.eq('parse: Shadow and regional words become flags', [e[2].shadow, e[6].form, e[7].shadow], [true, 'alolan', true]);
  t.eq('parse: empty input', m.parseCreatorList('  \n,, '), []);
  t.eq('parse: capped at 100', m.parseCreatorList(Array.from({ length: 150 }, (_, i) => 'Name' + i).join('\n')).length, 100);
  const c = m.compareCreatorList(e, 'great');
  const by = n => c.rows.find(r => r.name === n);
  t.eq('compare: our tier for a ranked name', [by('Dunsparce').tier, by('Dunsparce').flag], [m.pvpTierFor('dunsparce', false, 'great').tier, '']);
  t.eq('compare: below B is flagged low', [by('mr. mime').tier, by('mr. mime').flag], [m.pvpTierFor('mr_mime', false, 'great').tier, 'low']);
  t.eq('compare: an accented name matches', by('Flabébé').id, 'flabebe');
  t.eq('compare: Alolan Ninetales reaches its own row', by('Ninetales').id, 'ninetales_alolan');
  t.eq('compare: a non-species is unknown', by('notamon').flag, 'unknown');
  t.ok('compare: mentioned S species are not listed as missing, unmentioned ones are', !c.missingS.includes('Dunsparce') && c.missingS.includes('Melmetal'), c.missingS.slice(0, 5));
  t.eq('compare: no table gives null', m.compareCreatorList(e, 'cup:none@1'), null);
}

// ---- Meta rows, ideal squad, filters (methods run on synthetic rosters) ----
const NAMES = ['keepRules', 'gradeLimits', 'gradeBaseFor', 'gradeStanding', '_gradeStandingRaw', 'pvpCapOf', 'atCap', 'pvpFormName', 'freshRank', '_freshRankRaw', 'pvpAssess', '_pvpAssessRaw',
  'moveKey', 'masterFormFor', 'masterBestFor', 'isPvpWorthy', 'gradeMeets', 'leagueTopSpecies', 'cupBuildRows', 'squashPvpId', 'dexFromPvpokeId', 'moveNotLearnable', 'needsEliteTM', '_needsEliteTMRaw',
  'cupAllowsSpecies', 'pvpMetaRows', 'metaPick', 'metaMissing', 'pvpIdealSquad', 'squadTypeShare', 'squadMoveCoverage', 'metaPicksFor', 'teamQualityRules', 'tierColor'];
function makeCtx(roster, extra, mech) {
  const ctx = { mechanics: mech || m, state: { pvpMaxLevel: 50, roster }, _rmemo: (tag, o, k, fn) => fn() };
  NAMES.forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  Object.assign(ctx, { effectiveRosterForMatch: () => roster, needsAppraisal: p => !!p.est, isShadow: p => !!p.shadow, ivsOf: p => [p.a, p.d, p.s], leagueUsable: () => true, inBand: () => true,
    memoDeps: () => ({}), sameDeps: () => false, evoInfoFor: () => null, evalLevelOf: () => ({ level: null }), cupAllows: () => true, leagueBand: () => ({ floor: 0 }) }, extra || {});
  return ctx;
}
const dexOf = n => m.resolveDexByName(n);
const rankOf = (name, ivs, lk) => m.rankPctForLeague(m.BASE_STATS[dexOf(name)], ivs, lk, false);
const bestIvs = (name, lk) => { let b = null; for (let a = 0; a < 16; a++) for (let d = 0; d < 16; d++) for (let s = 0; s < 16; s++) { const r = rankOf(name, [a, d, s], lk); if (!b || r > b.r) b = { ivs: [a, d, s], r }; } return b.ivs; };
const mk = (name, o) => { const iv = bestIvs(name, 'great'); return { idx: name + Math.random(), name, dex: dexOf(name), a: iv[0], d: iv[1], s: iv[2], cp: 1495, quickMove: 'x', great: { rankPct: rankOf(name, iv, 'great'), evolvesTo: name }, ...o }; };
{
  const alt = mk('Altaria'), wk = mk('Stunfisk', { great: { rankPct: 40, evolvesTo: 'Stunfisk' }, a: 0, d: 0, s: 0 });
  const rows = makeCtx([alt, wk]).pvpMetaRows('great', null, null, 1500);
  const row = n => rows.find(r => r.name.replace(/ \(Shadow\)$/, '') === n);
  t.ok('rows: only S, A and B species, best score first', rows.length > 100 && rows.every(r => 'SAB'.includes(r.tier)) && rows.every((r, i) => !i || r.score <= rows[i - 1].score), rows.length);
  t.ok('rows: an owned perfect Altaria carries rank, CP and IV', !!row('Altaria') && row('Altaria').p === alt && row('Altaria').rank > 95 && row('Altaria').cp === 1495 && /^\d+\/\d+\/\d+$/.test(row('Altaria').iv), row('Altaria'));
  t.ok('rows: a species you do not own is Not owned', row('Melmetal') && row('Melmetal').state === 'none' && row('Melmetal').label === 'Not owned' && !row('Melmetal').p);
  t.ok('rows: a 40% copy is a weak spread, not ready', row('Stunfisk') && row('Stunfisk').state === 'weak', row('Stunfisk'));
  const own = makeCtx([alt]).metaPick(rows, 'owned', 20), all = makeCtx([]).metaPick(rows, 'all', 20);
  t.ok('filter: Owned only lists exactly the species you have a copy of', own.list.length === 2 && own.list.every(r => !!r.p), own.list.length);
  t.ok('filter: All is capped at 20 and says how many are left', all.list.length === 20 && all.more === rows.length - 20 && all.total === rows.length, all.more);
  t.eq('filter: Show more raises the cap by what was asked', makeCtx([]).metaPick(rows, 'all', 40).list.length, 40);
  const mini = [{ p: {}, state: 'power', tm: false }, { p: {}, state: 'ready', tm: false }, { p: {}, state: 'ready', tm: true }, { p: null, state: 'none' }, { p: {}, state: 'weak' }];
  t.eq('filter: Can build = owned and one step from ready (power-up, evolve, TM, appraisal)', makeCtx([]).metaPick(mini, 'build', 20).list.length, 2);
  // cup rules
  const cup = { types: ['electric'], lk: 'great' };
  const cupRows = makeCtx([alt]).pvpMetaRows('great', cup, null, 1500);
  t.ok('cup: a type cup keeps only allowed species (no Altaria) and a shorter list', cupRows.length > 0 && cupRows.length < rows.length && !cupRows.some(r => r.name === 'Altaria'), cupRows.length);
  t.ok('cup: every row is of an allowed type', cupRows.every(r => { const i = m.speciesInfo(r.id.replace(/_shadow$/, ''), ''); return !i || i.types.some(x => x.toLowerCase() === 'electric'); }));
  // trend arrow from TIER_TRENDS
  const fake = Object.create(m); fake.tierTrendsFor = (n, lk) => (n === 'melmetal' && lk === 'great' ? [{ s: 'melmetal', l: 'great', f: 'B', t: 'S', on: '2026-12-10' }] : []);
  const tr = makeCtx([], null, fake).pvpMetaRows('great', null, null, 1500).find(r => r.name === 'Melmetal');
  t.eq('trend: a rise in TIER_TRENDS shows as up', tr && tr.trend && tr.trend.dir, 'up');
  // ideal squad
  const i1 = makeCtx([]).pvpIdealSquad('great', null, null, 1500), i2 = makeCtx([alt, wk]).pvpIdealSquad('great', null, null, 1500);
  t.ok('ideal: three S/A/B species', !!i1 && i1.members.length === 3 && i1.members.every(c => 'SAB'.includes(c.tier)));
  t.eq('ideal: ignores what you own', i1.members.map(c => c.id), i2.members.map(c => c.id));
  const ids = i1.members.map(c => c.id);
  const fakeRows = [{ id: ids[0], p: null }, { id: ids[1], p: {}, rank: 80 }, { id: ids[2], p: {}, rank: 95 }];
  const miss = makeCtx([]).metaMissing(i1, fakeRows, 90);
  t.eq('missing: lists the one not owned and the one under 90%', miss.map(x => /not owned/.test(x.text) ? 'none' : /80%/.test(x.text) ? 'low' : '?'), ['none', 'low']);
  t.eq('missing: nothing when all three are owned at 90%+', makeCtx([]).metaMissing(i1, ids.map(id => ({ id, p: {}, rank: 99 })), 90), []);
}

// ---- source guards ----
for (const n of ['pvpMetaRows', 'metaPick', 'metaMissing', 'pvpIdealSquad']) { const b = body(n); t.ok(n + ' never calls setState', !!b && !/setState\s*\(/.test(b.text)); }
{
  const ui = /MEMO_UI_KEYS\(\) \{\s*return new Set\(\[([^\]]*)\]/.exec(SRC);
  t.ok('Meta UI-only state keys are in MEMO_UI_KEYS (they must not bust the roster memo)', !!ui && ['pvpView', 'metaFilter', 'metaShow', 'metaPaste'].every(k => ui[1].includes("'" + k + "'")));
  t.ok('the pasted list is not a synced data field', !/key: 'metaPaste'/.test(SRC));
}

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const CSV = process.env.META_CSV || path.join(__dirname, 'fixtures', 'qa_roster.csv');
  const s = await session({ feed: false, width: 390, height: 844 });
  await s.load(CSV); await s.go('PVP');
  await s.logic(() => {
    const l = window.__qaFindLogic(), P = Object.getPrototypeOf(l);
    window.__rn = 0; window.__bad = 0; window.__in = false;
    if (!P.__meta) { P.__meta = 1; const o = P.renderVals, ss = P.setState;
      P.renderVals = function (...a) { window.__rn++; window.__in = true; try { return o.apply(this, a); } finally { window.__in = false; } };
      P.setState = function (...a) { if (window.__in) window.__bad++; return ss.apply(this, a); }; }
  });
  await s.page.getByRole('button', { name: 'Meta, selected' }).count();
  await s.page.getByRole('button', { name: 'Meta', exact: true }).first().click();
  await s.page.waitForSelector('[data-pvp-meta]');
  await s.page.waitForTimeout(1200);
  const rows = () => s.page.locator('[data-pvp-meta] [role=listitem]').count();
  const n1 = await rows(), r1 = await s.page.evaluate(() => window.__rn);
  await s.page.waitForTimeout(1500);
  t.ok('smoke: the Meta list draws, capped at 20 rows', n1 > 0 && n1 <= 20, n1);
  t.eq('smoke: the render count settles (no render loop)', await s.page.evaluate(() => window.__rn), r1);
  t.eq('smoke: no setState during render', await s.page.evaluate(() => window.__bad), 0);
  t.ok('smoke: the freshness line is shown', /PvPoke data refreshed/.test(await s.page.locator('[data-pvp-meta]').innerText()));
  const more = s.page.getByRole('button', { name: /^Show \d+ more/ });
  if (await more.count()) { await more.click(); await s.page.waitForTimeout(300); t.ok('smoke: Show more adds rows', (await rows()) > n1, await rows()); }
  await s.page.getByRole('button', { name: 'Owned only' }).click(); await s.page.waitForTimeout(300);
  t.ok('smoke: Owned only is pressed', (await s.page.getByRole('button', { name: 'Owned only, selected' }).count()) === 1);
  await s.page.locator('#meta-paste').fill('1. Dunsparce\n- Pyroar\nnotamon');
  await s.page.waitForTimeout(300);
  const txt = await s.page.locator('[data-pvp-meta]').innerText();
  t.ok('smoke: the pasted list is compared', /3 names, [1-9] flagged/.test(txt) && /did not mention/.test(txt), txt.slice(-300));
  t.eq('smoke: the pasted text stays out of synced state', await s.logic(l => l.SYNC_KEYS().includes('metaPaste')), false);
  t.eq('smoke: still no setState during render', await s.page.evaluate(() => window.__bad), 0);
  t.eq('smoke: no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
