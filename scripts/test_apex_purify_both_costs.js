#!/usr/bin/env node
/**
 * test_apex_purify_both_costs.js - no Apex form is ever stored on a Pokemon, so for Lugia and Ho-Oh the card shows both prices:
 * the normal one and the Apex Shadow one. purifyApexCostFor(name) gives the second; the card's cost line carries it.
 * USAGE: node scripts/test_apex_purify_both_costs.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker, loadMechanics } = require('./lib/testkit');
const { readSrc } = require('./lib/srcmembers');
const m = loadMechanics();
const SRC = readSrc();
const t = checker();
t.ok('A0 helper exported', typeof m.purifyApexCostFor === 'function');
const ap = n => (typeof m.purifyApexCostFor === 'function' ? m.purifyApexCostFor(n) : 'missing');
t.eq('A1 Lugia Apex price', ap('Lugia'), { stardust: 5000, candy: 5 });
t.eq('A2 Ho-Oh Apex price', ap('Ho-Oh'), { stardust: 5000, candy: 5 });
t.eq('A3 a species with no Apex form has none', ap('Mew'), null);
t.eq('A4 the normal price is untouched', m.purifyCostFor('Lugia', ''), { stardust: 20000, candy: 20 });
t.ok('A5 the card cost line names the Apex Shadow price', /if Apex Shadow\)/.test(SRC) && /purifyApexCostFor\(p\.name\)/.test(SRC));
t.exit();
