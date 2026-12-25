#!/usr/bin/env node
/* Audit r13: cups without a PvPoke table name legal opponents only; unbuilt copies say so; the Mega Meta has no empty sections;
 * PLAY TODAY says when it cannot be played and counts evolve candy; the Box search combines terms. */
process.env.QA_PIN = process.env.QA_PIN || '2026-12-25T12:00:00Z';
const path = require('path');
const fs = require('fs');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();
const feed = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'feed.json'), 'utf8'));
// The cups are copied here so a feed refresh cannot move this test.
const CUPS = {
  love: { allow: ['wigglytuff', 'clefable', 'lickitung', 'chansey', 'porygon', 'flaaffy', 'jigglypuff', 'slowbro', 'charizard', 'vileplume', 'kingler', 'electrode'] },
  jungle: { types: ['normal', 'grass', 'electric', 'poison', 'ground', 'flying', 'bug', 'dark'] }
};
const MEGA_FEED = { ...feed, gbl: [{ start: '2026-12-22T21:00:00.000Z', end: '2026-12-29T21:00:00.000Z', season: 'S', leagues: [{ name: 'Master League: Mega Edition', cp: 10000, mega: true, cup: { ban: ['ditto', 'shedinja'] }, pvpoke: 'mega@10000' }] }] };

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: MEGA_FEED, pinTiers: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();
  await s.page.waitForFunction(() => !!window.__qaFindLogic().state.lazyMech);
  const wait = () => s.page.waitForTimeout(700);

  // 1. Cup opponents. Every candidate is rated a ready S, so only the cup decides which opponents may be named.
  const cups = await s.logic((l, CUPS) => {
    const m = l.mechanics, keep = { r: l.effectiveRosterForMatch, a: l.pvpAssess, n: l.needsAppraisal, b: l.inBand, g: l.gradeStanding };
    const names = ['Wigglytuff', 'Clefable', 'Lickitung', 'Chansey', 'Porygon', 'Flaaffy', 'Vileplume', 'Kingler', 'Electrode', 'Raticate', 'Furret', 'Noctowl'];
    l.effectiveRosterForMatch = () => names.map((name, i) => ({ idx: 'c' + i, name, dex: m.resolveDexByName(name), cp: 1490, form: '' }));
    l.pvpAssess = () => ({ tier: 'S', tierRank: 0, tierScore: 90, rank: 99, movesOk: true, missing: [], wanted: [] });
    l.needsAppraisal = () => false; l.inBand = () => true; l.gradeStanding = null;
    const out = {};
    Object.keys(CUPS).forEach(k => {
      const cup = CUPS[k], eligible = p => l.cupAllowsSpecies(cup, p.name, '', String(m.speciesInfo(p.name, '').types).split(','));
      eligible.memoTag = 'test-' + k; eligible.cup = cup;
      const team = l.pvpTeamFor('great', eligible), ids = new Set(), illegal = [];
      team.members.forEach(c => c.mu.counters.concat(c.mu.matchups).forEach(o => ids.add(o.id)));
      ids.forEach(id => {
        const parts = id.replace(/_shadow$/, '').split('_'), info = m.speciesInfo(parts.join('_'), '') || m.speciesInfo(parts[0], parts.slice(1).join('_'));
        if (cup.allow ? cup.allow.indexOf(parts[0]) < 0 : info && !info.types.some(x => cup.types.indexOf(String(x).toLowerCase()) >= 0)) illegal.push(id);
      });
      out[k] = { n: ids.size, illegal };
    });
    Object.assign(l, { effectiveRosterForMatch: keep.r, pvpAssess: keep.a, needsAppraisal: keep.n, inBand: keep.b, gradeStanding: keep.g });
    return out;
  }, CUPS);
  t.eq('1 Love Cup names no illegal opponent', cups.love.illegal, []);
  t.eq('1 Jungle Cup names no illegal opponent', cups.jungle.illegal, []);
  t.ok('1 and legal opponents are still listed', cups.jungle.n > 0, cups);

  // 2. Unbuilt copies in Build your own and in a saved team.
  const build = await s.logic(l => {
    const m = l.mechanics, mon = (idx, name, cp, to) => ({ idx, name, dex: m.resolveDexByName(name), cp, form: '', atkIV: 0, defIV: 15, staIV: 15, ivMeasured: true, lvlMin: 15, lvlMax: 15, great: { rankPct: 95, evolvesTo: to } });
    const roster = [mon('u1', 'Meltan', 380, 'Melmetal'), mon('u2', 'Tinkatink', 269, 'Tinkaton'), mon('u3', 'Clefairy', 170, 'Clefable')];
    const was = l.state.pvpBuild;
    l.state.pvpBuild = { league: 'great', picks: [] };
    const rows = l.pvpBuildView('great', null, roster, () => null).rows.map(r => r.line);
    l.state.pvpBuild = was;
    const keep = l.effectiveRosterForMatch, st = l.state.roster;
    l.effectiveRosterForMatch = () => roster; l.state.roster = roster;
    const saved = l.savedTeamView({ id: 't', name: 'T', league: 'great', members: roster.map(p => ({ name: p.name, idx: p.idx, cp: p.cp, ref: l.monRef(p) })) }).mons.map(x => x.label);
    l.effectiveRosterForMatch = keep; l.state.roster = st;
    const card = window.ScoutSquad && window.ScoutSquad.status(l, { p: roster[0] }, 'great');
    return { rows, saved, card };
  }).catch(e => ({ rows: [], saved: [], card: String(e) }));
  t.ok('2 the picker says evolve first', build.rows.length === 3 && build.rows.every(x => /evolve/.test(x)), build);
  t.ok('2 the saved team says evolve first', build.saved.length === 3 && build.saved.every(x => /CP \u00b7 evolve/.test(x)), build);
  t.ok('2 the squad card line carries CP and the step', /evolve.* \u00b7 380 CP/.test(build.card || ''), build.card);

  // 3. Live Mega week: the Meta tab has no empty sections.
  await s.set({ tab: 'pvp', league: 'season', pvpView: 'meta' }); await wait();
  const meta = await s.page.evaluate(() => (document.querySelector('[data-pvp-meta]') || {}).innerText || '');
  t.ok('3 Mega Meta shows its note and Your best 3, no empty sections or chips', /Mega editions rank Mega forms/.test(meta) && /YOUR BEST 3/i.test(meta) && !/META SPECIES|IDEAL 3|Owned only/i.test(meta), meta.slice(0, 600));
  await s.set({ league: 'great' }); await wait();
  const gm = await s.page.evaluate(() => (document.querySelector('[data-pvp-meta]') || {}).innerText || '');
  t.ok('3 Great League Meta keeps them', /META SPECIES/i.test(gm) && /IDEAL 3/i.test(gm) && /Owned only/.test(gm), gm.slice(0, 600));

  // 4. PLAY TODAY.
  const play = await s.logic(l => {
    const S = window.ScoutSquad; if (!S) return null;
    const mm = l.mechanics, p = { idx: 'm', name: 'Meltan', dex: mm.resolveDexByName('Meltan'), cp: 380, atkIV: 15, defIV: 15, staIV: 15, ivMeasured: true, lvlMin: 15, lvlMax: 15, great: { rankPct: 99, evolvesTo: 'Melmetal' } };
    const m = ok => ({ a: { movesOk: ok } });
    return { cost: S.cost(l, { p: l.withMasterRank([p])[0] }, 'master'), titles: [S.readyTitle({ short: true, members: [] }), S.readyTitle({ members: [m(true), m(false), m(true)] }), S.readyTitle({ members: [m(true), m(true), m(true)] })] };
  });
  t.ok('4 the L40 cost counts the 400 evolve candy', !!play && /\(400 to evolve\)/.test(play.cost), play);
  t.eq('4 the card says when it cannot be played', play && play.titles, ['PLAY TODAY: NOT YET', 'PLAY TODAY: MOVES MISSING', 'PLAY TODAY']);

  // 5. Combined search.
  const found = await s.logic((l, qs) => {
    const R = [
      { idx: 'wf', name: 'Squirtle', dex: 7, type: 'water', atkIV: 15, defIV: 15, staIV: 15 },
      { idx: 'w', name: 'Poliwag', dex: 60, type: 'water', atkIV: 1, defIV: 1, staIV: 1, shiny: true },
      { idx: 'f', name: 'Vulpix', dex: 37, type: 'fire', atkIV: 1, defIV: 1, staIV: 1 },
      { idx: 'sl', name: 'Mewtwo', dex: 150, type: 'psychic', shiny: true, atkIV: 1, defIV: 1, staIV: 1 },
      { idx: 'sd', name: 'Dratini', dex: 147, type: 'dragon', shadowPurified: '1', quickMove: 'Dragon Breath' },
      { idx: 'claw', name: 'Gengar', dex: 94, type: 'ghost', quickMove: 'Shadow Claw' },
      { idx: 'mm', name: 'Mr. Mime', dex: 122, type: 'psychic' }
    ];
    return qs.map(q => { const f = l.rosterSearchPredicate(q, R); return R.filter(p => !f || f(p)).map(p => p.idx); });
  }, ['water&4*', 'water,fire', 'shiny legendary', 'shadow dragon', 'water,fire&!shiny', 'water;fire & shiny', 'shadow claw', 'mr mime', 'water&']);
  [['water&4*', ['wf']], ['water,fire', ['wf', 'w', 'f']], ['shiny legendary', ['sl']], ['shadow dragon', ['sd']], ['water,fire&!shiny', ['wf', 'f']], ['water;fire & shiny', ['w']], ['shadow claw', ['claw']], ['mr mime', ['mm']], ['water&', ['wf', 'w']]]
    .forEach(([q, want], i) => t.eq('5 search "' + q + '"', found[i], want));

  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
