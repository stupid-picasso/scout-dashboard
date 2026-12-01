#!/usr/bin/env node
/**
 * test_grid_ghosts.js - tests for the grid check's ghost tiles (found in a real recording): a cut-off top row read as "Staryu" with the CP of
 * the row below, a seam that did not stitch (the same rows twice), and "powered up" pairs whose CP went down. Covers gridMerge (tolerant
 * overlap, contained frames, suspect tiles), gridReconcile (unconfirmed tiles, power-up pairs) and gridSheet.
 * Extracts the real method source from Scout Dashboard.dc.html, like scripts/test_grid_reconcile.js.
 *
 * USAGE: node scripts/test_grid_ghosts.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
const ctx = { mechanics: loadMechanics() };
ctx.costumeNorm = new Function('s', body('costumeNorm(s) {')).bind(ctx);
ctx.gridReconcile = new Function('reads', 'roster', 'header', body('gridReconcile(reads, roster, header) {')).bind(ctx);
ctx.gridMerge = new Function('frames', body('gridMerge(frames) {')).bind(ctx);
ctx.gridStrings = new Function('list', body('gridStrings(list) {')).bind(ctx);
ctx.gridSheet = new Function('res', body('gridSheet(res) {')).bind(ctx);

let pass = 0;
const failures = [];
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) pass++; else failures.push('  ' + name + '\n    expected: ' + e + '\n    actual:   ' + a);
}
const t = (name, cp) => ({ name, cp });
const mon = (name, cp) => ({ idx: name + cp + Math.random(), name, cp });
const [A, B, C, D, E, F, G, H] = ['Abra', 'Bidoof', 'Caterpie', 'Drowzee', 'Eevee', 'Feebas', 'Geodude', 'Hoothoot'].map((n, i) => t(n, 100 + i));

// ---- merge: a seam that does not stitch exactly ----
(function tolerantOverlap() {
  const ghost = t('Staryu', 999);
  const m = ctx.gridMerge([[A, B, C, D, E], [ghost, C, D, E, F]]);
  check('a misread top row is skipped and the overlap still stitches', [m.tiles, m.gaps], [[A, B, C, D, E, F], 0]);
  const x = t('Xorn', 1);
  const m2 = ctx.gridMerge([[A, B, C, D, E, F], [C, D, x, F, G]]);
  check('one different tile in the overlap still stitches', [m2.tiles, m2.gaps], [[A, B, C, D, E, F, G], 0]);
  const m3 = ctx.gridMerge([[A, B, C], [E, F, G]]);
  check('no overlap is still a gap', [m3.tiles, m3.gaps], [[A, B, C, E, F, G], 1]);
  const m4 = ctx.gridMerge([[A, B, C, D], [C, x, t('Yak', 2), t('Zed', 3)]]);
  check('one matching tile is not an overlap', m4.gaps, 1);
  const m5 = ctx.gridMerge([[A, B, C, D, E], [B, C, D, E, F]]);
  check('an exact overlap is unchanged', [m5.tiles, m5.gaps], [[A, B, C, D, E, F], 0]);
})();

(function containedFrame() {
  const m = ctx.gridMerge([[A, B, C, D, E, F, G], [B, C, D, E]]);
  check('a frame inside what was read adds nothing and is no gap', [m.tiles, m.gaps], [[A, B, C, D, E, F, G], 0]);
  const m2 = ctx.gridMerge([[A, B, C, D, E, F, G], [B, C, D, E], [F, G, H]]);
  check('the next frame still joins the real tail', [m2.tiles, m2.gaps], [[A, B, C, D, E, F, G, H], 0]);
})();

// ---- merge: suspect tiles ----
(function suspectTiles() {
  const a = ctx.gridMerge([[A, B, C, D], [E, F, G, H]]);
  check('after a jump the top row of the new stretch is suspect; the very first frame is not', a.suspect, [4, 5, 6]);
  const b = ctx.gridMerge([[A, B, C], [B, C, D]]);
  check('a stitched frame adds no suspect tiles', b.suspect, []);
  const u = ctx.gridMerge([[A, B, C], null, [D, E, F, G]]);
  check('a frame after an unread one starts a new stretch', u.suspect, [3, 4, 5]);
  check('suspect does not show in the result a caller compares', JSON.stringify(b), JSON.stringify({ tiles: b.tiles, gaps: b.gaps, failed: b.failed }));
  check('no frames, no suspects', ctx.gridMerge([]).suspect, []);
})();

// ---- reconcile: unconfirmed ----
(function unconfirmed() {
  const ghost = t('Staryu', 393), real = t('Electrike', 393);
  const r = ctx.gridReconcile([ghost, real], [mon('Electrike', 393)], null, [0]);
  check('a suspect tile nobody owns goes to the hand check, not to missing or the search', [r.unconfirmed, r.missingInApp, r.find], [[t('Staryu', 393)], [], []]);
  const r2 = ctx.gridReconcile([ghost], [mon('Staryu', 393)], null, [0]);
  check('a suspect tile the roster has is matched', [r2.unconfirmed, r2.missingInApp, r2.extraInApp], [[], [], []]);
  const r3 = ctx.gridReconcile([ghost, ghost], [], null, [0]);
  check('read once suspect and once clean it is still asked for', [r3.unconfirmed, r3.ambiguous.length, r3.find.length], [[], 1, 1]);
  const r4 = ctx.gridReconcile([ghost, ghost], [mon('Staryu', 393)], null, [0]);
  check('a twin made only by a suspect read is unconfirmed', [r4.unconfirmed, r4.ambiguous], [[t('Staryu', 393)], []]);
  const r5 = ctx.gridReconcile([ghost], [], null);
  check('no suspect list: nothing is unconfirmed', [r5.unconfirmed, r5.missingInApp], [[], [t('Staryu', 393)]]);
  const s = ctx.gridSheet(r);
  check('the sheet shows the unconfirmed tile and does not search for it', [s.sections.map(x => x.key), s.strings, s.toFind], [['unconfirmed'], [], 0]);
})();

// ---- reconcile: a power-up raises the CP ----
(function powerUps() {
  const down = ctx.gridReconcile([t('Goodra', 536)], [mon('Goodra', 3626)]);
  check('a CP that went down is not a power-up', [down.pairs, down.missingInApp, down.extraInApp], [[], [t('Goodra', 536)], [t('Goodra', 3626)]]);
  const far = ctx.gridReconcile([t('Chikorita', 862)], [mon('Chikorita', 122)]);
  check('a rise of more than 2.5 times is not a power-up', [far.pairs, far.missingInApp.length, far.extraInApp.length], [[], 1, 1]);
  const ok = ctx.gridReconcile([t('Chikorita', 300)], [mon('Chikorita', 122)]);
  check('a rise within 2.5 times is', ok.pairs, [{ name: 'Chikorita', game: 300, app: 122 }]);
  const two = ctx.gridReconcile([t('Pawniard', 120), t('Pawniard', 908)], [mon('Pawniard', 60), mon('Pawniard', 136)]);
  check('lowest app CP takes the lowest game CP above it within the range; the rest stays', [two.pairs, two.missingInApp, two.extraInApp], [[{ name: 'Pawniard', game: 120, app: 60 }], [t('Pawniard', 908)], [t('Pawniard', 136)]]);
})();

// ---- misread digits on a twin surplus (a real sheet: Darkrai 2072 read twice, the app has 2072 and 2070) ----
(function twinMisreads() {
  const r = ctx.gridReconcile([t('Darkrai', 2072), t('Darkrai', 2072)], [mon('Darkrai', 2072), mon('Darkrai', 2070)]);
  check('the second 2072 is a misread of the owned 2070', [r.misreads, r.ambiguous, r.missingInApp, r.extraInApp, r.find], [[{ name: 'Darkrai', game: 2072, app: 2070 }], [], [], [], []]);
  const n = ctx.gridReconcile([t('Ninetales', 1490), t('Ninetales', 1490), t('Ninetales', 1490)], [mon('Ninetales', 1480), mon('Ninetales', 1480), mon('Ninetales', 1490)]);
  check('two units pair one at a time', [n.misreads.length, n.ambiguous, n.missingInApp, n.extraInApp], [2, [], [], []]);
  const e = ctx.gridReconcile([t('Espurr', 706), t('Espurr', 706), t('Espurr', 706), t('Espurr', 706)], [mon('Espurr', 706)]);
  check('a twin surplus with no near app CP stays a count difference', [e.misreads, e.ambiguous], [[], [{ name: 'Espurr', cp: 706, game: 4, app: 1 }]]);
  const tie = ctx.gridReconcile([t('Pidgey', 301), t('Pidgey', 301)], [mon('Pidgey', 301), mon('Pidgey', 300), mon('Pidgey', 302)]);
  check('two equally near CPs: not guessed', [tie.misreads, tie.ambiguous.length], [[], 1]);
  check('the game tiles stay as read for the search isolation', r.game.map(g => g.name + g.cp + 'x' + g.n), ['Darkrai2072x2']);
  const s = ctx.gridSheet(r);
  check('nothing is searched for it', [s.strings, s.toFind], [[], 0]);
})();

if (failures.length) {
  console.error('FAIL ' + failures.length + ' (passed ' + pass + ')\n' + failures.join('\n'));
  process.exit(1);
}
console.log('grid ghosts: ' + pass + ' checks passed');
