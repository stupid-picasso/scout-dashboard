#!/usr/bin/env node
/**
 * test_ios_reader_variants.js - moves the game writes without their type get the species' own, and caught headings that were
 * cut or split in two stay right.
 */
const path = require('path');
const { checker, REPO, loadMechanics } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker(), m = loadMechanics();
const v = (...a) => m.variantMove && m.variantMove(...a);
t.eq('Ninetales', v('Weather Ball', 'Ninetales', ''), 'Weather Ball Fire');
t.eq('Alolan Ninetales', v('Weather Ball', 'Ninetales', 'alola'), 'Weather Ball Ice');
t.eq('Cherrim: only one form has it', v('Weather Ball', 'Cherrim', ''), 'Weather Ball Fire');
t.eq('Castform by its type', v('Weather Ball', 'Castform', '', 'Water'), 'Weather Ball Water');
t.eq('Castform with no type stays plain', v('Weather Ball', 'Castform', ''), 'Weather Ball');
t.eq('Genesect with no drive stays plain', v('Techno Blast', 'Genesect', ''), 'Techno Blast');
t.eq('another move is untouched', v('Ember', 'Ninetales', ''), 'Ember');

const W = 1206, H = 2622;
const line = (text, x, y, w = 0.25, h = 0.018) => ({ t: text, x, y, w, h });
const moves = name => { const r = createReader(); r.setData({ species: {}, cpm: [], fast: ['extrasensory'], charged: ['sacred fire', 'sacred fire plus', 'sacred fire plus plus'] });
  return r.parse([line('GYMS & RAIDS', 0.24, 0.4), line(name, 0.13, 0.5)], W, H).charged; };
t.eq('Sacred Fire++', moves('Sacred Fire++'), ['Sacred Fire Plus Plus']);
t.eq('Sacred Fire+', moves('Sacred Fire+'), ['Sacred Fire Plus']);

const parse = lines => createReader().parse(lines, W, H).caught;
t.eq('a heading in two pieces', parse([line('D RESEARCH', 0.54, 0.95, 0.19), line('CAUGHT DURINO', 0.19, 0.951, 0.26)]), 'CAUGHT DURING RESEARCH');
t.eq('a heading cut short', parse([line('CAUGHT THROUGI', 0.19, 0.8, 0.3)]), 'CAUGHT THROUGH A GO PASS');
const r = createReader();
const top = [line('CP993', 0.36, 0.09, 0.2), line('Magmar', 0.3, 0.43, 0.4, 0.035), line('89 / 89 HP', 0.35, 0.49, 0.3), line('28.57kg', 0.1, 0.55, 0.16), line('0.98m', 0.74, 0.55, 0.13)];
for (let i = 0; i < 3; i++) r.feed(top, W, H);
r.feed([line('CAUGHT THROUGH A GO PASS', 0.19, 0.8, 0.47)], W, H);
const after = r.feed([line('CAUGHT THROUGH A', 0.19, 0.7, 0.3), line('West Haven, CT, United States', 0.19, 0.73, 0.5)], W, H);
t.eq('a cut heading with a place keeps the whole heading', after.caught, 'CAUGHT THROUGH A GO PASS');
t.exit();
