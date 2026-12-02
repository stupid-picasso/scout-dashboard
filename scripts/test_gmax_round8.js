#!/usr/bin/env node
/* test_gmax_round8.js - the two species the Serebii list lacked (Garbodor, Melmetal) are G-Max capable with the right move and type, and
 * their moves exist in the generated game-master move block. No network. */
const { loadMechanics } = require('./lib/testkit');
const m = loadMechanics();
let pass = 0, fail = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : (fail++, console.log('FAIL', name, 'got', JSON.stringify(got), 'want', JSON.stringify(want))); }
eq('Garbodor G-Max', m.gmaxFor('Garbodor'), { move: 'G-Max Malodor', type: 'Poison' });
eq('Melmetal G-Max', m.gmaxFor('G-Max Melmetal'), { move: 'G-Max Meltdown', type: 'Steel' });
eq('Pikachu is still G-Max capable', m.gmaxFor('Pikachu'), { move: 'G-Max Volt Crash', type: 'Electric' });
eq('a non-G-Max species is not', m.gmaxFor('Magikarp'), null);
const ids = (m.MAX_MOVE_IDS && m.MAX_MOVE_IDS.gmax) || [];
const slug = s => String(s).toLowerCase().replace(/^g-max\s+/, '').replace(/[^a-z]/g, '');
['garbodor', 'melmetal'].forEach(sp => { const mm = m.MAX_GMAX[sp]; eq(sp + ' move exists in the game-master block with the same type', !!mm && ids.some(e => e[2].replace(/^gmax_/, '').replace(/_/g, '') === slug(mm[0]) && e[1] === mm[1]), true); });
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
