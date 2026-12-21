#!/usr/bin/env node
/** test_hidden_power_league.js - Hidden Power type per league (Great / Ultra), from the pinned PvPoke tier fixture, with the species type as the
 *  fallback (cups, other leagues). Regigigas: rock in Great, ice in Ultra and as a shadow. */
const fs = require('fs'), path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');
const m = loadMechanics(), t = checker();
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pvp_tiers_pinned.json'), 'utf8'));
const id = (n, sh, lg) => (m.pvpMovesetFor(n, sh, lg, '') || {}).fastId;
t.eq('Regigigas Great is rock', id('Regigigas', false, 'great'), 'hidden_power_rock');
t.eq('Regigigas Great shadow is ice', id('Regigigas', true, 'great'), 'hidden_power_ice');
t.eq('Regigigas Ultra is ice', id('Regigigas', false, 'ultra'), 'hidden_power_ice');
t.eq('Regigigas Ultra shadow is ice', id('Regigigas', true, 'ultra'), 'hidden_power_ice');
// every typed Hidden Power in the fixture is what pvpMovesetFor names
['great', 'ultra'].forEach(lg => Object.entries(fx[lg]).forEach(([sp, e]) => [['moves', false], ['shadowMoves', true]].forEach(([k, sh]) => {
  const mv = e[k]; if (!mv || !/^hidden power /.test(mv)) return;
  const want = 'hidden_power_' + mv.split('|')[0].replace('hidden power ', '');
  const got = id(sp, sh, lg);
  if (got !== undefined) t.eq(lg + ' ' + sp + (sh ? ' shadow' : ''), got, want);
})));
t.exit();
