#!/usr/bin/env node
/**
 * test_form_settled.js - REGIONAL FORM review lists only Pokemon the scan does not settle: a type read that belongs to one
 * form, held and fitting CP/HP, is not asked about. Real method source is taken from the shipped file.
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker(), m = loadMechanics();
function body(sig) {
  const i = SRC.indexOf(sig), open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state) {
  const ctx = { mechanics: m, state: state || {}, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}

const mon = (idx, name, dex, cp, hp, type, form, extra) => ({ idx, name, dex, cp, hp, type, form, ...extra });
const roster = [
  mon(1, 'Exeggutor', 103, 3003, 182, 'Grass / Dragon', 'alola'),
  mon(2, "Farfetch'd", 83, 879, 89, 'Fighting', 'galarian'),
  mon(3, "Farfetch'd", 83, 879, 89, 'Normal / Flying', null),   // CP/HP do not fit the form the type names
  mon(4, 'Exeggutor', 103, 3003, 182, 'Grass / Dragon', null),  // the type names another form than the one held
  mon(5, 'Exeggutor', 103, 3003, 182, '', 'alola'),             // no type read
];
const names = ['formSettledByScan', 'bulkFormPending', 'formKeyOf', 'bulkFormFits', 'bulkFormOptionsFor', 'formMismatchOf'];
const ctx = make(names, { effectiveRosterForMatch: () => roster, ivsOf: () => null }, {});
t.eq('only the doubtful are listed', ctx.bulkFormPending().map((p) => p.idx).sort(), [3, 4, 5]);
t.exit();
