#!/usr/bin/env node
/**
 * test_little_cup_final.js - Little Cup eligibility with the PRODUCTION evoRecordFor and the real game-data mechanics (no stub of either).
 *   G1 a final stage with no evolution row (Azumarill, Venusaur, Tauros, Alolan Raichu) is not eligible
 *   G2 a species the dex does not know yet stays eligible   G3 basic species that evolve stay eligible, middle stages stay out
 *   G4 Galarian Mr. Mime (basic, its own row) is eligible while Mr. Mime (from Mime Jr.) is not   G5 Galarian Linoone (from Galarian Zigzagoon) is out
 * USAGE: node scripts/test_little_cup_final.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { loadMechanics, checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const m = loadMechanics();
const t = checker();
const EVO = ['evoRecordFor', 'evoBranchSource', 'evoBranchTable', 'evoBranchMode', 'evoBranchKey', 'evoPickOf', 'evoDefaultOf', 'evoGenderItemWait', 'evoBranchOptions', 'evoInfoFor', 'needsAppraisal', 'ivsOf', 'isShadow', 'littleCupEligible'];
const App = makeClass(SRC, EVO);
const a = new App();
a.mechanics = m; a.state = { evoTable: {}, evoPicks: {} };
const ok = (name, form) => a.littleCupEligible({ name, form: form || '' });

t.eq('G1 Azumarill, Venusaur, Tauros are out', [ok('Azumarill'), ok('Venusaur'), ok('Tauros')], [false, false, false]);
t.eq('G1 Alolan Raichu is out', ok('Raichu', 'Alolan'), false);
t.eq('G1 more final stages with no row: Charizard, Gengar, Snorlax', [ok('Charizard'), ok('Gengar'), ok('Snorlax')], [false, false, false]);
t.eq('G2 a species the dex does not know stays eligible', [ok('Zzyzxmon'), ok('')], [true, true]);
t.eq('G3 basic species that evolve are eligible', [ok('Bulbasaur'), ok('Pichu'), ok('Abra'), ok('Eevee')], [true, true, true, true]);
t.eq('G3 middle stages are out', [ok('Ivysaur'), ok('Pikachu'), ok('Kadabra')], [false, false, false]);
t.eq('G4 Galarian Mr. Mime is eligible, Mr. Mime is not', [ok('Mr. Mime', 'Galarian'), ok('Mr. Mime')], [true, false]);
t.eq('G5 Galarian Linoone is out, Galarian Zigzagoon is in', [ok('Linoone', 'Galarian'), ok('Zigzagoon', 'Galarian')], [false, true]);
t.eq('G5 a Shadow copy (no own row) is judged as the plain species', [ok('Ivysaur', 'Shadow'), ok('Bulbasaur', 'Shadow')], [false, true]);
t.exit();
