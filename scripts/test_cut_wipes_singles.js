#!/usr/bin/env node
/**
 * test_cut_wipes_singles.js - the Keep-best cut panel also warns when the cut releases the ONLY copy of a species
 * (cutWipedSpecies covers 2+ copies; cutWipedSingles covers one). The headline and the multi-copy warning are unchanged.
 * USAGE: node scripts/test_cut_wipes_singles.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const Sim = makeClass(SRC, ['cutWipedSingles'], {});
const has = typeof Sim.prototype.cutWipedSingles === 'function';
t.ok('S0 helper exists', has);
const P = (idx, name, dex, form) => ({ idx, name, dex, form: form || '' });
const roster = [P(1, 'Aggron', 306), P(2, 'Aggron', 306), P(3, 'Mew', 151), P(4, 'Rattata', 19), P(5, 'Rattata', 19, 'Alolan'), P(6, 'Pidgey', 16), P(7, 'Pidgey', 16)];
const shown = [1, 2, 3, 5, 6].map(i => ({ p: roster[i - 1] }));   // both Aggron, Mew, Alolan Rattata, one of two Pidgey
const r = has ? new Sim().cutWipedSingles(roster, shown) : null;
t.eq('S1 only single-copy species on the cut list are named, A to Z', r && r.map(x => x.name), ['Mew', 'Rattata (Alolan)']);
t.eq('S2 nothing shown, nothing named', has ? new Sim().cutWipedSingles(roster, []) : null, []);
t.ok('S3 cutPlan uses it with a typeof guard and a wording line', /typeof this\.cutWipedSingles === 'function'/.test(SRC) && /their only copy on the cut list/.test(SRC));
t.exit();
