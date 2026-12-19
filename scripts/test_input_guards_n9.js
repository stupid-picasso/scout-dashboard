#!/usr/bin/env node
/**
 * test_input_guards_n9.js - small input guards. Before: setStardust('1e9x') stored 1, a cut target of 0 or less was accepted, a calendar line
 * longer than 75 octets was not folded, and an event with no end wrote an empty DTEND.
 *   G1 stardust text must be whole digits   G2 a cut target below 1 is refused   G3 ICS lines fold at 75 octets   G4 no empty DTEND
 * USAGE: node scripts/test_input_guards_n9.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const App = makeClass(SRC, ['setStardust', 'saveCutTarget', 'foldIcsLine'], { TextEncoder });
// icsLines holds a regex with a quote in it, which the member scanner cannot skip: cut it out by its neighbours instead.
const icsSrc = SRC.slice(SRC.indexOf('\n  icsLines(e) {') + 1, SRC.indexOf('\n  // A calendar line longer than 75 octets') ) .trim();
App.prototype.icsLines = new Function('e', icsSrc.replace(/^icsLines\(e\) \{/, '').replace(/\}\s*$/, ''));
const mk = state => { const a = new App(); a.state = { stardustBalance: null, cutTarget: 300, cutTargetDraft: '300', ...state }; a.setState = function (u) { Object.assign(this.state, u); }; return a; };
try {
  for (const [txt, want] of [['1234', 1234], ['1,234,567', 1234567], ['', null], ['1e9x', null], ['12abc', null], ['-5', null], ['500000001', null], [' 77 ', 77]]) {
    const a = mk(); a.setStardust(txt); t.eq('G1 stardust "' + txt + '"', a.state.stardustBalance, want);
  }
  for (const [draft, want] of [['250', 250], ['0', 300], ['-4', 300], ['', 300], ['12x', 300], ['1', 1]]) {
    const a = mk({ cutTargetDraft: draft }); a.saveCutTarget(); t.eq('G2 cut target "' + draft + '"', a.state.cutTarget, want);
  }
  { const a = mk({ cutTarget: 120, cutTargetDraft: '0' }); a.saveCutTarget(); t.eq('G2 a refused value puts the target in force back in the box', [a.state.cutTarget, a.state.cutTargetDraft], [120, '120']); }
  const a = mk();
  if (typeof a.foldIcsLine !== 'function') t.ok('G3 there is a line folder', false);
  else {
    const long = 'SUMMARY:' + 'Pokémon Community Day Classic '.repeat(6);
    const folded = a.foldIcsLine(long).split('\r\n');
    t.ok('G3 every folded line is at most 75 octets', folded.every(l => Buffer.byteLength(l) <= 75), folded.map(l => Buffer.byteLength(l)));
    t.ok('G3 continuation lines start with one space', folded.slice(1).every(l => l[0] === ' '));
    t.eq('G3 unfolding gives the original back', folded.map((l, i) => (i ? l.slice(1) : l)).join(''), long);
    t.eq('G3 a short line is untouched', a.foldIcsLine('DTSTART:20261220T100000'), 'DTSTART:20261220T100000');
  }
  const lines = a.icsLines({ id: 'x', name: 'Event', start: '2026-12-20T10:00:00.000', end: '' });
  t.ok('G4 an event with no end has no DTEND line', !lines.some(l => /^DTEND/.test(l)), lines);
  t.ok('G4 an event with an end still has one', a.icsLines({ id: 'x', name: 'E', start: '2026-12-20T10:00:00.000', end: '2026-12-20T11:00:00.000' }).some(l => /^DTEND:20261220T110000/.test(l)));
} catch (e) { t.ok('the checks ran without error', false, e.message); }
t.exit();
