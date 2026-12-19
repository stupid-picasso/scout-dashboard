#!/usr/bin/env node
/**
 * test_hidden_power_drift.js - PVP_HIDDEN_POWER (typed Hidden Power per species) must cover every species the PvP tier tables rank with
 * "hidden power" as the fast move, and only name real types. Offline: reads the tables in pokemon-mechanics.js. Petilil is pinned by name.
 * USAGE: node scripts/test_hidden_power_drift.js
 */
const vm = require('vm');
const { checker, loadMechanicsContext } = require('./lib/testkit');
const { ctx } = loadMechanicsContext();
const t = checker();
const get = n => vm.runInContext(n, ctx);
const HP = get('PVP_HIDDEN_POWER');
const TYPES = ['bug', 'dark', 'dragon', 'electric', 'fairy', 'fighting', 'fire', 'flying', 'ghost', 'grass', 'ground', 'ice', 'normal', 'poison', 'psychic', 'rock', 'steel', 'water'];
const tables = {};
['GREAT', 'ULTRA', 'LITTLE', 'MASTER', 'MEGA'].forEach(k => { tables[k] = get('PVP_TIER_' + k); });
const cups = get('PVP_CUP_TABLES');
Object.keys(cups).forEach(k => { tables['cup:' + k] = cups[k]; });
const need = {};
Object.entries(tables).forEach(([tn, tab]) => Object.entries(tab).forEach(([row, e]) => {
  [e.moves, e.shadowMoves].forEach(mv => { if (mv && String(mv).split('|')[0] === 'hidden power') need[row.replace(/_shadow$/, '')] = tn; });
}));
t.ok('H0 the tables list at least one Hidden Power species', Object.keys(need).length > 0);
Object.entries(need).forEach(([row, tn]) => t.ok('H1 ' + row + ' (ranked in ' + tn + ') has a typed Hidden Power', !!HP[row] || !!HP[row.replace(/_/g, ' ')], HP));
Object.entries(HP).forEach(([k, v]) => t.ok('H2 ' + k + ' names a real type', TYPES.indexOf(v) >= 0, v));
t.eq('H3 Petilil is Hidden Power Grass', HP.petilil, 'grass');
t.exit();
