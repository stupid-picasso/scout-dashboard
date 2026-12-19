#!/usr/bin/env node
/** test_hidden_power_raid.js — Hidden Power is typed Normal in the move table only as a placeholder (its real type is the Pokemon's
 *  own roll). It must not earn the same-type bonus, or Regigigas / the Porygon line read ~12% too strong in raidRating. */
const { loadMechanics, checker } = require('./lib/testkit');
const m = loadMechanics();
const t = checker();
const A = m.AUTHORITATIVE_MOVES, hp = A['hidden power'], zen = A['zen headbutt'], hyper = A['hyper beam'];
const regi = m.BASE_STATS[Object.keys(m.BASE_STATS).find(k => /regigigas/i.test(k))] || [287, 210, 221];
const ivs = [15, 15, 15];

const dmgSame = m.moveDamage(hp, 200, ['Normal'], ['Normal'], 100);
const dmgNone = m.moveDamage(hp, 200, [], ['Normal'], 100);
t.eq('Hidden Power gets no same-type bonus on a Normal Pokemon', dmgSame, dmgNone);
const withNormal = m.raidRating(regi, ivs, 40, hp, hyper, { ownTypes: ['Normal'] });
const withNone = m.raidRating(regi, ivs, 40, hp, hyper, { ownTypes: [] });
// Hyper Beam is Normal too, so only its bonus remains: compare against a fast move whose bonus is real.
const fastOnly = (own) => m.cycleDps(regi, ivs, 40, hp, hyper, { ownTypes: own });
const expectNoFastBonus = (() => { const atk = (regi[0] + 15) * m.CPM[40]; const f = m.moveDamage(hp, atk, [], undefined, undefined), c = m.moveDamage(hyper, atk, ['Normal'], undefined, undefined);
  const n = Math.ceil(hyper.energy / hp.energy); return (n * f + c) / (n * hp.durationMs + hyper.durationMs) * 1000; })();
t.ok('raid DPS counts the Normal charged move bonus but not the Hidden Power one', Math.abs(fastOnly(['Normal']) - expectNoFastBonus) < 1e-9, [fastOnly(['Normal']), expectNoFastBonus]);
t.ok('a real same-type fast move still gets its bonus (Zen Headbutt, Psychic)', m.moveDamage(zen, 200, ['Psychic'], [], 100) > m.moveDamage(zen, 200, [], [], 100));
t.ok('raidRating is defined with Hidden Power', withNormal && withNone && withNormal.rating >= withNone.rating);
t.exit();
