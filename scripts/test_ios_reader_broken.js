#!/usr/bin/env node
/**
 * test_ios_reader_broken.js - faults from the owner's 1000-Pokemon import: broken caught headings, "Vise Grip",
 * Eternatus with no Max Move tiles, and half read copies of a Pokemon already in the list.
 */
const path = require('path');
const { checker, REPO } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker();

const W = 1206, H = 2622;
const line = (text, x, y, w = 0.25, h = 0.018) => ({ t: text, x, y, w, h });
const top = (cp, name, hp, kg, m) => [line('CP' + cp, 0.36, 0.09, 0.2), line(name, 0.3, 0.43, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.35, 0.49, 0.3),
  line(kg, 0.1, 0.55, 0.16), line(m, 0.74, 0.55, 0.13)];
const fresh = () => { const r = createReader(); r.setData({ species: {}, cpm: [], fast: ['bite', 'rock smash'], charged: ['vice grip', 'crunch'] }); return r; };
const feed = (r, lines, n = 3) => { let out; for (let i = 0; i < n; i++) out = r.feed(lines, W, H); return out; };

const whole = [line('CAUGHT AT A MAX BATTLE', 0.19, 0.67, 0.42), line('West Haven, CT, United States', 0.19, 0.7, 0.5), line('11/11/2026', 0.19, 0.74, 0.17)];
const heading = (text) => createReader().parse([line(text, 0.19, 0.8, 0.45)], W, H).caught;
for (const [seen, right] of [['CAUGHT AT A MA TLE', 'CAUGHT AT A MAX BATTLE'], ['CAUGHT AT A MA ITLE', 'CAUGHT AT A MAX BATTLE'],
  ['CAUGHT THROUGHA PGO PASS', 'CAUGHT THROUGH A GO PASS'], ['CAUGHT THROU SO PASS', 'CAUGHT THROUGH A GO PASS'],
  ['CAUGHT DURING › RESEARCH', 'CAUGHT DURING RESEARCH']]) t.eq(seen, heading(seen), right);

// A broken heading read first, without its date, must not shut out the whole box read after it.
for (const [label, broken, full] of [['unknown break', 'CAUGHT AT A XX TLE', 'CAUGHT AT A MAX BATTLE'], ['research kind filled in later', 'CAUGHT DURING RESEARCH', 'CAUGHT DURING FIELD RESEARCH']]) {
  const r = fresh();
  feed(r, top(258, 'Machop', 80, '19.5kg', '0.8m'));
  feed(r, [line(broken, 0.19, 0.94, 0.3), line('West Haven, CT, United States', 0.19, 0.97, 0.5)], 1);
  const out = feed(r, [line(full, 0.19, 0.67, 0.5), whole[1], whole[2]], 2);
  t.eq(label + ': date', out.date, '11/11/2026');
  t.eq(label + ': heading', out.caught, full);
}

const moves = fresh().parse([line('GYMS & RAIDS', 0.24, 0.4), line('Vise Grip', 0.13, 0.5)], W, H).charged;
t.eq('Vise Grip is Vice Grip', moves, ['Vice Grip']);

const max = (name) => { const r = fresh(); feed(r, top(1865, name, 145, '1325.17kg', '23.28m')); return feed(r, [line('Dynamax', 0.43, 0.6, 0.19)], 2); };
t.eq('Eternatus has no tiles to wait for', max('Eternatus').maxDone, true);
t.eq('another Dynamax still waits', max('Krabby').maxDone, false);

// Half reads: top only, with one value wrong, of a Pokemon read in full.
const rows = (full, half) => {
  const r = fresh();
  feed(r, top(...full));
  feed(r, [line('GYMS & RAIDS', 0.24, 0.4), line('Bite', 0.13, 0.45), line('Crunch', 0.13, 0.5), ...whole], 2);
  feed(r, top(...half));
  feed(r, top(700, 'Magmar', 89, '28.57kg', '0.98m'));
  return r.text().split('\n').filter((l) => l.startsWith(full[1] + ','));
};
t.eq('half copy with a wrong height', rows([443, 'Pumpkaboo', 78, '14.29kg', '0.71m'], [443, 'Pumpkaboo', 78, '14.29kg', '50m']).length, 1);
t.eq('half copy with one CP digit wrong', rows([1936, 'Sharpedo', 141, '44.99kg', '1.51m'], [1986, 'Sharpedo', 141, '44.99kg', '1.51m']).length, 1);
t.eq('a second Pokemon of the species stays', rows([1936, 'Sharpedo', 141, '44.99kg', '1.51m'], [1500, 'Sharpedo', 120, '30.1kg', '1.2m']).length, 2);
t.exit();
