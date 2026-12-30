#!/usr/bin/env node
/**
 * test_app_blocked.js - iPhone app: a species the game has switched off in GO Battle League (the feed's gblBlocked, or the
 * first list before a feed has one) is in no team and not in the Meta list; it comes back when the list drops it. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();

(async () => {
  const s = await session({ feed: false, width: 402, height: 874, init: () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; } });
  await s.load(CSV); await s.page.waitForTimeout(2500);
  const look = feed => s.logic((l, feed) => {
    if (feed) l.setState({ feed });
    const rows = l.pvpMetaRows('great', null, null, 1500).map(r => r.name), ideal = l.pvpIdealSquad('great', null, null, 1500);
    const pool = [{ p: { name: 'Mimikyu' }, sp: 'mimikyu|', mu: { counters: [], matchups: [] } }, { p: { name: 'Vigoroth' }, sp: 'vigoroth|', mu: { counters: [], matchups: [] } }];
    window.ScoutSquad.legal(l, null, null, 'great', pool);
    return { meta: rows.includes('Mimikyu'), ideal: ideal.members.some(m => /mimikyu/i.test(m.name)), own: pool.map(r => r.p.name), rows: rows.length };
  }, feed);
  const before = await look(null);
  t.eq('switched off: not in the Meta list, the ideal team or your own', [before.meta, before.ideal, before.own], [false, false, ['Vigoroth']]);
  t.ok('the Meta list is still there', before.rows > 20, before.rows);
  const feed = species => ({ events: [], gbl: [], fetchedAt: '2030-01-01T00:00:00Z', gblBlocked: { species } });
  const after = await look(feed([])); await s.page.waitForTimeout(500);
  t.eq('the game switches it back on: it returns', [after.meta, after.own], [true, ['Mimikyu', 'Vigoroth']]);
  await look(feed(['vigoroth']));
  await s.set({ tab: 'pvp' }); await s.page.waitForTimeout(2500);
  const line = await s.page.evaluate(() => { const x = document.querySelector('[data-gbl-blocked]'); return x ? x.textContent : ''; });
  t.eq('the Battle screen says who is left out', line, 'Switched off by the game for now, so left out of every team: Vigoroth.');
  const faced = await s.logic(l => { const pool = [{ p: { name: 'Vigoroth' }, sp: 'vigoroth|', mu: { counters: [{ id: 'mimikyu' }, { id: 'clefable' }], matchups: [{ id: 'morpeko_full_belly' }] } }];
    l.setState({ feed: { events: [], gbl: [], fetchedAt: '2030-01-02T00:00:00Z' } }); window.ScoutSquad.legal(l, null, null, 'great', pool);
    return [pool[0].mu.counters.map(x => x.id), pool[0].mu.matchups.length]; });
  t.eq('nor is one named as an opponent', faced, [['clefable'], 0]);
  // Four battle-ready Pokemon just under 1500 CP.
  await s.logic(l => {
    const M = window.PokemonMechanics, iv = [0, 14, 14];
    l.setState({ addedPokemon: [['Quagsire', 195], ['Altaria', 334], ['Vigoroth', 288], ['Azumarill', 184]].map(([name, dex], i) => {
      const b = M.BASE_STATS[dex], cpOf = m => M.cpAt(b[0] + iv[0], b[1] + iv[1], b[2] + iv[2], m);
      const level = Math.max(...Object.keys(M.CPM).map(Number).filter(x => cpOf(M.CPM[x]) <= 1500));
      return { idx: 91000 + i, name, dex, cp: cpOf(M.CPM[level]), hp: M.hpAt(b[2] + iv[2], M.CPM[level]), lvlMin: level, lvlMax: level, ivs: iv, atkIV: 0, defIV: 14, staIV: 14, ivAvg: 62, ivMeasured: true };
    }) });
  });
  await s.page.waitForTimeout(1500);
  // A cup team gets a lead, a safe swap and a closer, from opponents the cup lets in; the same three are picked.
  const cup = await s.logic(l => {
    const rules = { ban: ['ditto'] }, ok = p => l.cupAllows(rules, p); ok.cup = rules;
    const t = l.pvpTeamFor('great', ok, null);
    if (!t) return null;
    const zero = t.members.map(m => l.pvpSimRowsAt(m, 'great', 0)), roles = t.rows ? l.pvpSimRoles(t.rows, zero) : [];
    const none = { ban: ['ditto'], types: ['fire'] }, only = p => true; only.cup = none;
    const few = l.pvpTeamFor('great', only, null);
    return { roles: roles.map(r => r.role), reasons: roles.map(r => r.reason), legal: t.rows && t.rows[0].mask.filter(Boolean).length, fire: few && few.rows ? few.rows[0].mask.filter(Boolean).length : 0 };
  });
  t.ok('the roster makes a cup team', !!cup, cup);
  t.eq('with its three roles', cup && cup.roles, ['LEAD', 'SAFE SWAP', 'CLOSER']);
  t.ok('counted against the legal opponents only', !!cup && cup.legal > 10 && cup.reasons.every(x => !/ of 60/.test(x) || cup.legal === 60) && cup.fire < cup.legal, cup);
  // The same answer everywhere: a cup that bans nothing the roster has gives the open league's team, an alternative team is
  // simulated too, and a saved team of the live cup can be tested.
  const same = await s.logic(l => {
    const ids = t => t && t.members.map(m => m.p.name).sort();
    const rules = { ban: ['ditto'] }, cup = p => l.cupAllows(rules, p); cup.cup = rules;
    const open = l.pvpTeamFor('great'), other = l.pvpTeamFor('great', p => p.name !== 'Registeel');
    l.seasonLeague = () => ({ name: 'Test Cup', league: 'great', cup: rules, tableKey: null });
    const found = open.members.map(m => m.p);
    return { open: ids(open), cup: ids(l.pvpTeamFor('great', cup, null)), alt: !!(other && other.rows), saved: !!l.teamTestView({ league: 'great', cup: 'Test Cup', members: found.map(p => ({ name: p.name })) }, found).grid };
  });
  t.eq('the same rules give the same team', same.cup, same.open);
  t.eq('alternative teams are simulated, and a saved cup team is tested', [same.alt, same.saved], [true, true]);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
