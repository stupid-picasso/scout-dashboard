#!/usr/bin/env node
/**
 * test_app_evolve_type.js - a Pokemon evolved in the app takes its new species' types, so cups and type lists see it. Records
 * evolved before this, which still carry the old type, are corrected when read. Needs playwright.
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');
const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
const t = checker();
const CUP = { lk: 'great', types: ['electric', 'flying', 'ghost', 'grass', 'ice', 'normal'] };

(async () => {
  const s = await session({ feed: false, width: 390, height: 844 });
  await s.load(CSV); await s.page.waitForTimeout(1500);
  const read = mons => s.logic((l, { mons, CUP }) => {
    l.setState({ addedPokemon: mons });
    return new Promise(done => setTimeout(() => done(l.effectiveRosterForMatch().filter(p => mons.some(x => x.idx === p.idx)).map(p => [p.name, p.type, l.cupAllows(CUP, p)])), 300));
  }, { mons, CUP });
  const mon = (idx, name, type, evolvedFrom, more) => ({ idx, name, type, evolvedFrom, cp: 1400, hp: 120, ...more });
  t.eq('already evolved: the old type is replaced', await read([
    mon(90001, 'Skeledirge', 'Fire', 'Fuecoco'), mon(90002, 'Vaporeon', 'Normal', 'Eevee'), mon(90003, 'Charizard', 'Fire', 'Charmeleon'),
    mon(90004, 'Ninetales', 'Ice', 'Vulpix', { form: 'alola' }), mon(90005, 'Ninetales', 'Fire', 'Vulpix')
  ]), [['Skeledirge', 'Fire / Ghost', true], ['Vaporeon', 'Water', false], ['Charizard', 'Fire / Flying', true],
    ['Ninetales', 'Ice / Fairy', true], ['Ninetales', 'Fire', false]]);
  t.eq('a type the owner set, and one never evolved, are left alone', await read([
    mon(90006, 'Skeledirge', 'Fire', 'Fuecoco', { typeReviewed: true }), mon(90007, 'Skeledirge', 'Fire')
  ]), [['Skeledirge', 'Fire', false], ['Skeledirge', 'Fire', false]]);
  await read([mon(90008, 'Fuecoco', 'Fire', undefined, { dex: 909, lvlMin: 20, lvlMax: 20, ivs: [7, 15, 15], atkIV: 7, defIV: 15, staIV: 15 })]);
  await s.logic(l => l.evolvePokemon(l.effectiveRosterForMatch().find(p => p.idx === 90008))); await s.page.waitForTimeout(400);
  t.eq('evolving now: Crocalor is Fire', await s.logic((l, C) => l.effectiveRosterForMatch().filter(p => p.idx === 90008).map(p => [p.name, p.type, l.cupAllows(C, p)]), CUP), [['Crocalor', 'Fire', false]]);
  await s.logic(l => l.evolvePokemon(l.effectiveRosterForMatch().find(p => p.idx === 90008))); await s.page.waitForTimeout(400);
  t.eq('and Skeledirge gets into the Ghost cup', await s.logic((l, C) => l.effectiveRosterForMatch().filter(p => p.idx === 90008).map(p => [p.name, p.type, l.cupAllows(C, p)]), CUP), [['Skeledirge', 'Fire / Ghost', true]]);
  t.eq('no page errors', s.errors, []);
  await s.close(); await close();
  t.exit();
})();
