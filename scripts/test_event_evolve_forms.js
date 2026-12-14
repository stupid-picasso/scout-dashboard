#!/usr/bin/env node
/**
 * test_event_evolve_forms.js - "Evolve at an event" with the real component code and real data/event_moves.json: (1) a regional event
 * ('Alolan Vulpix' to 'Alolan Ninetales') matches only copies of that form, and a plain event never matches a regional copy;
 * (2) with many copies on the early event lines, every line (Bisharp to Kingambit, Arctibax to Baxcalibur) still keeps a row on the
 * Today list. Env SCOUT_SRC points at another copy of Scout Dashboard.dc.html (used to prove the test fails on the old code).
 * USAGE: node scripts/test_event_evolve_forms.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics, checker } = require('./lib/testkit');

const REPO = path.dirname(__dirname);
const lines = fs.readFileSync(process.env.SCOUT_SRC || path.join(REPO, 'Scout Dashboard.dc.html'), 'utf8').split('\n');
const start = lines.findIndex(l => /^class Component extends DCLogic/.test(l));
let end = start; while (!/^}$/.test(lines[end])) end++;
const C = new Function('DCLogic', 'window', 'document', 'localStorage', 'return (' + lines.slice(start, end + 1).join('\n').replace(/^class Component extends DCLogic/, 'class') + ')')(class {}, {}, {}, { getItem() { return null; }, setItem() {} });
const m = loadMechanics();
const events = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts', 'fixtures', 'event_moves_2026-12.json'), 'utf8'));
const t = checker();
Date.now = () => new Date('2026-12-13T10:00:00').getTime();   // inside the Dec Community Day window (local time, no zone suffix)

let id = 1;
const mon = (name, form, extra) => ({ idx: id++, name, dex: m.resolveDexByName(name), form, cp: 528, hp: 82, shadowPurified: '0', ...extra });
function run(roster) {
  const o = Object.create(C.prototype);
  o.mechanics = m;
  o.state = { eventMoves: events, completedIds: [], cutTarget: 300, evoTable: {}, roster, candyInventory: { vulpix: { candy: 339 }, pawniard: { candy: 339 } } };
  return { o, opps: o.eventEvolveOppsCompute(roster) };
}
const rowsOf = (opps, p) => opps.filter(x => x.p === p).map(x => x.e.species);

// 1. Regional forms.
const alola = mon('Vulpix', 'alola'), alolan = mon('Vulpix', 'Alolan'), plain = mon('Vulpix', '');
const r1 = run([alola, alolan, plain]);
t.eq('an Alolan Vulpix (form alola) is offered the Alolan Ninetales event only', rowsOf(r1.opps, alola), ['Alolan Vulpix']);
t.eq('the form spelling Alolan matches too', rowsOf(r1.opps, alolan), ['Alolan Vulpix']);
t.eq('a plain Vulpix is offered the plain Ninetales event only', rowsOf(r1.opps, plain), ['Vulpix']);

// 2. Every event line keeps a row on the Today list even when earlier lines have many copies.
const roster = [];
events.moves.filter(e => !/^(alolan|galarian|hisuian|paldean) /i.test(e.species)).forEach(e => { for (let i = 0; i < 4; i++) roster.push(mon(e.species, '')); });
for (let i = 0; i < 4; i++) roster.push(mon('Pawniard', ''));
const r2 = run(roster);
const shown = typeof r2.o.eventOppsShown === 'function' ? r2.o.eventOppsShown(r2.opps) : r2.opps.slice(0, 12);
const seen = new Set(shown.map(x => x.e.species + '>' + x.to));
t.ok('Pawniard rows are in the full list', r2.opps.some(x => x.p.name === 'Pawniard' && x.to === 'Kingambit'));
t.ok('the Bisharp to Kingambit line shows on the Today list', seen.has('Bisharp>Kingambit'), [...seen]);
t.ok('the Arctibax to Baxcalibur line shows on the Today list', seen.has('Arctibax>Baxcalibur'), [...seen]);
t.ok('every event line shows at least once', [...new Set(r2.opps.map(x => x.e.species + '>' + x.to))].every(k => seen.has(k)), [...seen]);
t.exit();
