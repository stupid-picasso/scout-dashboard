#!/usr/bin/env node
/**
 * test_squad_why_forms.js - the Battle League card asks squadWhy about a species label that can carry a form ("Morpeko Full Belly").
 * The roster keeps name and form apart, so a plain name match said "You do not own one." for a Pokemon the player has.
 * Extracts the real squadWhy from Scout Dashboard.dc.html (like scripts/test_grid_reconcile.js).
 *
 * USAGE: node scripts/test_squad_why_forms.js
 */
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
const roster = [];
const ctx = { mechanics: {}, effectiveRosterForMatch: () => roster, needsAppraisal: () => true };
ctx.squadWhy = new Function('leagueKey', 'eligible', 'tableKey', 'species', 'team', body('squadWhy(leagueKey, eligible, tableKey, species, team) {')).bind(ctx);

let pass = 0;
const failures = [];
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) pass++; else failures.push('  ' + name + '\n    expected: ' + e + '\n    actual:   ' + a);
}
const NOT_OWNED = 'You do not own one.';
const why = (list, species, team) => { roster.length = 0; roster.push(...list); return ctx.squadWhy('great', null, 'great', species, team || null); };
const mon = (name, form) => ({ idx: name + form, name, form: form === undefined ? '' : form });

check('exact name still matches', why([mon('Azumarill')], 'Azumarill') !== NOT_OWNED, true);
check('another species is not owned', why([mon('Azumarill')], 'Medicham'), NOT_OWNED);
check('a copy with no recorded form owns "Morpeko Full Belly"', why([mon('Morpeko', '')], 'Morpeko Full Belly') !== NOT_OWNED, true);
check('a copy recorded as Full Belly owns it', why([mon('Morpeko', 'Full Belly')], 'Morpeko Full Belly') !== NOT_OWNED, true);
check('a copy recorded as Full_Belly owns it', why([mon('Morpeko', 'full_belly')], 'Morpeko Full Belly') !== NOT_OWNED, true);
check('a Hangry copy does not own the Full Belly label', why([mon('Morpeko', 'Hangry')], 'Morpeko Full Belly'), NOT_OWNED);
check('a Galarian copy owns "Darmanitan Galarian Standard"', why([mon('Darmanitan', 'Galarian')], 'Darmanitan Galarian Standard') !== NOT_OWNED, true);
check('a normal-form copy counts for the labelled form', why([mon('Darmanitan', 'Normal')], 'Darmanitan Galarian Standard') !== NOT_OWNED, true);
check('Mew is not Mewtwo', why([mon('Mew')], 'Mewtwo'), NOT_OWNED);
check('Mewtwo is not Mew', why([mon('Mewtwo')], 'Mew'), NOT_OWNED);
const m = mon('Morpeko', '');
check('a squad member with no form counts as in the squad', why([m], 'Morpeko Full Belly', { members: [{ p: m, a: { rank: 97 } }] }), 'In your squad (97% IV rank).');

if (failures.length) {
  console.error('FAIL ' + failures.length + ' (passed ' + pass + ')\n' + failures.join('\n'));
  process.exit(1);
}
console.log('squad why forms: ' + pass + ' checks passed');
