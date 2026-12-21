#!/usr/bin/env node
/**
 * test_fresh_limits.js - the meta list's "stale" line follows DATA_FRESH_LIMITS (pokemon-mechanics.js), the table Settings > Diagnostics uses,
 * instead of a second hard-coded 10.
 *   I1 with the shipped table the limit is still 10 days (the existing pins)   I2 with the meta row's "old" limit changed in the source, the meta note moves with it
 * USAGE: node scripts/test_fresh_limits.js     MECH_SRC=<path> runs it on another copy of pokemon-mechanics.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { checker } = require('./lib/testkit');
const t = checker();
const SRC = fs.readFileSync(process.env.MECH_SRC || path.join(__dirname, '..', 'pokemon-mechanics.js'), 'utf8');
const load = code => { const ctx = { window: { dispatchEvent: () => {} }, Event: function () {}, console }; vm.createContext(ctx); vm.runInContext(code, ctx); return ctx.window.PokemonMechanics; };
const ROW = "['meta', 'Meta list', 'd', 10, 24]";
t.ok('the meta row is in the source as expected', SRC.includes(ROW));
const sig = asof => ({ asof, pvpokeAsOf: '2026-12-13', leagues: {} });
const st = (m, age) => { const d = new Date(Date.parse('2026-12-20') - age * 864e5).toISOString().slice(0, 10); return m.metaSignalsFreshness(sig(d), '2026-12-20'); };
{
  const m = load(SRC);
  t.eq('I1 default: 10 days is fine, 11 is stale', [st(m, 10).stale, st(m, 11).stale], [false, true]);
  t.eq('I1 the warning names 10 days', st(m, 11).staleLine, 'The sim and trend hints are over 10 days old.');
}
{
  const m = load(SRC.replace(ROW, "['meta', 'Meta list', 'd', 14, 30]"));
  t.eq('I2 the table says 14: 12 days is no longer stale, 15 is', [st(m, 12).stale, st(m, 15).stale], [false, true]);
  t.eq('I2 the warning names the table\'s number', st(m, 15).staleLine, 'The sim and trend hints are over 14 days old.');
  t.eq('I2 an explicit maxDays still wins', m.metaSignalsFreshness(sig('2026-12-10'), '2026-12-20', 5).stale, true);
}
t.exit();
