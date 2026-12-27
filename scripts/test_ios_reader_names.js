#!/usr/bin/env node
/**
 * test_ios_reader_names.js - reader.js of the iOS app: a G-Max move takes its name from the species, "Community Dav" is Day,
 * and a caught box that shows no place counts as read once two frames agree and nothing covers it.
 */
const fs = require('fs'), path = require('path');
const { checker, REPO, loadMechanics } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });
const src = fs.readFileSync(path.join(REPO, 'pokemon-mechanics.js'), 'utf8');
const body = src.slice(src.indexOf('  const readerData = () => {'), src.indexOf('  // Keep or transfer: what the reader cannot work out'));
const data = new Function('window', body + 'return readerData();')({ PokemonMechanics: loadMechanics() });
const make = () => { const r = createReader(); r.setData(data); return r; };

const status = [line('9:41', 0.14, 0.03, 0.1)];
const top = (name, cp, hp) => [...status, line('CP' + cp, 0.5, 0.1), line(name, 0.5, 0.44, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.495, 0.3),
  line('38.81kg', 0.18, 0.56), line('1.83m', 0.82, 0.56), line('WEIGHT', 0.18, 0.585), line('HEIGHT', 0.82, 0.585)];
const feed = (r, lines, n = 3, screen) => { let v; for (let i = 0; i < n; i++) v = r.feed(lines, W, H, screen); return v; };

const tile = (a, b) => [line('LEVEL 1', 0.2, 0.3), line(a, 0.2, 0.34), line(b, 0.2, 0.36), line('Max Guard', 0.5, 0.34), line('Max Spirit', 0.78, 0.34)];
const gmax = (name, cp, hp, word) => { const r = make(); feed(r, top(name, cp, hp)); return feed(r, [...status, ...tile('G-Max', word)]).reads[0].maxAttack; };
t.eq('a garbled G-Max name is the species\' own', gmax('Inteleon', 1649, 110, 'Semor'), 'G-Max Hydrosnipe');
t.eq('a species with no G-Max move keeps what was read', gmax('Cramorant', 1191, 109, 'Semor'), 'G-Max Semor');

t.eq('Community Dav is Day', make().parse([...status, line('EVENT', 0.2, 0.6), line('December Community Dav 2026', 0.4, 0.63, 0.5)], W, H).event, 'December Community Day 2026');

const box = [...status, line('CAUGHT IN THE WILD', 0.36, 0.7, 0.4), line('12/21/2025', 0.25, 0.76)];
const caught = (n, screen) => { const r = make(); feed(r, top('Cramorant', 1191, 109)); return feed(r, box, n, screen).caughtDone; };
t.eq('no place, seen once: not yet', caught(1), false);
t.eq('no place, seen twice with nothing over the box: read', caught(2), true);
t.eq('our window over the space for the place: not read', caught(5, { panel: [0.6, 0.71, 0.95, 0.75] }), false);
t.exit();
