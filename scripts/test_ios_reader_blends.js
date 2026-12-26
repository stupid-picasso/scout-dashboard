#!/usr/bin/env node
/**
 * test_ios_reader_blends.js - from the owner's 26 December scan: Morpeko's "Aura Wheel" was dropped, and three rows made of
 * two pages caught mid-swipe (Passimian, Buneary, Lotad) were kept.
 */
const path = require('path');
const { checker, REPO, loadMechanics } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });
const status = [line('9:41', 0.14, 0.03, 0.1), line('87', 0.88, 0.03, 0.05)];
const page = ({ name, cp, hp, kg, m, moves = [], caught, candy, place }) => [...status,
  ...(cp ? [line('CP' + cp, 0.5, 0.1)] : []), line(name, 0.5, 0.3, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.35, 0.3),
  line(kg + 'kg', 0.2, 0.42), line(m + 'm', 0.8, 0.42),
  ...(candy ? [line('85', 0.5, 0.48, 0.06), line(name.toUpperCase() + ' CANDY', 0.5, 0.51, 0.26)] : []),
  ...moves.map((x, i) => line(x, 0.3, 0.6 + i * 0.05)),
  ...(caught ? [line('CAUGHT IN THE WILD', 0.35, 0.8, 0.33)] : []),
  ...(place ? [line(place, 0.34, 0.825, 0.3)] : [])];
const scan = (...pages) => {
  const r = createReader();
  r.setData({ species: {}, cpm: [], fast: ['rock smash', 'spark', 'charge beam'], charged: ['brutal swing', 'crunch', 'aura wheel dark', 'aura wheel electric'] });
  pages.forEach(p => { for (let i = 0; i < 4; i++) r.feed(page(p), W, H); });
  r.flush(); return r.text();
};
const rows = csv => csv.trim().split('\n').slice(1).map(l => l.split(',').slice(0, 5).join(','));

const morpeko = { name: 'Morpeko', cp: 1252, hp: 105, kg: '4.91', m: '0.37', moves: ['Charge Beam', 'Aura Wheel'], caught: true };
t.ok('Aura Wheel is read', scan(morpeko).includes('Charge Beam,Aura Wheel'));

const passimian = { name: 'Passimian', cp: 1834, hp: 150, kg: '105.15', m: '2', moves: ['Rock Smash', 'Brutal Swing'], caught: true };
const yamper = { name: 'Yamper', cp: 433, hp: 99, kg: '13.64', m: '0.3', moves: ['Spark', 'Crunch'], caught: true };
t.eq('a second Passimian with Yamper\'s weight is no row', rows(scan(passimian, Object.assign({}, passimian, { kg: '13.64', moves: [], caught: false }), yamper)),
  ['Passimian,1834,150 / 150,105.15kg,2m', 'Yamper,433,99 / 99,13.64kg,0.3m']);

const dunsparce = { name: 'Dunsparce', cp: 66, hp: 39, kg: '8.92', m: '1.17', moves: ['Spark'], caught: true };
const buneary = { name: 'Buneary', cp: 457, hp: 76, kg: '4.39', m: '0.37', moves: ['Spark'], caught: true };
t.eq('a Buneary with Dunsparce\'s HP and height is no row', rows(scan(dunsparce, { name: 'Buneary', hp: 39, kg: '4.39', m: '1.17', candy: true }, buneary)),
  ['Dunsparce,66,39 / 39,8.92kg,1.17m', 'Buneary,457,76 / 76,4.39kg,0.37m']);

// Real twins stay: two of a species with their own weights, neither borrowed from a neighbour.
t.eq('two real Passimian stay', rows(scan(passimian, Object.assign({}, passimian, { kg: '22.1', moves: [], caught: false }), yamper)).length, 3);

// The caught box with letters covered.
const box = (...lines) => { const r = createReader(); r.setData({ species: {}, cpm: [], fast: [], charged: [] });
  return r.parse([...status, ...lines.map(([text, cy, x = 0.19]) => ({ t: text, x, y: cy - 0.011, w: 0.3, h: 0.022 }))], W, H); };
const how = head => box([head, 0.6]).caught;
t.eq('cut headings', ['CAUGHT IN THE V', 'CAUGHT AT A M TLE', 'CAUGHT THROU O PASS', 'CAUGHT AFTER TING GRUNT', 'CAUGHT DURING FRESEARCH', 'A MEGA RAID REMOTELY CAUG'].map(how),
  ['CAUGHT IN THE WILD', 'CAUGHT AT A MAX BATTLE', 'CAUGHT THROUGH A GO PASS', 'CAUGHT AFTER DEFEATING GRUNT', 'CAUGHT DURING FIELD RESEARCH', 'REMOTELY CAUGHT AT A MEGA RAID']);
t.eq('one that could mean two things stays', [how('CAUGHT IN THE'), how('CAUGHT AT A M')], ['CAUGHT IN THE', 'CAUGHT AT A M']);
const dated = (d, x) => box(['CAUGHT IN THE WILD', 0.6], ['West Haven, CT, United States', 0.625], [d, 0.65, x]).date;
t.eq('a whole date is read', dated('11/27/2026'), '11/27/2026');
t.eq('no date from year 24, or with its start covered', [dated('12/06/0024') || '', dated('1/27/2026', 0.215) || ''], ['', '']);

const wooper = (cp, place) => ({ name: 'Wooper', cp, hp: cp, kg: String(cp / 10), m: '0.4', moves: ['Spark'], place });
const placed = (...ps) => scan(...ps.map(p => Object.assign({ caught: true }, p))).split('\n').slice(1).filter(Boolean).map(l => (l.match(/"([^"]*)"/) || [])[1]);
const full = 'West Haven, CT, United States';
t.eq('a cut place is the whole one of that town', placed(wooper(100, full), wooper(101, 'West Haven, C'), wooper(102, 'West Haven, States')), [full, full, full]);
t.eq('another state is left alone', placed(wooper(100, full), wooper(101, 'West Haven, V'))[1], 'West Haven, V');

// With the move lists the web app really sends (a made-up list hid that Aura Wheel was in none of them).
const fs = require('fs'), m = loadMechanics();
const src = fs.readFileSync(path.join(REPO, 'pokemon-mechanics.js'), 'utf8');
const body = src.slice(src.indexOf('  const readerData = () => {'), src.indexOf('  // Keep or transfer: what the reader cannot work out'));
const sent = new Function('window', body + 'return readerData();')({ PokemonMechanics: m });
const real = lines => { const r = createReader(); r.setData(sent); return r.parse([...status, ...lines.map(([text, x, y]) => ({ t: text, x, y, w: 0.25, h: 0.022 }))], W, H); };
const moves = real([['Thunder Shock', 0.12, 0.6], ['Aura Wheel', 0.14, 0.65]]);
t.eq('Aura Wheel with the real app data', [moves.fast, moves.charged], ['Thunder Shock', ['Aura Wheel']]);
t.eq('a move read with a small first letter', real([['water Gun', 0.12, 0.6]]).fast, 'Water Gun');

// Max tiles: "LEVEL n" or "LOCKED" sits above the name. Our window's "MAX" below them is no level.
const max = real([['LEVEL 1', 0.14, 0.72], ['Max', 0.2, 0.76], ['Flare', 0.2, 0.78], ['LOCKED', 0.44, 0.72], ['Max Guard', 0.4, 0.76], ['Max Spirit', 0.67, 0.76], ['MAX', 0.68, 0.84]]);
t.eq('the window\'s MAX is not a spirit level', [max.maxAttackLevel, max.guardLevel, max.spiritLevel], ['1', '0', undefined]);

const sudo = { name: 'Sudowoodo', cp: 913, hp: 96, kg: '28.32', m: '1.04', moves: ['Rock Smash'], caught: true };
t.eq('a weight with its first digit covered is no second Pokemon', rows(scan(Object.assign({}, sudo, { kg: '8.32', moves: [], caught: false, candy: true }), sudo)),
  ['Sudowoodo,913,96 / 96,28.32kg,1.04m']);
t.exit();
