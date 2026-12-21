#!/usr/bin/env node
/**
 * test_hidden_power_stored.js - PVP_HIDDEN_POWER_LEAGUE and PVP_HIDDEN_POWER (pokemon-mechanics.js) against the PvPoke data stored in the repo
 * (scripts/fixtures/pvp_tiers_pinned.json: the typed Hidden Power of each ranked species, "hidden power rock|crush grip|thunder"). Offline.
 *   J1 every typed Hidden Power the stored data has (Great and Ultra, normal and shadow) is what pvpMovesetFor names - strictly: a species the
 *      app gives no Hidden Power at all is a failure here, not a skip
 *   J2 every entry of PVP_HIDDEN_POWER_LEAGUE is backed by a stored row of the same type (a stale entry is drift too)
 *   J3 PVP_HIDDEN_POWER (the species type the cups use) is one of the types the stored data gives that species
 *   J4 the check really looked at something: the stored data has typed Hidden Power rows in both leagues and a shadow row
 * USAGE: node scripts/test_hidden_power_stored.js     MECH_SRC=<path> runs it on another copy of pokemon-mechanics.js (drift proof)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');
const t = checker();
const code = fs.readFileSync(process.env.MECH_SRC || path.join(__dirname, '..', 'pokemon-mechanics.js'), 'utf8');
const ctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console };
vm.createContext(ctx); vm.runInContext(code, ctx);
const m = ctx.window.PokemonMechanics, get = n => vm.runInContext(n, ctx);
const HP = get('PVP_HIDDEN_POWER'), HPL = get('PVP_HIDDEN_POWER_LEAGUE');
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pvp_tiers_pinned.json'), 'utf8'));

const rows = [];   // { lg, sp, shadow, type }
['great', 'ultra'].forEach(lg => Object.entries(fx[lg] || {}).forEach(([sp, e]) => [['moves', false], ['shadowMoves', true]].forEach(([k, shadow]) => {
  const mv = e[k]; if (!mv || !/^hidden power /.test(mv)) return;
  rows.push({ lg, sp, shadow, type: mv.split('|')[0].replace('hidden power ', '') });
})));
t.ok('J4 the stored data has typed Hidden Power rows in Great and in Ultra, and a shadow row', ['great', 'ultra'].every(l => rows.some(r => r.lg === l)) && rows.some(r => r.shadow), rows.length);

rows.forEach(r => {
  const got = (m.pvpMovesetFor(r.sp, r.shadow, r.lg, '') || {}).fastId;
  t.eq('J1 ' + r.lg + ' ' + r.sp + (r.shadow ? ' shadow' : ''), got, 'hidden_power_' + r.type);
});

Object.entries(HPL).forEach(([lg, map]) => Object.entries(map).forEach(([key, type]) => {
  const shadow = key.endsWith('|shadow'), sp = key.replace('|shadow', '');
  t.ok('J2 ' + lg + ' ' + key + ' = ' + type + ' is in the stored data', rows.some(r => r.lg === lg && r.sp === sp && r.shadow === shadow && r.type === type), rows.filter(r => r.sp === sp));
}));

Object.entries(HP).forEach(([sp, type]) => {
  const have = rows.filter(r => r.sp === sp).map(r => r.type);
  if (have.length) t.ok('J3 ' + sp + ' species type ' + type + ' is one the stored data gives it (' + [...new Set(have)].join('/') + ')', have.includes(type));
});
t.exit();
