#!/usr/bin/env node
/**
 * test_second_move_candy.js - the candy cost to unlock the second charged move (pokemonSettings.thirdMove.candyToUnlock), offline:
 *   C1 every species in scripts/fixtures/second_move_candy_gm.json (the 18 families with a cheaper early stage and their evolutions, real game-master values)
 *      reads the same stardust and candy through speciesInfo (thirdMoveCost / thirdMoveCandy); the 15 early stages are 25 candy
 *   C2 a regional form whose own stardust differs from the base row shows no candy (no number beats a wrong one)
 *   C3 the tip text carries stardust and candy now and as the evolved form, and the saving of both (Riolu: 25 now, 75 as Lucario, saves 50)
 *   C4 an old row without the 5th field (or without a candy on either side) falls back to the "plus candy" wording
 *   C5 SPECIES_GM rows have the 5th field and every other field is unchanged in shape
 * USAGE: node scripts/test_second_move_candy.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadMechanicsContext, checker } = require('./lib/testkit');

const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'second_move_candy_gm.json'), 'utf8')).rows;
const { m, ctx } = loadMechanicsContext();
const t = checker();

function noteFn() {
  const sig = 'secondMoveBeforeEvoNote(p, toName) {';
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('no secondMoveBeforeEvoNote');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  const self = { mechanics: m, isShadow: () => false, isPurified: () => false, evoBranchKey: () => null, evoBranchTable: () => ({}) };
  const fn = new Function('p', 'toName', SRC.slice(open + 1, j)).bind(self);
  return { fn, self };
}
const { fn: note, self } = noteFn();
const mon = (name, form) => ({ name, form: form || '', chargeMove2: '' });

// C1
const EARLY = ['Bonsly', 'Budew', 'Chingling', 'Elekid', 'Happiny', 'Magby', 'Mantyke', 'Mime Jr.', 'Munchlax', 'Riolu', 'Smoochum', 'Togepi', 'Tyrogue', 'Wynaut', 'Azurill'];
t.ok('C1 fixture has the 15 early stages', EARLY.every(n => FIX.some(r => r.name === n)));
FIX.forEach(r => {
  const i = m.speciesInfo(r.name, r.form);
  t.ok('C1 ' + r.name + (r.form ? ' (' + r.form + ')' : '') + ' ' + r.stardust + '/' + r.candy, !!i && i.thirdMoveCost === r.stardust && i.thirdMoveCandy === r.candy, i);
});
EARLY.forEach(n => t.eq('C1 ' + n + ' is 25 candy', m.speciesInfo(n, '').thirdMoveCandy, 25));
t.eq('C1 Lucario 75', m.speciesInfo('Lucario', '').thirdMoveCandy, 75);
t.eq('C1 Togetic 50', m.speciesInfo('Togetic', '').thirdMoveCandy, 50);
t.eq('C1 an unknown species has no candy', (m.speciesInfo('Nonexistentmon', '') || {}).thirdMoveCandy, undefined);

// C2: a form whose own stardust differs from the base row. The real data has none today, so one is planted in this test's own copy of the data.
const c2 = loadMechanicsContext();
vm.runInContext('SPECIES_META', c2.ctx).sneasel_hisuian = 'fighting/poison|3|75000';
t.eq('C2 Hisuian Sneasel at a different stardust than the base row: stardust is its own', c2.m.speciesInfo('Sneasel', 'Hisuian').thirdMoveCost, 75000);
t.eq('C2 ... and no candy number', c2.m.speciesInfo('Sneasel', 'Hisuian').thirdMoveCandy, null);
t.eq('C2 plain Sneasel keeps its candy', c2.m.speciesInfo('Sneasel', '').thirdMoveCandy, 50);
t.eq('C2 the real data: Hisuian Sneasel (same stardust as the base row) reads 50', m.speciesInfo('Sneasel', 'Hisuian').thirdMoveCandy, 50);

// C3
const fmtN = x => x.toLocaleString('en-US');
let n = note(mon('Riolu'), 'Lucario');
t.ok('C3 Riolu -> Lucario', typeof n === 'string' && n.startsWith('Unlock the second charged move before you evolve: 10,000 stardust and 25 candy now, 75,000 stardust and 75 candy as Lucario (saves 65,000 stardust and 50 candy).'), n);
n = note(mon('Munchlax'), 'Snorlax');
t.ok('C3 Munchlax -> Snorlax', typeof n === 'string' && n.includes('10,000 stardust and 25 candy now, 75,000 stardust and 75 candy as Snorlax (saves 65,000 stardust and 50 candy).'), n);
n = note(mon('Togepi'), 'Togetic');
t.ok('C3 Togepi -> Togetic saves 25 candy', typeof n === 'string' && n.includes('50,000 stardust and 50 candy as Togetic (saves 40,000 stardust and 25 candy).'), n);
n = note(mon('Tyrogue'), 'Hitmonlee');
t.ok('C3 Tyrogue -> Hitmonlee 75/75', typeof n === 'string' && n.includes('75,000 stardust and 75 candy as Hitmonlee (saves 65,000 stardust and 50 candy).') && !n.includes('plus candy'), n);
t.ok('C3 the rest of the note is unchanged (TM line)', /A Charged TM after evolving can still change it\.$/.test(note(mon('Riolu'), 'Lucario')));
// every fixture early stage: the tip names both candy numbers and both savings
EARLY.forEach(nm => {
  const row = FIX.find(r => r.name === nm), to = nm === 'Mime Jr.' ? 'Mr. Mime' : null;
  const s = note(mon(nm), to);
  if (typeof s === 'string') t.ok('C3 ' + nm + ' tip has "' + row.candy + ' candy now" and no "plus candy"', s.includes(row.candy + ' candy now') && !s.includes('plus candy'), s);
});

// C4: old data, no 5th field, or no candy on one side
const GM = vm.runInContext('SPECIES_GM', ctx);
const dexRiolu = m.resolveDexByName('Riolu'), dexLucario = m.resolveDexByName('Lucario');
const old = {}; [dexRiolu, dexLucario].forEach(d => { old[d] = GM[d]; GM[d] = GM[d].split('|').slice(0, 4).join('|'); });
self.mechanics = { ...m, speciesInfo: (nm, f) => { const i = m.speciesInfo(nm, f); return i && { ...i, thirdMoveCandy: null }; } };
n = note(mon('Riolu'), 'Lucario');
t.ok('C4 no candy known: old wording', typeof n === 'string' && n.includes('10,000 stardust now, 75,000 as Lucario (saves 65,000, plus candy).'), n);
self.mechanics = { ...m, speciesInfo: (nm, f) => { const i = m.speciesInfo(nm, f); return i && nm === 'Lucario' ? { ...i, thirdMoveCandy: null } : i; } };
n = note(mon('Riolu'), 'Lucario');
t.ok('C4 candy unknown only for the evolved form: old wording', typeof n === 'string' && n.includes('(saves 65,000, plus candy).'), n);
self.mechanics = m;
// the reader itself on a 4-field row: both species read null (the META path ties candy to the base row's 5th field)
const fresh = loadMechanicsContext();
const G2 = vm.runInContext('SPECIES_GM', fresh.ctx);
[dexRiolu, dexLucario].forEach(d => { G2[d] = G2[d].split('|').slice(0, 4).join('|'); });
t.eq('C4 a 4-field row gives null candy', fresh.m.speciesInfo('Riolu', '').thirdMoveCandy, null);
t.eq('C4 ... and the stardust still reads', fresh.m.speciesInfo('Riolu', '').thirdMoveCost, 10000);
Object.keys(old).forEach(d => { GM[d] = old[d]; });

// C5
const rows = Object.values(GM);
t.ok('C5 every SPECIES_GM row has 5 fields', rows.length > 900 && rows.every(r => r.split('|').length === 5), rows.filter(r => r.split('|').length !== 5).slice(0, 3));
t.ok('C5 candy is a number or empty', rows.every(r => /^\d*$/.test(r.split('|')[4])));
t.exit();
