#!/usr/bin/env node
/** test_hidden_power_sim.js — the PvP simulator only has typed Hidden Power ids ("hidden_power_ice"), but the tier table collapses the move
 *  to "hidden power" (pinned by test_pvp_fixes). pvpMovesetFor now also returns fastId, the typed id PvPoke ranks the species with,
 *  so Reuniclus / Duosion / Solosis / Regigigas get a simulated fighter instead of none. */
const { loadMechanics, checker } = require('./lib/testkit');
const m = loadMechanics();
const t = checker();
const WANT = { Reuniclus: 'hidden_power_fighting', Duosion: 'hidden_power_psychic', Solosis: 'hidden_power_psychic' };
Object.entries(WANT).forEach(([n, id]) => {
  const ms = m.pvpMovesetFor(n, false, 'great', '');
  t.eq(n + ' moveset keeps the collapsed text', ms && ms.fast, 'hidden power');
  t.eq(n + ' moveset names the typed Hidden Power', ms && ms.fastId, id);
});
t.eq('Regigigas Great is rock', (m.pvpMovesetFor('Regigigas', false, 'great', '') || {}).fastId, 'hidden_power_rock');
t.eq('Regigigas Ultra League resolves too', (m.pvpMovesetFor('Regigigas', false, 'ultra', '') || {}).fastId, 'hidden_power_ice');
t.eq('a shadow Duosion resolves to the same type', (m.pvpMovesetFor('Duosion', true, 'great', '') || {}).fastId, 'hidden_power_psychic');
t.eq('a moveset without Hidden Power has no fastId', (m.pvpMovesetFor('Azumarill', false, 'great', '') || {}).fastId, undefined);
const ms = m.pvpMovesetFor('Reuniclus', false, 'great', '');
const base = m.BASE_STATS[Object.keys(m.BASE_STATS).find(k => /reuniclus/i.test(k))] || [214, 148, 242];
const f = m.pvpSimFighterFor(base, [0, 15, 15], 'great', false, ['Psychic'], ms.fastId || ms.fast, ms.charged);
t.ok('the typed id builds a simulator fighter', f && f.fast && f.fast[0] === 'Fighting', f && f.fast);
t.eq('the untyped text still builds none (type unknowable)', m.pvpSimFighterFor(base, [0, 15, 15], 'great', false, ['Psychic'], 'hidden power', ms.charged), null);
t.exit();
