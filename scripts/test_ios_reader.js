#!/usr/bin/env node
/**
 * test_ios_reader.js - reader.js of the iOS app: what Apple Vision reads on the game's screen becomes a list of reads.
 * The strings are real ones from the owner's phone; the boxes are fractions of a 1206x2622 frame.
 */
const noId = ({ id, rank, ...x }) => x;
const path = require('path');
const { checker, REPO } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });

const status = [line('9:41', 0.14, 0.03, 0.1), line('100 m', 0.85, 0.03, 0.1), line('CP9999', 0.5, 0.025)];
const detail = (name = 'Cramorant', cp = 'CP1191') => [...status, line(cp, 0.5, 0.1), line(name, 0.5, 0.44, 0.4, 0.035), line('109 / 109 HP', 0.5, 0.495, 0.3),
  line('20.69kg', 0.18, 0.56), line('0.87m', 0.82, 0.56), line('WEIGHT', 0.18, 0.585), line('HEIGHT', 0.82, 0.585), line('2.5 km', 0.5, 0.8)];
const full = { name: 'Cramorant', cp: 1191, hp: '109 / 109', weight: '20.69kg', height: '0.87m' };
const top = { hp: '109 / 109', weight: '20.69kg', height: '0.87m', name: 'Cramorant', cp: 1191 };
const feed = (r, lines, n = 1) => { let v; for (let i = 0; i < n; i++) v = r.feed(lines, W, H); return v; };

let r = createReader();
t.eq('the real strings parse', r.parse(detail(), W, H), top);
t.eq('CP and its digits in two boxes are one CP', r.parse([...detail().filter(l => l.t !== 'CP1191'), line('CP', 0.42, 0.102, 0.05, 0.015), line('1191', 0.52, 0.1, 0.14)], W, H).cp, 1191);
t.eq('status bar and Dynamic Island text is ignored', r.parse(status, W, H), {});
t.ok('two agreeing reads are not enough', !feed(r, detail(), 2).done && r.view().count === 0);
let v = feed(r, detail());
t.ok('the third read is counted; not done before moves and caught', !v.done && v.count === 1, v);
t.eq('the read', v.reads.map(noId), [full]);
t.eq('the same Pokemon again adds nothing', feed(r, detail(), 10).count, 1);
t.eq('a transition frame keeps what is shown', feed(r, [line('POWER UP', 0.3, 0.7)]).name, 'Cramorant');

// Scrolled down: no CP, no name, no HP.
const scrolled = [...status, line('20.69kg', 0.18, 0.2), line('0.87m', 0.82, 0.2), line('Fly', 0.2, 0.5), line('STARDUST', 0.5, 0.3)];
r = createReader();
t.eq('a scrolled view makes no entry', feed(r, scrolled, 6).count, 0);
r = createReader(); feed(r, detail(), 3);
t.eq('a scrolled view after a read makes no second entry', feed(r, scrolled, 6).count, 1);
t.eq('back on top: still one', feed(r, detail(), 4).count, 1);
r = createReader();
t.eq('no CP, no entry', feed(r, detail().filter(l => l.t !== 'CP1191'), 6).count, 0);

// The next Pokemon.
r = createReader(); feed(r, detail(), 3);
v = feed(r, detail('Pidgey', 'CP312'));
t.ok('a swipe starts over', !v.done && v.name === 'Pidgey' && v.cp === 312, v);
t.eq('the second one is listed', feed(r, detail('Pidgey', 'CP312'), 2).reads.map(x => x.name), ['Cramorant', 'Pidgey']);
t.eq('swiping back does not repeat the first', feed(r, detail(), 3).count, 2);
t.eq('a twin with another weight is a second Pokemon', feed(r, detail('Cramorant', 'CP12'), 3).count, 3);

// Weight that shows up only after the read was done is filled in.
r = createReader(); feed(r, detail().filter(l => !/kg/.test(l.t)), 3);
t.eq('a late field fills the entry', feed(r, detail()).reads.map(noId), [{ name: 'Cramorant', cp: 1191, hp: '109 / 109', height: '0.87m', weight: '20.69kg' }]);

// The floating window is in the captured frames: showing another read.
// Its place in the frame comes from the border colour (TextReader.swift); these lines are what a different window might show.
const win = (x, y, w) => ({ panel: [x, y, x + w, y + w * 0.8 * W / H] });
const inside = (x, y, w) => [['Name Zubat', 0.25], ['CP 4000', 0.35], ['999 / 999 HP', 0.45], ['1.11kg', 0.55]]
  .map(([text, fy]) => line(text, x + w * 0.4, y + w * 0.8 * W / H * fy, w * 0.5, w * 0.8 * W / H * 0.09));
r = createReader();
t.eq('text inside the floating window is ignored', r.parse([...detail(), ...inside(0.05, 0.16, 0.42)], W, H, win(0.05, 0.16, 0.42)), r.parse(detail(), W, H));
t.eq('a line that runs into the window is cut off: dropped', r.parse([line('West Haven, States', 0.5, 0.7, 0.6)], W, H, win(0.4, 0.68, 0.3)), {});
t.eq('our own wording is dropped even when the window is not found', r.parse([...status, line('☐ Caught  RAID', 0.5, 0.5), line('✔ Magikarp  CP 66 · HP 39', 0.5, 0.6),
  line('Candy 265 · XL 36', 0.5, 0.65), line('DONE - swipe to next · read 4', 0.5, 0.7), line('Shiny: check later', 0.5, 0.75), line('Tags: shadow', 0.5, 0.8)], W, H), {});

// Data as the web app sends it.
const m = require('./lib/testkit').loadMechanics();
const stats = n => [m.BASE_STATS[Object.keys(m.DEX_NAMES).find(d => m.DEX_NAMES[d] === n)]];
const data = { species: { Swablu: stats('Swablu'), Cramorant: stats('Cramorant') }, cpm: Object.values(m.CPM),
  fast: ['peck', 'astonish'], charged: ['hydro pump', 'disarming voice', 'aerial ace', 'psychic', 'fly'] };
const reader = () => { const x = createReader(); x.setData(data); return x; };

// A CP that cannot be: cut off by the window.
r = reader();
const cut = feed(r, detail('Swablu', 'CP44').map(l => l.t === '109 / 109 HP' ? { ...l, t: '84 / 84 HP' } : l), 6);
t.ok('an impossible CP is not read and nothing is stored', cut.count === 0 && !cut.cp && cut.name === 'Swablu', cut);
r = reader();
v = feed(r, detail('Swablu', 'CP44').map(l => l.t === '109 / 109 HP' ? { ...l, t: '84 / 84 HP' } : l));
t.ok('the log gets the raw text of the top', /no CP for Swablu 84 \/ 84 \(read 44, impossible\): .*"CP44"/.test(v.debug.join()), v.debug);

// Moves and the caught box, after scrolling down (no name, no CP).
const row = (name, y, power) => [line(name, 0.3, y, 0.25), line(power, 0.86, y, 0.08)];
const moves = (...list) => [line('GYMS & RAIDS', 0.3, 0.2), line('WEATHER BONUS', 0.55, 0.25), ...list.flatMap((n, i) => row(n, 0.3 + i * 0.07, '90'))];
const newAttack = line('NEW ATTACK', 0.3, 0.55);
const caughtBox = [line('CAUGHT IN THE GBL HOLIDAY CUP:', 0.5, 0.7, 0.8), line('GREAT LEAGUE EDITION', 0.5, 0.728, 0.6), line('Seattle, Washington, United States', 0.5, 0.77, 0.7), line('12/21/2025', 0.5, 0.8)];
r = reader();
t.eq('WEATHER BONUS and type labels are not moves', r.parse([...moves('Peck', 'Hydro Pump'), line('PSYCHIC', 0.3, 0.45)], W, H), { fast: 'Peck', charged: ['Hydro Pump'] });
t.eq('the other real move names', r.parse(moves('Astonish', 'Disarming Voice'), W, H), { fast: 'Astonish', charged: ['Disarming Voice'] });
t.eq('scrolled before any top was seen: nothing is kept', feed(r, [...moves('Peck', 'Hydro Pump'), newAttack], 3).moves, '');

r = reader(); feed(r, detail(), 3);
v = feed(r, moves('Peck', 'Hydro Pump'));
t.ok('two moves seen, block not yet complete', v.moves === 'Peck / Hydro Pump' && !v.movesDone && !v.done, v);
v = feed(r, [...moves('Peck', 'Hydro Pump'), newAttack]);
t.ok('NEW ATTACK completes the moves without a third', v.movesDone && !v.caughtDone && !v.done, v);
v = feed(r, caughtBox);
t.ok('the candy count is still missing', !v.done && !v.ding && v.count === 1, v);
const candyLines = [line('12', 0.7, 0.63, 0.06), line('CRAMORANT CANDY', 0.7, 0.66, 0.3), line('POWER UP', 0.3, 0.75, 0.2)];
v = feed(r, candyLines);
t.ok('nothing missing: done, one ding', v.done && v.ding, v);
v = feed(r, candyLines);
t.ok('no second ding for the same Pokemon', v.done && !v.ding, v);
const again = reader(); again.load(r.save()); feed(again, detail(), 3);
t.ok('nor after a restart', again.view().done && !feed(again, detail()).ding, again.view());
t.eq('the record', noId(v.reads[0]), { ...full, fast: 'Peck', charged: ['Hydro Pump'], attackEnd: true, caught: 'CAUGHT IN THE GBL HOLIDAY CUP: GREAT LEAGUE EDITION', place: 'Seattle, Washington, United States', date: '12/21/2025', candyName: 'CRAMORANT', powerUp: true, candy: '12' });
t.eq('the CSV', r.text(), 'name,cp,hp,weight,height,move1,move2,move3,caught,place,date,candy,candyXL,megaEnergy,dmax,maxAttack,maxAttackLevel,guardLevel,spiritLevel,maxLevelText,canEvolve,lucky,shadow,purified,shiny,background,costume,types,form,size,record,favorite,traded,megaLevel,event\nCramorant,1191,109 / 109,20.69kg,0.87m,Peck,Hydro Pump,,CAUGHT IN THE GBL HOLIDAY CUP: GREAT LEAGUE EDITION,"Seattle, Washington, United States",12/21/2025,12,,,none,,,,,,,,,,,,,,,,,,,,');

r = reader(); feed(r, detail(), 3);
v = feed(r, moves('Peck', 'Hydro Pump', 'Aerial Ace'));
t.ok('three moves are complete by themselves', v.movesDone && v.moves === 'Peck / Hydro Pump / Aerial Ace', v);

// Another Pokemon never gets the previous one's moves, and the other way round.
r = reader(); feed(r, detail(), 3); feed(r, moves('Peck'));
v = feed(r, detail('Swablu', 'CP440').map(l => l.t === '109 / 109 HP' ? { ...l, t: '84 / 84 HP' } : l), 3);
t.ok('a swipe starts a new record', v.name === 'Swablu' && v.moves === '' && v.count === 2 && v.reads[0].fast === 'Peck' && !v.reads[1].fast, v);
r = reader(); feed(r, detail(), 3); feed(r, [...moves('Peck', 'Hydro Pump'), newAttack]);
v = feed(r, [...moves('Astonish', 'Disarming Voice'), newAttack], 3);
t.ok('other moves while scrolled are another Pokemon: not attached', v.name === '' && v.reads[0].fast === 'Peck' && v.reads[0].charged.length === 1, v);
r = reader(); feed(r, detail(), 3); feed(r, [line('CRAMORANT CANDY', 0.5, 0.4)]);
feed(r, [line('SWABLU CANDY', 0.5, 0.4), ...moves('Peck')]);
t.ok('another candy name detaches', !r.view().reads[0].fast, r.view().reads[0]);
r = reader(); feed(r, detail(), 3); feed(r, moves('Peck', 'Hydro Pump'));
v = feed(r, detail(), 4);
t.ok('back on top: same record, moves kept', v.count === 1 && v.moves === 'Peck / Hydro Pump', v);

// The owner's two real CPs lost their last digit (448 read as 44, 563 as 56): a digit in its own box is joined.
const hpAs = (lines, hp) => lines.map(l => l.t === '109 / 109 HP' ? { ...l, t: hp } : l);
const splitCp = (name, hp, first, last) => [...hpAs(detail(name), hp).filter(l => l.t !== 'CP1191'), line(first, 0.48, 0.1, 0.16), line(last, 0.59, 0.098, 0.04)];
t.eq('Swablu CP 448 in two boxes', reader().parse(splitCp('Swablu', '84 / 84 HP', 'CP44', '8'), W, H).cp, 448);
const kd = reader(); kd.setData({ ...data, species: { Karrablast: stats('Karrablast') } });
t.eq('Karrablast CP 563 in two boxes', kd.parse(splitCp('Karrablast', '81 / 81 HP', 'CP56', '3'), W, H).cp, 563);
// The window over the last digit: what is left is not taken, also for a nickname (no species to check it against).
t.eq('a CP that ends at the floating window is not read', reader().parse(detail('My Bird', 'CP44'), W, H, { panel: [0.57, 0.06, 0.97, 0.25] }).cp, undefined);

// Candy, candy XL and mega energy: the number above its label.
r = reader(); feed(r, detail('Swablu', 'CP448').map(l => l.t === '109 / 109 HP' ? { ...l, t: '84 / 84 HP' } : l), 3);
const counts = [line('12,500', 0.18, 0.6, 0.1), line('STARDUST', 0.18, 0.63, 0.2), line('1,234', 0.5, 0.6, 0.1), line('Swablu Candy', 0.5, 0.63, 0.22),
  line('17', 0.82, 0.6, 0.06), line('SWABLU CANDY', 0.82, 0.63, 0.22), line('XL', 0.82, 0.65, 0.04), line('320', 0.3, 0.68, 0.08), line('ALTARIA MEGA ENERGY', 0.3, 0.71, 0.4)];
v = feed(r, counts);
t.eq('candy counts', [v.reads[0].candy, v.reads[0].candyXL, v.reads[0].megaEnergy], ['1234', '17', 'ALTARIA 320']);
t.ok('counts are in the CSV', r.text().includes(',1234,17,ALTARIA 320,none,'), r.text());
t.eq('the strip has two lines, five cells each', r.panel('details').map(l => l.split('\t').length), [5, 5]);

// Dynamax and Gigantamax, with the strings of the owner's two screenshots. Floating buttons sit over the right edge.
const maxData = { species: { Rookidee: stats('Rookidee'), Inteleon: stats('Inteleon') }, cpm: data.cpm, fast: ['air slash', 'water gun'], charged: ['payback', 'water pulse'] };
const top2 = (name, cp, hp, kg, m, badge, candyN, candy, xl) => [line('CP' + cp, 0.5, 0.1), line(name, 0.5, 0.36, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.415, 0.3),
  line(kg, 0.18, 0.46), line(m, 0.82, 0.46), line(badge, 0.5, 0.52, 0.2), line(candy, 0.55, 0.58, 0.08), line(candyN + ' CANDY', 0.55, 0.61, 0.26), line(xl, 0.82, 0.58, 0.06), line(candyN + ' CANDY XL', 0.82, 0.61, 0.3)];
const tiles = [line('Max Moves', 0.3, 0.3), line('LEVEL 1', 0.2, 0.36, 0.14), line('LOCKED', 0.5, 0.36, 0.13), line('LOCKED', 0.8, 0.36, 0.13)];
const rookMoves = [line('EVOLVE', 0.25, 0.05), line('Air Slash', 0.3, 0.1), line('WEATHER BONUS', 0.55, 0.1), line('Payback', 0.3, 0.17), line('NEW ATTACK', 0.3, 0.23),
  ...tiles, line('Max', 0.2, 0.41, 0.08), line('Airstream', 0.2, 0.432, 0.18), line('Max', 0.5, 0.41, 0.08), line('Guard', 0.5, 0.432, 0.11), line('Max', 0.8, 0.41, 0.08), line('Spirit', 0.8, 0.432, 0.11)];
const rookCaught = [line('CAUGHT AT A MAX BATTLE', 0.5, 0.6, 0.6), line('Naugatuck, CT, United States', 0.5, 0.64, 0.6), line('12/22/2026', 0.5, 0.67)];
const gx = () => { const x = createReader(); x.setData(maxData); return x; };
r = gx();
const rook = top2('Rookidee', 370, 76, '1.21kg', '0.19m', 'Dynamax', 'ROOKIDEE', '66', '10');
v = feed(r, rook, 3);
t.ok('Dynamax badge and candy', v.name === 'Rookidee' && v.cp === 370 && v.dmax === 'dynamax' && v.reads[0].candy === '66' && v.reads[0].candyXL === '10', v);
t.eq('Max names are not ordinary moves', r.parse(rookMoves, W, H).charged, ['Payback']);
v = feed(r, rookMoves);
t.ok('the tiles', v.moves === 'Air Slash / Payback' && v.movesDone && v.maxDone && !v.done, v);
v = feed(r, rookCaught);
t.ok('caught at a Max Battle; Shadow or not still unseen', v.caughtDone && !v.done, v);
t.eq('the Max columns', r.text().split('\n')[1], 'Rookidee,370,76 / 76,1.21kg,0.19m,Air Slash,Payback,,CAUGHT AT A MAX BATTLE,"Naugatuck, CT, United States",12/22/2026,66,10,,dynamax,Max Airstream,1,0,0,attack LEVEL 1; guard LOCKED; spirit LOCKED,,,,,,,,,,,,,,,');
feed(r, [line('POWER UP', 0.3, 0.5, 0.2)]);
t.eq('complete, Max levels included: the strip says next', r.panel('details'), ['✓ NEXT']);

r = gx(); feed(r, top2('Inteleon', 1649, 110, '38.81kg', '1.83m', 'Gigantamax', 'SOBBLE', '252', '39'), 3);
const intel = [line('SOBBLE CANDY', 0.5, 0.05, 0.3), line('Water Gun', 0.3, 0.1), line('Water Pulse', 0.3, 0.17), line('NEW ATTACK', 0.3, 0.23),
  line('Max Moves', 0.3, 0.3), line('LEVEL 1', 0.2, 0.36, 0.14), line('LOCKED LOCKED', 0.65, 0.36, 0.43), line('G-Max', 0.2, 0.41, 0.12), line('Hydrosnipe', 0.2, 0.432, 0.2),
  line('Max Guard', 0.5, 0.41, 0.2), line('Max Spirit', 0.8, 0.41, 0.2)];
v = feed(r, intel);
t.ok('scrolled, candy named after the first stage: attached; merged lines split', v.name === 'Inteleon' && v.moves === 'Water Gun / Water Pulse' && v.maxMoves === 'Hydrosnipe 1 · guard 0 · spirit 0' && v.dmax === 'gigantamax', v);
feed(r, [line('REMOTELY CAUGHT AT A MAX BATTLE', 0.5, 0.55, 0.8), line('Rivara, Piedmont, Italy', 0.5, 0.59, 0.5), line('12/5/2026', 0.5, 0.62), line('LOCATION', 0.3, 0.68), line('West Haven, CT, United States', 0.5, 0.71, 0.6)]);
t.eq('the LOCATION line is not the caught place', [r.view().caught, r.view().place, r.view().date], ['REMOTELY CAUGHT AT A MAX BATTLE', 'Rivara, Piedmont, Italy', '12/5/2026']);
r = gx(); feed(r, top2('Inteleon', 1649, 110, '38.81kg', '1.83m', 'Gigantamax', 'SOBBLE', '252', '39'), 3);
const higher = feed(r, intel.map(l => l.t === 'LEVEL 1' ? { ...l, t: 'MAX' } : l.t === 'LOCKED LOCKED' ? { ...l, t: 'LEVEL 2 LEVEL 3' } : l));
t.eq('higher levels', [higher.reads[0].maxAttackLevel, higher.reads[0].guardLevel, higher.reads[0].spiritLevel], ['3', '2', '3']);

// "MAX!" tiles, a three-word G-Max name on two lines, and a research catch.
const more = { species: { Machamp: stats('Machamp'), Rhyperior: stats('Rhyperior') }, cpm: data.cpm, fast: ['bullet punch', 'smack down'], charged: ['dynamic punch', 'superpower', 'frustration', 'return'] };
const mx = () => { const x = createReader(); x.setData(more); return x; };
r = mx(); feed(r, top2('Machamp', 2490, 158, '130.0kg', '1.60m', 'Gigantamax', 'MACHOP', '177', '5'), 3);
v = feed(r, [line('Bullet Punch', 0.3, 0.1), line('Dynamic Punch', 0.3, 0.17), line('Max Moves', 0.3, 0.3), line('MAX!', 0.2, 0.36, 0.1), line('LOCKED', 0.5, 0.36, 0.13), line('MAX!', 0.8, 0.36, 0.1),
  line('G-Max Chi', 0.2, 0.41, 0.2), line('Strike', 0.2, 0.432, 0.1), line('Max Guard', 0.5, 0.41, 0.2), line('Max Spirit', 0.8, 0.41, 0.2), line('CAUGHT DURING TIMED RESEARCH', 0.5, 0.6, 0.7), line('6/1/2026', 0.5, 0.64)]);
let c = v.reads[0];
t.eq('Machamp', [c.cp, c.candy, c.maxAttack, c.maxAttackLevel, c.guardLevel, c.spiritLevel, c.maxLevelText, c.caught],
  [2490, '177', 'G-Max Chi Strike', '3', '0', '3', 'attack MAX!; guard LOCKED; spirit MAX!', 'CAUGHT DURING TIMED RESEARCH']);
r = mx(); feed(r, top2('Rhyperior', 3184, 194, '282.8kg', '2.40m', 'Dynamax', 'RHYHORN', '151', '34'), 3);
c = feed(r, [line('Smack Down', 0.3, 0.1), line('Superpower', 0.3, 0.17), line('LEVEL 1', 0.2, 0.36, 0.14), line('Max Rockfall', 0.2, 0.41, 0.24)]).reads[0];
t.eq('Rhyperior', [c.cp, c.candy, c.candyXL, c.fast, c.charged, c.maxAttack, c.maxAttackLevel], [3184, '151', '34', 'Smack Down', ['Superpower'], 'Max Rockfall', '1']);

// Flags: only what the text says; blank when the area was not read.
const flags = lines => { const p = mx().parse(lines, W, H); return [p.canEvolve, p.lucky, p.shadow, p.purified]; };
const bullet = line('Bullet Punch', 0.3, 0.6);
t.eq('nothing seen, nothing known', flags(detail()), [undefined, undefined, undefined, undefined]);
t.eq('EVOLVE button', flags([line('EVOLVE', 0.25, 0.4)]), ['yes', undefined, undefined, undefined]);
t.eq('POWER UP down to the moves without EVOLVE', flags([line('POWER UP', 0.25, 0.4), bullet])[0], 'no');
t.eq('POWER UP alone says nothing', flags([line('POWER UP', 0.25, 0.4)])[0], undefined);
t.eq('MEGA EVOLVE is not EVOLVE', flags([line('MEGA EVOLVE', 0.25, 0.4)])[0], undefined);
t.eq('lucky, shadow by button', flags([line('LUCKY POKÉMON', 0.5, 0.3, 0.4), line('PURIFY', 0.25, 0.4)]), [undefined, 'yes', 'yes', undefined]);
t.eq('a lucky egg is not lucky', flags([line('LUCKY EGG', 0.5, 0.3)])[1], undefined);
t.eq('shadow and purified by their moves', [flags([bullet, line('Frustration', 0.3, 0.67)])[2], flags([bullet, line('Return', 0.3, 0.67)])[3]], ['yes', 'yes']);

// Types and form, size badge and record labels, the 2x2 candy block, PURIFY, the favourite star.
const sq = { species: { Squirtle: stats('Squirtle'), Wooper: stats('Wooper') }, cpm: data.cpm, fast: [], charged: [], forms: { Wooper: { 'ground/poison': 'paldea', 'ground/water': 'normal' } } };
const sx = () => { const x = createReader(); x.setData(sq); return x; };
const wooper = [...top2('Wooper', 200, 80, '9.1kg', '0.45m', 'POISON / GROUND', 'WOOPER', '12', '1'), line('XL', 0.18, 0.435, 0.06), line('HEAVIEST', 0.18, 0.485), line('SHORTEST', 0.82, 0.485)];
let p = sx().parse(wooper, W, H);
t.eq('Paldean Wooper by its types, size and records', [p.types, p.form, p.size, p.record, p.weight, p.height], ['POISON / GROUND', 'paldea', 'XL', 'heaviest shortest', '9.1kg', '0.45m']);
t.eq('the XL of a wrapped candy label is no size', sx().parse([...detail(), ...counts], W, H).size, undefined);
p = sx().parse([...top2('Squirtle', 323, 64, '7.2kg', '0.49m', 'WATER', 'SQUIRTLE', '265', '36'), line('490', 0.55, 0.65, 0.08), line('BLASTOISE MEGA ENERGY', 0.55, 0.68, 0.34), line('PURIFY', 0.25, 0.75)], W, H);
t.eq('2x2 candy block and PURIFY', [p.cp, p.candy, p.candyXL, p.mega[0].name + ' ' + p.mega[0].n, p.shadow, p.types, p.form], [323, '265', '36', 'BLASTOISE 490', 'yes', 'WATER', undefined]);
const starry = (star, lines = detail()) => sx().parse(lines, W, H, star).favorite;
t.eq('a gold star', starry({ gold: 0.2, around: 0 }), 'yes');
t.eq('no gold, a gold background, or gold all around: blank', [starry({ gold: 0, around: 0 }), starry({ gold: 0.9, around: 0 }), starry({ gold: 0.2, around: 0.3 })], [undefined, undefined, undefined]);
t.eq('the window over the star: blank', starry({ gold: 0.2, around: 0, ...win(0.55, 0.05, 0.42) }), undefined);

// The owner confirms what cannot be read; a location card is only a guess.
r = sx();
const swab = top2('Squirtle', 323, 64, '7.2kg', '0.49m', 'WATER', 'SQUIRTLE', '265', '36');
let out = [r.feed(swab, W, H), r.feed(swab, W, H), r.feed(swab, W, H), r.feed(swab, W, H)];
const id = out[2].cropFor;
t.ok('one picture of the model is asked for, at the commit', !!id && id === out[3].reads[0].id && out.map(x => x.cropFor).filter(Boolean).length === 1, out.map(x => x.cropFor));
let c0 = r.feed([line('LOCATION', 0.3, 0.6), line('West Haven, CT, United States', 0.5, 0.63, 0.6)], W, H).reads[0];
t.eq('a location card is a guess, the background stays unknown', [c0.locationCard, c0.background], ['yes', undefined]);
t.ok('and a maybe in the copied list', r.text().split('\n')[1].includes(',maybe,'), r.text());
const cell = (name) => { const [head, row] = r.text().split('\n'); return row.split(',')[head.split(',').indexOf(name)]; };
t.eq('unconfirmed is blank in the CSV, a guess says maybe', ['shiny', 'purified', 'background', 'costume', 'lucky'].map(cell), ['', '', 'maybe', '', '']);
r.setFlag(id, 'shiny', 'yes'); r.setFlag(id, 'background', 'no'); r.setFlag(id, 'lucky', 'yes'); r.setFlag(id, 'costume', 'yes'); r.setFlag(id, 'costume', '');
r.feed(swab, W, H);
t.eq('the answers are in the CSV and survive more reading', ['shiny', 'background', 'lucky', 'costume'].map(cell), ['yes', 'no', 'yes', '']);
t.eq('only the owner flags of an existing read can be set', [r.setFlag(id, 'cp', '1'), r.setFlag('x', 'shiny', 'yes'), r.view().reads[0].cp], [false, false, 323]);
r = sx();
const under = win(0.05, 0.14, 0.3);
out = [r.feed(swab, W, H, under), r.feed(swab, W, H, under), r.feed(swab, W, H, under), r.feed(swab, W, H, under), r.feed(swab, W, H), r.feed(swab, W, H)];
t.eq('no picture while our window covers it, one once it is clear', out.map(x => !!x.cropFor), [false, false, false, false, true, false]);

// Reads outlive the app: saved, loaded into a new reader, and read again without a double.
const later = sx();
later.load(r.save());
t.eq('saved reads come back', later.text(), r.text());
later.feed(swab, W, H); later.feed(swab, W, H); later.feed(swab, W, H);
t.eq('reading the same Pokemon after a restart adds nothing', later.view().reads.length, 1);
t.eq('a damaged file is ignored', [later.load('{'), later.view().reads.length], [false, 1]);

// A tag pass needs name, CP and HP only.
r = sx(); r.setMode('tag:shiny');
out = [r.feed(swab, W, H), r.feed(swab, W, H), r.feed(swab, W, H)];
t.ok('tag pass: done at name, CP and HP, no picture', out[2].done && !out[1].done && !out[2].cropFor, out[2]);
t.eq('tag pass: the window', r.panel('tag:shiny'), ['✓ NEXT']);

// The owner's phone run.
const phone = { species: {}, cpm: data.cpm,
  fast: ['astonish', 'zen headbutt', 'splash', 'tackle'], charged: ['hurricane', 'weather ball ice', 'struggle'] };
const px = () => { const x = createReader(); x.setData(phone); return x; };
const top3 = (name, cp, hp) => [...(cp ? [line(cp, 0.5, 0.1)] : []), line(name, 0.5, 0.44, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.495, 0.3), line('6.0kg', 0.18, 0.54), line('0.9m', 0.82, 0.54)];
r = px(); v = feed(r, top3('Magikarp', 'CР66', 39), 3);   // the Р is Cyrillic
t.eq('Cyrillic look-alikes: CР66', v.reads.map(x => x.name + ' ' + x.cp), ['Magikarp 66']);
t.eq('Cyrillic ХL and єP', [r.parse([...top3('Magikarp', 'єP443', 39), line('ХL', 0.18, 0.52, 0.06)], W, H).cp, r.parse([line('6.0kg', 0.18, 0.54), line('ХL', 0.18, 0.52, 0.06)], W, H).size], [443, 'XL']);

r = px(); r.feed(top3('Tornadus', 'CP180', 119), W, H); r.feed(top3('Tornadus', 'CP1802', 119), W, H); v = r.feed(top3('Tornadus', 'CP180', 119), W, H);
t.eq('a lost digit does not restart the count: the longer CP is kept', v.reads.map(x => x.cp), [1802]);
r = px(); r.feed(top3('Tornadus', 'CP1802', 119), W, H); r.feed([line('Astonish', 0.3, 0.6), line('Hurricane', 0.3, 0.67)], W, H);
t.eq('not read often enough yet', r.view().reads.length, 0);
v = r.flush();
t.eq('a stopped stream keeps the Pokemon on screen', v.reads.map(x => [x.name, x.cp, x.fast, x.charged]), [['Tornadus', 1802, 'Astonish', ['Hurricane']]]);
t.eq('flushing twice adds nothing', r.flush().reads.length, 1);
r = px(); r.feed(top3('Tornadus', 'CP1802', 119), W, H); r.feed(top3('Tornadus', 'CP1802', 119), W, H); v = r.feed(top3('Magikarp', 'CP66', 39), W, H);
t.eq('a Pokemon swiped away after two reads is kept', v.reads.map(x => x.name), ['Tornadus']);
r = px(); r.feed(top3('Tornadus', 'CP1802', 119), W, H); v = r.feed(top3('Magikarp', 'CP66', 39), W, H);
t.ok('one read and nothing else is not kept, and the log says so', !v.reads.length && /not kept: Tornadus 1802/.test(v.debug.join()), v);

r = px();
t.eq('Weather Ball beside WEATHER BONUS', r.parse([line('Zen Headbutt', 0.3, 0.6), line('WEATHER BONUS', 0.55, 0.6), line('Weather Ball', 0.3, 0.67), line('WEATHER BONUS', 0.55, 0.67)], W, H).charged, ['Weather Ball']);
t.eq('a height without a decimal', r.parse([line('2m', 0.82, 0.54)], W, H).height, '2m');

const received = [line('RECEIVED', 0.5, 0.3, 0.3), line('West Haven, CT, United States', 0.5, 0.34, 0.6), line('12/13/2026', 0.5, 0.37)];
const hatched = [line('HATCHED', 0.5, 0.42, 0.3), line('Naugatuck, CT, United States', 0.5, 0.46, 0.6), line('12/23/2026', 0.5, 0.49)];
let p2 = r.parse([...received, ...hatched], W, H);
t.eq('two boxes: label, place and date from the HATCHED one; RECEIVED was the egg', [p2.caught, p2.place, p2.date, p2.traded], ['HATCHED', 'Naugatuck, CT, United States', '12/23/2026', undefined]);
r = px(); feed(r, top3('Magikarp', 'CP66', 39), 3); r.feed(received, W, H); r.feed(received, W, H); v = r.feed(hatched, W, H);
t.eq('the boxes scrolled into view one after the other', [v.caught, v.place, v.date, v.reads[0].traded], ['HATCHED', 'Naugatuck, CT, United States', '12/23/2026', undefined]);
r = px(); feed(r, top3('Magikarp', 'CP66', 39), 3);
r.feed([line('CAUGHT DURIN', 0.5, 0.4), line('West Haven, States', 0.5, 0.44), line('12/24/20', 0.5, 0.47)], W, H);
v = r.feed([line('CAUGHT DURING TIMED RESEARCH', 0.5, 0.4, 0.7), line('West Haven, CT, United States', 0.5, 0.44, 0.6), line('12/24/2026', 0.5, 0.47)], W, H);
t.eq('the most complete value wins, a two digit year is no date', [v.caught, v.place, v.date], ['CAUGHT DURING TIMED RESEARCH', 'West Haven, CT, United States', '12/24/2026']);
t.eq('the tab text is no caught box', r.parse([line('GYMS & RAID', 0.5, 0.9, 0.3)], W, H).caught, undefined);

p2 = r.parse([line('50', 0.25, 0.6, 0.06), line('FROSLASS MEGA ENERGY', 0.25, 0.63, 0.4), line('30', 0.75, 0.6, 0.06), line('GLALIE MEGA ENERGY', 0.75, 0.63, 0.38)], W, H);
t.eq('two mega energies, each with its name', p2.mega, [{ name: 'FROSLASS', n: '50' }, { name: 'GLALIE', n: '30' }]);
p2 = r.parse([line('50', 0.75, 0.6, 0.06), line('FROSLASS MEGA ENERGY', 0.25, 0.63, 0.4), line('GLALIE MEGA ENERGY', 0.75, 0.63, 0.38)], W, H);
t.eq('a number is not guessed for the other one', p2.mega, [{ name: 'FROSLASS', n: '' }, { name: 'GLALIE', n: '50' }]);
r = px(); feed(r, top3('Magikarp', 'CP66', 39), 3); v = r.feed([line('CHANDELURE MEGA ENERGY', 0.5, 0.63, 0.4)], W, H);
t.eq('no number is unknown, not 0', [v.mega, v.reads[0].megaEnergy], ['CHANDELURE ?', 'CHANDELURE ?']);
r = px(); feed(r, [...top3('Magikarp', 'CP66', 39), line('LUCKY POKÉMON', 0.5, 0.3, 0.4)], 3);
v = r.feed([line('Splash', 0.3, 0.6), line('Struggle', 0.3, 0.67), line('265', 0.3, 0.75, 0.06), line('MAGIKARP CANDY', 0.3, 0.78, 0.3), line('36', 0.75, 0.75, 0.06), line('MAGIKARP CANDY XL', 0.75, 0.78, 0.36)], W, H);
t.eq('the window shows what was read', r.panel('details'), ['✔ NAME|Magikarp\t✔ CP\t✔ HP\t? SHINY\t☐ SHADOW', '✔ M1\t✔ M2\t☐ M3\t☐ CATCH\t✔ CANDY']);
t.eq('and none of it is read back', r.parse(r.panel('details').map((l, i) => line(l, 0.5, 0.2 + i * 0.05, 0.5)), W, H), {});

// Mega screens (Garchomp, Sableye): 2x2 candy block, moves, event, LOCATION apart from the caught place, level circles.
const block = (name, candy, xl, energy) => [line('1,709,683', 0.29, 0.63, 0.19), line('STARDUST', 0.29, 0.66, 0.15), line(candy, 0.7, 0.63, 0.07), line(name[0] + ' CANDY', 0.7, 0.66, 0.2),
  line(xl, 0.29, 0.7, 0.05), line(name[0] + ' CANDY XL', 0.29, 0.73, 0.23), line(energy, 0.7, 0.7, 0.07), line(name[1] + ' MEGA ENERGY', 0.7, 0.73, 0.37)];
r = createReader(); r.setData({ cpm: data.cpm, fast: ['dragon tail', 'shadow claw'], charged: ['earth power', 'fire blast', 'foul play'] });
let g = r.parse(block(['GIBLE', 'GARCHOMP'], '139', '53', '841'), W, H);
t.eq('2x2 block with mega energy', [g.candy, g.candyXL, g.mega], ['139', '53', [{ name: 'GARCHOMP', n: '841' }]]);
g = r.parse([line('MEGA', 0.33, 0.33, 0.12), line('EVOLVE', 0.33, 0.35, 0.16), line('300', 0.6, 0.34, 0.07), line('GYMS & RAIDS', 0.33, 0.47, 0.19),
  line('Dragon Tail 14+3', 0.5, 0.52, 0.85), line('WEATHER BONUS', 0.33, 0.555, 0.24), line('Earth Power', 0.26, 0.594, 0.24), line('Fire Blast', 0.23, 0.634, 0.18),
  line('CAUGHT IN THE WILD', 0.36, 0.74, 0.33), line('West Haven, CT, United', 0.42, 0.765, 0.46), line('States', 0.25, 0.79, 0.12), line('12/13/2026', 0.28, 0.813, 0.18),
  line('EVENT', 0.24, 0.85, 0.1), line('December Community Day 2026', 0.46, 0.87, 0.53)], W, H);
t.eq('Garchomp: moves, caught, event; 300 is a cost', [g.fast, g.charged, g.caught, g.place, g.date, g.event, g.mega], ['Dragon Tail', ['Earth Power', 'Fire Blast'], 'CAUGHT IN THE WILD', 'West Haven, CT, United States', '12/13/2026', 'December Community Day 2026', undefined]);
g = r.parse([line('REMOTELY CAUGHT AT A MEGA RAID', 0.48, 0.795, 0.57), line('Daejeon, South Chungcheong,', 0.48, 0.82, 0.58), line('South Korea', 0.31, 0.844, 0.24), line('11/6/2026', 0.27, 0.87, 0.16),
  line('LOCATION', 0.27, 0.907, 0.17), line('West Haven, CT', 0.3, 0.926, 0.22), line('ed States', 0.6, 0.926, 0.14)], W, H);
t.eq('Sableye: LOCATION stays apart', [g.caught, g.place, g.date, g.locationCard], ['REMOTELY CAUGHT AT A MEGA RAID', 'Daejeon, South Chungcheong, South Korea', '11/6/2026', 'yes']);
const megaText = [line('Mega Evolve your Pokémon for', 0.63, 0.456, 0.46), line('bonus Candy and boosted CP', 0.61, 0.474, 0.42)];
// The circles as the phone draws them: 0.052 of the width, grey (214) or red, a white sign in the middle, on the pale card.
const circles = (xs, red) => {
  const reg = r.megaRegion(megaText), out = [];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 200; x++) {
    const px = (reg[0] + (reg[2] - reg[0]) * (x + 0.5) / 200) * W, py = (reg[1] + (reg[3] - reg[1]) * (y + 0.5) / 24) * H;
    const i = xs.findIndex(c => (px - c * W) ** 2 + (py - (reg[1] + reg[3]) / 2 * H) ** 2 < (0.026 * W) ** 2);
    const glyph = i >= 0 && Math.abs(px - xs[i] * W) < 0.011 * W && Math.abs(py - (reg[1] + reg[3]) / 2 * H) < 0.016 * W;
    out.push(...(i < 0 || glyph ? [242, 251, 248] : i < red ? [200, 100, 129] : [214, 214, 214]));
  }
  return out;
};
const level = (xs, red, extra) => r.parse(megaText, W, H, { circles: circles(xs, red), ...extra }).megaLevel;
t.eq('Garchomp 0 of 3, Sableye 1 of 4', [level([0.166, 0.236, 0.305], 0), level([0.131, 0.2, 0.27, 0.34], 1)], ['0/3', '1/4']);
t.eq('no circles, or the window over them: unknown', [level([], 0), level([0.166, 0.236, 0.305], 1, { panel: [0.05, 0.42, 0.45, 0.6] })], [undefined, undefined]);
t.eq('not on screen: nothing to look at', r.megaRegion(detail()), null);
r = createReader(); r.setData({ cpm: data.cpm });
const eggTop = [line('CP818', 0.47, 0.072), line('Sableye', 0.5, 0.424, 0.23), line('87 / 87 HP', 0.5, 0.47, 0.14)];
feed(r, eggTop, 3);
r.feed(megaText, W, H, { circles: circles([0.131, 0.2, 0.27, 0.34], 1) });
t.eq('mega level read and in the copied list', [r.view().megaLevel, r.text().split('\n')[1].split(',').slice(-2)], ['1/4', ['1/4', '']]);

// SHADOW is "no" only after POWER UP and the moves below it; PURIFY makes it "yes". SHINY stays a question.
const shadowCell = () => r.panel('details')[0].split('\t').slice(3);
r = reader(); feed(r, [...detail(), line('POWER UP', 0.3, 0.8, 0.2)], 3);
t.eq('POWER UP alone: not yet known', shadowCell(), ['? SHINY', '☐ SHADOW']);
feed(r, [...moves('Peck', 'Hydro Pump'), newAttack]);
t.eq('moves below it: not a Shadow', shadowCell(), ['? SHINY', '✔ SHADOW|NO']);
feed(r, caughtBox); v = feed(r, [line('12', 0.7, 0.63, 0.06), line('CRAMORANT CANDY', 0.7, 0.66, 0.3)]);
t.ok('shiny unknown does not hold back NEXT or the ding', v.done && v.ding && r.panel('details')[0] === '✓ NEXT', v);
r = reader(); feed(r, [...detail(), line('PURIFY', 0.3, 0.8, 0.2)], 3);
t.eq('PURIFY: a Shadow', shadowCell(), ['? SHINY', '✔ SHADOW|YES']);

// The owner's run of cached Pokemon: scrolled, the name slides under the clock and is read as "naaus", "sableye", "Satar at ag".
const sdata = { cpm: data.cpm, species: { Sableye: stats('Sableye'), Vulpix: stats('Vulpix') }, fast: ['shadow claw'], charged: ['power gem', 'foul play'] };
const sr = () => { const x = createReader(); x.setData(sdata); return x; };
const sTop = (name, cp, hp, kg = '8.64kg', m = '0.39m') => [...(cp ? [line('CP' + cp, 0.5, 0.075)] : []), line(name, 0.5, 0.44, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.495, 0.3), line(kg, 0.18, 0.56), line(m, 0.82, 0.56)];
const sLow = name => [line(name, 0.5, 0.07, 0.3, 0.03), line('89 / 89 HP', 0.5, 0.125, 0.3), line('8.64kg', 0.18, 0.19), line('0.39m', 0.82, 0.19),
  line('Power Gem', 0.3, 0.4), line('CAUGHT AT A MAX BATTLE', 0.5, 0.7, 0.6), line('West Hartford, CT, United States', 0.5, 0.73, 0.7), line('12/20/2026', 0.5, 0.76)];
r = sr(); feed(r, sTop('Sableye', 818, 89), 3);
for (const name of ['naaus', 'sableye', 'Satar at ag']) feed(r, sLow(name), 2);
r.flush();
t.eq('scrolled frames attach by HP, weight and height, not by name', r.view().reads.map(x => [x.name, x.cp, x.charged, x.caught]), [['Sableye', 818, ['Power Gem'], 'CAUGHT AT A MAX BATTLE']]);
t.eq('a partly read one is listed as partial', (r.view().partial || []).length, 1);
r = sr(); v = feed(r, sLow('naaus'), 3);
t.eq('top never seen: CP red, scroll to top', r.panel('details')[0].split('\t')[1], '☐ CP|scroll to top');
r.flush();
t.eq('it is kept without a CP, not thrown away', r.view().reads.map(x => [x.cp, x.hp, x.caught]), [[0, '89 / 89', 'CAUGHT AT A MAX BATTLE']]);
feed(r, sTop('Sableye', 818, 89), 3);
t.eq('its top seen later: the same one, not a second', r.view().reads.map(x => [x.name, x.cp]), [['Sableye', 818]]);

// CP under Ho-Oh's wings: longer beats a cut-off prefix, and a value counts once seen twice.
r = sr(); const ho = cp => sTop('Ho-Oh', cp, 150, '199kg', '3.8m');
feed(r, ho(184), 2); v = feed(r, ho(1845));
t.ok('1845 beats 184, not yet confirmed', v.cp === 1845 && r.panel('details')[0].includes('☐ CP'), v);
v = feed(r, ho(1845));
t.ok('the second time confirms it', v.cp === 1845 && r.panel('details')[0].includes('✔ CP'), v);
feed(r, ho(1345)); feed(r, ho(1845));
t.eq('one other value is a misread, not another Pokemon', r.view().reads.map(x => x.cp), [1845]);
r = sr(); feed(r, sTop('Sableye', 9999, 89)); feed(r, [line('Power Gem', 0.3, 0.6)]); r.flush();
t.eq('only an impossible CP: kept without it, as partial', [r.view().reads.map(x => x.cp), (r.view().partial || []).length], [[0], 1]);

// Better values are never overwritten by worse ones.
r = sr(); feed(r, sTop('Sableye', 818, 89), 3);
const box = (...l) => l.map((s, i) => line(s, 0.5, 0.65 + i * 0.03, 0.7));
feed(r, box('REMOTELY CAUGHT AT A RAID', 'Eksjö, Jönköping County,', 'Sweden'));
v = feed(r, box('A RAID', 'Eksjö, Jönköping County,', '12/20/2026'));
t.eq('a cut-off heading or place never replaces a fuller one; the date is added', [v.caught, v.place, v.date], ['REMOTELY CAUGHT AT A RAID', 'Eksjö, Jönköping County, Sweden', '12/20/2026']);
t.ok('HATCHED alone, or a TRADED line, is not traded', !sr().parse(box('TRADED AFTER HATCHED', 'Naugatuck, CT, United States'), W, H).traded);
v = sr().parse([line('GLALIE MEGA', 0.7, 0.7, 0.25), line('ENERGY', 0.7, 0.716, 0.14), line('50', 0.7, 0.67, 0.06), line('FROSLASS MEGA ENERGY', 0.25, 0.7, 0.4)], W, H);
t.eq('mega energy is named by species; no number is unknown', v.mega, [{ name: 'FROSLASS', n: '' }, { name: 'GLALIE', n: '50' }]);
t.eq('an unlabelled number is not kept as mega energy', sr().parse([line('ENERGY', 0.7, 0.716, 0.14), line('50', 0.7, 0.69, 0.06)], W, H).mega, undefined);

// The POWER UP cost, not the NEW ATTACK one.
v = sr().parse([line('POWER UP', 0.27, 0.72, 0.22), line('2,500', 0.6, 0.72, 0.1), line('2', 0.8, 0.72, 0.03), line('NEW ATTACK', 0.27, 0.86, 0.24), line('75,000', 0.6, 0.86, 0.12)], W, H);
t.eq('the POWER UP cost', v.dust, '2500');

// Mega level: a circle still grey on one frame, or drawn faded, is not "level 0"; the level is the species'.
const xs = [0.131, 0.2, 0.27, 0.34];
r = sr(); feed(r, sTop('Sableye', 818, 89), 3); r.feed(megaText, W, H, { circles: circles(xs, 0) });
t.eq('grey once: not yet a level', r.view().megaLevel, '');
r.feed(megaText, W, H, { circles: circles(xs, 1) });
t.eq('the red circle is then taken', r.view().megaLevel, '1/4');
feed(r, sTop('Sableye', 829, 90, '11kg', '0.5m'), 3); r.feed(megaText, W, H, { circles: circles(xs, 0) }); r.feed(megaText, W, H, { circles: circles(xs, 0) });
t.eq('the level is the species level for both', r.view().reads.map(x => x.megaLevel), ['1/4', '1/4']);
const faded = circles(xs, 1).map((c, i, a) => c);
for (let i = 0; i < faded.length; i += 3) if (faded[i] === 200 && faded[i + 1] === 100) faded.splice(i, 3, 228, 186, 196);
t.eq('a pale red circle is still red', r.parse(megaText, W, H, { circles: faded }).megaLevel, '1/4');

// The strip's own words, read back with the window border not found.
const strip = [line('NAME', 0.3, 0.466, 0.08, 0.008), line('SHINY', 0.62, 0.466, 0.08, 0.008), line('vuipıx', 0.5, 0.475, 0.14, 0.008), line('МЗ', 0.4, 0.466, 0.05, 0.008)];
t.eq('a garbled name echoed in our strip is not read', sr().parse([...sTop('Sableye', 818, 89), ...strip], W, H).name, 'Sableye');

// "Read IVs": the appraisal screens of the owner's screenshots. Bars as the phone draws them: 15 steps in three segments,
// orange (red when full) over a grey groove on the white card, rounded ends.
const appraisal = (name, cp, hp, kg, when, where) => [...status, line('CP' + cp, 0.47, 0.072), line(name, 0.5, 0.424, 0.26, 0.03), line(hp + ' HP', 0.5, 0.47, 0.16),
  line(kg, 0.235, 0.583, kg.length * 0.022), line('Attack', 0.167, 0.731, 0.098), line('Defense', 0.178, 0.774, 0.12), line('HP', 0.14, 0.816, 0.045),
  line('This ' + name + ' was caught on ' + when, 0.47, 0.906, 0.8), line('around ' + where + '. It is', 0.5, 0.926, 0.85), line('below average in size.', 0.34, 0.946, 0.55)];
const bar = v => {
  const out = [];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 200; x++) {
    const fx = 0.09 + 0.41 * (x + 0.5) / 200, seg = (0.347 - 0.01) / 3, i = Math.floor((fx - 0.118) / (seg + 0.005)), at = (fx - 0.118 - i * (seg + 0.005)) / seg;
    const on = y >= 6 && y < 18 && i >= 0 && i < 3 && at >= 0 && at <= 1;
    out.push(...(!on ? [255, 255, 255] : i * 5 + at * 5 < v ? (v === 15 ? [201, 132, 134] : [225, 171, 103]) : [224, 224, 224]));
  }
  return out;
};
const ivData = { cpm: data.cpm, species: { Snorunt: [[95, 95, 137]], Vulpix: [[96, 109, 116]], Hydreigon: [[256, 188, 211]] } };
const ir = () => { const x = createReader(); x.setData(ivData); x.setMode('ivs'); return x; };
const see = (x, lines, iv) => x.feed(lines, W, H, { bars: iv.map(bar) });
const sno = appraisal('Snorunt', 370, '77 / 77', '12.82kg', '12/23/2026', 'West Haven, CT, United States');
r = ir();
t.eq('the bar pixels, 0 to 15', Array.from({ length: 16 }, (_, v) => r.measureBar(bar(v))).map(b => b && b.sure && b.iv), Array.from({ length: 16 }, (_, v) => v));
t.eq('a red bar that is not full is in doubt', r.measureBar(bar(15).map((c, i, a) => (i % 3 === 0 && c === 201 && Math.floor(i / 3) % 200 > 130 ? 224 : i % 3 && a[i - (i % 3)] === 201 && Math.floor(i / 3) % 200 > 130 ? 224 : c))).sure, false);
v = see(r, sno, [15, 6, 4]);
t.ok('one frame is not enough (the bars are filling)', !v.done && !v.ding && v.ivs.length === 0, v);
see(r, sno, [15, 11, 12]);
v = see(r, sno, [15, 11, 12]);
t.ok('two agreeing frames: taken, one ding', v.done && v.ding && r.panel('ivs')[0] === '✓ NEXT', v);
t.eq('the appraisal', v.ivs.map(noId), [{ name: 'Snorunt', cp: 370, hp: 77, weight: '12.82kg', date: '12/23/2026', place: 'West Haven, CT, United States', iv: [15, 11, 12], sure: true }]);
t.eq('seen again: nothing added, no second ding', [see(r, sno, [15, 11, 12]).ivs.length, see(r, sno, [15, 11, 12]).ding], [1, undefined]);
const vul = appraisal('Vulpix', 253, '60 / 60', '5.7kg', '12/12/2026', 'Orange, CT, United States');
see(r, vul, [3, 1, 14]); v = see(r, vul, [3, 1, 14]);
t.eq('Vulpix (Alola) 3/1/14', v.ivs[1].iv, [3, 1, 14]);
// Hydreigon is hurt (158 / 183) and the badge covers the start of its weight.
const hyd = appraisal('Hydreigon', 3811, '158 / 183', '7kg', '11/15/2026', 'West Haven, CT, United States').map(l => (l.t === '7kg' ? { ...l, x: 0.23 } : l));
r = ir(); see(r, hyd, [15, 15, 15]); v = see(r, hyd, [15, 15, 15]);
t.eq('max HP, a hundo, and no half-covered weight', v.ivs.map(x => [x.hp, x.weight, x.iv]), [[183, '', [15, 15, 15]]]);
t.ok('the copied list has the appraisals', r.text().includes('name,cp,hp,weight,date,place,atk,def,sta,sure\nHydreigon,3811,183,,11/15/2026,"West Haven, CT, United States",15,15,15,yes'), r.text());
r = ir(); see(r, sno, [2, 2, 2]); v = see(r, sno, [2, 2, 2]);
t.ok('IVs that cannot give that CP and HP are not taken, and the strip says so', v.ivs.length === 0 && !v.done && r.panel('ivs')[0].includes('☐ ATK|2'), r.panel('ivs'));
t.eq('the strip before the bars are read', ir().panel('ivs'), ['☐ CP\t☐ HP\t☐ ATK\t☐ DEF\t☐ STA']);
const kept = ir(); kept.load(r.save()); r = ir(); see(r, sno, [15, 11, 12]); see(r, sno, [15, 11, 12]); kept.load(r.save());
t.eq('appraisals are kept over a restart', kept.view().ivs.length, 1);

// The owner's phone run of 2026-12-26 (build 51867152951). Sableye: "LEVEL 1 | LOCKED | LOCKED" over the three tiles,
// and the third tile's name cut short.
const maxTiles = names => [line('LEVEL 1', 0.2, 0.36, 0.14), line('LOCKED', 0.5, 0.36, 0.14), line('LOCKED', 0.8, 0.36, 0.14),
  ...names.map((n, i) => line(n, [0.2, 0.5, 0.8][i], 0.41, 0.24))];
let cutTiles = createReader().parse(maxTiles(['Max Darkness', 'Max Guard', 'Max Sp']), W, H);
t.eq('a cut tile name is not the attack', [cutTiles.maxAttack, cutTiles.maxAttackLevel, cutTiles.guardLevel, cutTiles.spiritLevel, cutTiles.maxLevelText], ['Max Darkness', '1', '0', '0', 'attack LEVEL 1; guard LOCKED; spirit LOCKED']);
cutTiles = createReader().parse(maxTiles(['Max Dark', 'Max Guard', 'Max Spirit']), W, H);
t.eq('a cut attack name is left for a better frame', [cutTiles.maxAttack, cutTiles.maxAttackLevel, cutTiles.spiritLevel], [undefined, undefined, '0']);
const place = (...below) => createReader().parse([line('CAUGHT AT A MAX BATTLE', 0.5, 0.86, 0.6), ...below.map((p, i) => line(p, 0.45, 0.885 + i * 0.025, 0.6))], W, H).place;
t.eq('"United" cut before "States", with and without the second line', [place('West Hartford, CT, United'), place('West Hartford, CT, United', 'States'), place('West Haven, CT, United Sta')],
  ['West Hartford, CT, United States', 'West Hartford, CT, United States', 'West Haven, CT, United States']);
t.eq('another "United" is left alone', place('Deira, Dubai, United'), 'Deira, Dubai, United');

// The owner's log: "RECEIVED" read once from a heading half below the screen, the next frame HATCHED. Not traded.
const half = createReader();
const top829 = [...status, line('CP829', 0.47, 0.072), line('Sableye', 0.5, 0.424, 0.26, 0.03), line('90 / 90 HP', 0.5, 0.47, 0.2)];
const boxOf = (head, y) => [...top829, line(head, 0.19, y, 0.3), line('Naugatuck, CT, United States', 0.5, y - 0.04, 0.6)];
const tradedNow = () => half.view().reads.map(x => x.traded || '').join();
for (let i = 0; i < 3; i++) half.feed(top829, W, H);
half.feed([...top829, line('RECEIVED', 0.19, 0.988, 0.2)], W, H); half.feed([...top829, line('RECEIVED', 0.19, 0.988, 0.2)], W, H);
t.eq('a heading below the screen edge is nothing', tradedNow(), '');
half.feed(boxOf('RECEIVED', 0.8), W, H);
half.feed(boxOf('HATCHED', 0.8), W, H);
half.feed(boxOf('RECEIVED', 0.8), W, H);
t.eq('RECEIVED read once, then HATCHED: not traded', tradedNow(), '');
half.feed(boxOf('RECEIVED', 0.8), W, H);
t.eq('once HATCHED was seen, RECEIVED is the egg', tradedNow(), '');

// A kill in the middle of a Pokemon: what was on screen is in the saved text and comes back as a read.
const killed = createReader();
killed.feed([...top829, line('CAUGHT IN THE WILD', 0.5, 0.8, 0.6)], W, H);
const back = createReader(); back.load(killed.save());
t.eq('not listed yet, but kept over a kill', [killed.view().reads.length, back.view().reads.map(x => [x.name, x.cp, x.caught])], [0, [['Sableye', 829, 'CAUGHT IN THE WILD']]]);

// The app died (EXC_BAD_ACCESS in PixelSampler under TextReader.grid): a region from text at the screen edge reached outside
// the picture. Every region stays inside it, whatever the text says.
const edge = createReader();
const staysIn = g => g === null || (g.length === 4 && g.every(n => Number.isFinite(n) && n >= 0 && n <= 1) && g[2] > g[0] && g[3] > g[1]);
const megaAt = y => edge.megaRegion([line('Evolve your Pokemon', 0.6, y, 0.4)]);
const barsAt = y => edge.barRegions(['Attack', 'Defense', 'HP'].map((n, i) => line(n, 0.17, y + i * 0.043, 0.1)));
t.ok('mega circles at and past the edges', [-0.2, 0, 0.5, 0.97, 0.995, 1, 1.4, NaN, Infinity].every(y => staysIn(megaAt(y))) && megaAt(0.995)[3] === 1, [0.995, 1.4, NaN].map(megaAt));
t.ok('appraisal bars at and past the edges', [-0.2, 0, 0.5, 0.9, 0.93, 0.98, 1.2, NaN].every(y => (barsAt(y) || []).every(staysIn)), [0.9, 0.93].map(barsAt));
t.eq('a region with nothing on screen or no number is none', [edge.onScreen([0.1, 1.01, 0.4, 1.05]), edge.onScreen([0.1, NaN, 0.4, 0.5]), edge.onScreen([0, 0, Infinity, 1])], [null, null, null]);

// Phone run of the old build. The next card (a Shadow) slid in during a swipe: its PURIFY is not this Pokemon's.
const swipe = createReader(); swipe.setData({ cpm: data.cpm, fast: ['astonish', 'quick attack'], charged: ['hurricane', 'flame charge'] });
const vulpix = [...status, line('CP253', 0.47, 0.072), line('Vulpix', 0.5, 0.424, 0.26, 0.03), line('60 / 60 HP', 0.5, 0.47, 0.2)];
const shadowOf = () => swipe.view().reads.map(x => x.shadow || '').join();
for (let i = 0; i < 3; i++) swipe.feed(vulpix, W, H);
swipe.feed([...vulpix, line('PURIFY', 0.93, 0.6, 0.1)], W, H); swipe.feed([...vulpix, line('PURIFY', 0.93, 0.6, 0.1)], W, H);
t.eq('PURIFY at the right edge is the next card', shadowOf(), '');
swipe.feed([...vulpix, line('PURIFY', 0.25, 0.6, 0.14)], W, H);
t.eq('PURIFY in one frame only is not yet a Shadow', shadowOf(), '');
swipe.feed([...vulpix, line('POWER UP', 0.26, 0.45, 0.2), line('Quick Attack', 0.3, 0.6, 0.3)], W, H);
swipe.feed([...vulpix, line('PURIFY', 0.25, 0.6, 0.14)], W, H);
t.eq('and a frame without it in between starts over', shadowOf(), '');
swipe.feed([...vulpix, line('PURIFY', 0.25, 0.6, 0.14)], W, H);
t.eq('twice in a row: a Shadow', shadowOf(), 'yes');

// Tornadus 1802: the box was fully on screen and CATCH stayed red. A heading first read alone, half on screen, must not block it.
const cup = createReader(); cup.setData({ cpm: data.cpm, fast: ['astonish'], charged: ['hurricane'] });
const torn = [...status, line('CP1802', 0.47, 0.072), line('Tornadus', 0.5, 0.424, 0.3, 0.03), line('119 / 119 HP', 0.5, 0.47, 0.2)];
for (let i = 0; i < 3; i++) cup.feed(torn, W, H);
cup.feed([line('TORNADUS CANDY', 0.52, 0.25, 0.2), line('CAUGHT IN THF', 0.3, 0.95, 0.3)], W, H);
const box1802 = [line('TORNADUS CANDY', 0.52, 0.25, 0.2), line('Astonish', 0.22, 0.44, 0.17), line('Hurricane', 0.23, 0.48, 0.18),
  line('CAUGHT IN THE GBL HOLIDAY CUP:', 0.46, 0.676, 0.54), line('GREAT LEAGLE EDITION', 0.375, 0.694, 0.36), line('Orange, CT, United States', 0.44, 0.719, 0.5), line('12/22/2026', 0.28, 0.745, 0.18),
  line('SWAP BUDDIES', 0.52, 0.84, 0.3)];
const c1802 = cup.feed(box1802, W, H, { panel: [0.03, 0.845, 0.97, 0.945] }).reads[0];
t.eq('the full box replaces the bare heading', [c1802.caught, c1802.place, c1802.date, cup.panel('details')[1].includes('✔ CATCH')],
  ['CAUGHT IN THE GBL HOLIDAY CUP: GREAT LEAGLE EDITION', 'Orange, CT, United States', '12/22/2026', true]);

// Replayed from the owner's phone: the Mega Evolve text "bonus Candy and boosted CP" was read as a candy called BONUS and
// wiped the Pokemon shown, so the whole caught box of Sableye 818 was lost.
const replay = createReader(); replay.setData({ cpm: data.cpm, species: { Sableye: stats('Sableye') }, fast: ['feint attack', 'shadow claw'], charged: ['power gem'] });
const top818 = [...status, line('CP818', 0.47, 0.072), line('Sableye', 0.5, 0.424, 0.26, 0.03), line('89 / 89 HP', 0.5, 0.47, 0.2), line('SABLEYE CANDY', 0.54, 0.62, 0.2)];
const box818 = [line('Mega Evolve your Pokémon for', 0.6, 0.15, 0.45), line('bonus Candy and boosted CP', 0.6, 0.17, 0.4), line('CAUGHT AT A MAX BATTLE', 0.45, 0.7, 0.5),
  line('West Hartford, CT, United', 0.45, 0.725, 0.5), line('States', 0.25, 0.75, 0.12), line('9/16/2026', 0.28, 0.775, 0.16)];
for (let i = 0; i < 3; i++) replay.feed(top818, W, H);
t.eq('"bonus Candy" is no candy label', replay.parse(box818, W, H).candyName, undefined);
let res = replay.feed(box818, W, H);
t.eq('the caught box is kept with its Pokemon', res.reads.map(x => [x.name, x.cp, x.date, x.place]), [['Sableye', 818, '9/16/2026', 'West Hartford, CT, United States']]);
// One odd line alone does not start over; the same one twice does.
res = replay.feed([line('ZUBAT CANDY', 0.54, 0.3, 0.2), line('Sableye', 0.5, 0.5)], W, H);
t.eq('one misread field changes nothing', [res.name, res.date], ['Sableye', '9/16/2026']);
replay.setData({ cpm: data.cpm, species: { Sableye: stats('Sableye'), Zubat: stats('Sableye') }, fast: [], charged: [] });
replay.feed([line('ZUBAT CANDY', 0.54, 0.3, 0.2)], W, H); res = replay.feed([line('ZUBAT CANDY', 0.54, 0.3, 0.2)], W, H);
t.ok('seen twice it is another Pokemon', !res.date, res);

// Two caught boxes, the upper one scrolled half away: its date is not the lowerBox box's.
const lowerBox = createReader().parse([line('West Haven, CT, United States', 0.45, 0.30, 0.5), line('10/6/2026', 0.28, 0.325, 0.16),
  line('HATCHED', 0.3, 0.39, 0.2), line('Naugatuck, CT, United States', 0.45, 0.415, 0.5)], W, H);
t.eq('a date under another place stays with that box', [lowerBox.caught, lowerBox.place, lowerBox.date], ['HATCHED', 'Naugatuck, CT, United States', undefined]);

// Read live: the game's search results, laid out as on the owner's screenshots (three to a row, CP above, name below).
const gridR = createReader(); gridR.setData(data); gridR.setMode('grid');
const tile = (cp, name, col, y) => [line('cp' + cp, [0.18, 0.5, 0.815][col], y, 0.16), line(name, [0.18, 0.5, 0.815][col], y + 0.105, 0.17)];
const page = [line('POKEMON', 0.5, 0.083, 0.2), line('(7)', 0.5, 0.108, 0.06), line('Sneasel', 0.3, 0.178, 0.2), line('SHOW EVOLUTIONARY LINE', 0.55, 0.233, 0.5),
  ...tile(1490, 'Sneasel', 0, 0.272), ...tile(1169, 'Sneasel', 1, 0.272), ...tile(1169, 'Sneasel', 2, 0.272), ...tile(862, 'Sneasel', 0, 0.437),
  line('CP', 0.45, 0.437, 0.04), line('851', 0.53, 0.437, 0.08), line('Sneasel', 0.5, 0.542, 0.17)];
gridR.feed(page, W, H);
t.eq('one frame is not enough for a tile', gridR.view().count, 0);
gridR.feed(page, W, H);
t.eq('tiles: names, CPs, two alike counted as two', gridR.view().tiles.map(x => [x.name, x.cp, x.n]), [['Sneasel', 1490, 1], ['Sneasel', 1169, 2], ['Sneasel', 862, 1], ['Sneasel', 851, 1]]);
gridR.feed(page.filter(l => !/1490/.test(l.t)), W, H);
t.eq('a tile scrolled away stays', gridR.view().count, 4);
t.eq('the window says how many', gridR.panel('grid'), ['\u2714 4 tiles read']);
const keptGrid = createReader(); keptGrid.load(gridR.save()); keptGrid.setMode('details');
t.eq('a details read is not touched by the list read', keptGrid.view().count, 0);
gridR.setMode('grid');
t.eq('a new list read starts empty', gridR.view().count, 0);

// The details read of a hurt Pokemon uses its max HP too.
t.eq('158 / 183 HP is 183', createReader().parse([line('158 / 183 HP', 0.5, 0.47, 0.2)], W, H).hp, '183 / 183');

// Even unmasked, the window's own wording is not read as a Pokemon.
r = reader(); feed(r, detail(), 3); feed(r, [...moves('Peck', 'Hydro Pump'), newAttack]); feed(r, caughtBox);
t.eq('the window is a checklist', r.panel('details'), ['✔ NAME|Cramorant\t✔ CP\t✔ HP\t? SHINY\t☐ SHADOW', '✔ M1\t✔ M2\t– M3\t✔ CATCH\t☐ CANDY']);
t.ok('swiped early: still kept, no ding', !r.view().ding && r.flush().count === 1 && r.text().includes('Cramorant,1191'), r.text());
t.eq('empty boxes', createReader().panel('details').join('\t').split('\t').filter(x => x.startsWith('☐')).length, 9);
const dynamaxPanel = ['✓ NEXT', '✔ CP', '– M3', 'CATCH', 'NEXT', 'SHINY ?', 'SHADOW', 'NAME', '✔ Dynamax  Airstream 1 · guard 0 · spirit 0', '☐ Gigantamax  Hydrosnipe ? · guard ? · spirit ?'];
r = reader(); feed(r, detail(), 3);
const own = [...r.panel('details'), ...r.panel('ivs'), ...dynamaxPanel].map((text, i) => line(text, 0.4, 0.2 + i * 0.03, 0.4));
t.eq('the window wording parses to nothing', reader().parse(own, W, H), {});

// A swipe from Snorunt 370 to Tornadus 1802 (the owner's run): frames with the old name, height and XL candy on the new page's
// CP, HP, weight, candy and type made an eighth Pokemon.
const mixedReader = () => { const x = createReader(); x.setData({ species: { Snorunt: [[95, 95, 137]], Tornadus: [[266, 164, 188]] }, cpm: data.cpm,
  types: { Snorunt: ['ice'], Tornadus: ['flying'] } }); return x; };
const pg = (name, cp, hp, kg, ht, type, candy, xl) => [...(cp ? [line('CP' + cp, 0.5, 0.1)] : []), ...(name ? [line(name, 0.5, 0.44, 0.4, 0.035)] : []),
  line(hp + ' / ' + hp + ' HP', 0.5, 0.495, 0.3), line(kg, 0.18, 0.56), line(ht, 0.82, 0.56), line(type, 0.5, 0.585), line(candy, 0.5, 0.65),
  line(xl, 0.8, 0.65), line('SNORUNT CANDY', 0.5, 0.68)];
const s370 = pg('Snorunt', 370, 77, '12.82kg', '0.65m', 'ICE', '180', '23');
const t1802 = pg('Tornadus', 1802, 119, '82.15kg', '1.59m', 'FLYING', '6', '6');
const two = r => r.reads.map(x => x.name + ' ' + x.cp);
for (const [what, frames] of [
  ['one frame with everything', [pg('Snorunt', 1802, 119, '82.15kg', '0.65m', 'FLYING', '6', '23')]],
  ['several such frames', Array(4).fill(pg('Snorunt', 1802, 119, '82.15kg', '0.65m', 'FLYING', '6', '23'))],
  ['name first, CP in the next frame', [pg('Snorunt', 0, 119, '82.15kg', '0.65m', 'FLYING', '6', '23'), pg('', 1802, 119, '82.15kg', '0.65m', 'FLYING', '6', '23')]],
  ['no types line: the CP alone is impossible', [pg('Snorunt', 0, 119, '82.15kg', '0.65m', '', '6', '23'), pg('', 1802, 119, '82.15kg', '0.65m', '', '6', '23'),
    pg('', 1802, 119, '82.15kg', '0.65m', '', '6', '23')]]]) {
  r = mixedReader(); feed(r, s370, 3); frames.forEach(f => feed(r, f));
  feed(r, t1802, 3); r.flush();
  t.eq('mixed swipe (' + what + '): no extra Pokemon', two(r.view()), ['Snorunt 370', 'Tornadus 1802']);
}
// A half read that does not contradict itself (two of one species) gives way to the whole one with its CP, HP and weight.
r = mixedReader();
feed(r, pg('Tornadus', 1802, 119, '82.15kg', '0.65m', 'FLYING', '6', '6'), 3); feed(r, t1802, 3); r.flush();
t.eq('same CP, HP and weight: the later page replaces the half read', r.view().reads.map(x => x.height), ['1.59m']);

// The owner's Sableye 829 box: RECEIVED (the egg, West Haven, 10/5/2026) above HATCHED (Naugatuck, 10/6/2026). Not a trade.
const eggGot = [line('RECEIVED', 0.27, 0.589, 0.15), line('West Haven, CT, United', 0.42, 0.615, 0.46), line('States', 0.25, 0.638, 0.12), line('10/5/2026', 0.27, 0.663, 0.16)];
const eggOut = [line('HATCHED', 0.27, 0.702, 0.15), line('Naugatuck, CT, United States', 0.43, 0.721, 0.47), line('10/6/2026', 0.27, 0.746, 0.16)];
const eggPage = [...status, line('CP829', 0.5, 0.1), line('Sableye', 0.5, 0.44, 0.4, 0.035), line('90 / 90 HP', 0.5, 0.495, 0.3), line('15.99kg', 0.18, 0.56), line('0.62m', 0.82, 0.56)];
for (const [what, frames] of [['one frame', [[...eggGot, ...eggOut]]], ['RECEIVED alone first', [eggGot, eggGot, eggGot, [...eggGot, ...eggOut]]],
  ['HATCHED first, then RECEIVED alone', [eggOut, eggGot, eggGot, eggGot]]]) {
  r = createReader(); feed(r, eggPage, 3); frames.forEach(f => feed(r, [...status, line('90 / 90 HP', 0.5, 0.2, 0.3), ...f]));
  const x = r.view().reads[0];
  t.eq('egg received then hatched (' + what + '): hatched, not traded', [x.caught, x.place, x.date, x.traded || ''], ['HATCHED', 'Naugatuck, CT, United States', '10/6/2026', '']);
}

// The owner's run: the floating window hides the lines under RECEIVED at first. The HATCHED box's date is not RECEIVED's,
// its place is not added to RECEIVED's, and RECEIVED alone is not a trade.
const hid = (name, frames, want) => {
  r = createReader(); feed(r, eggPage, 3); frames.forEach(f => feed(r, [...status, line('90 / 90 HP', 0.5, 0.2, 0.3), ...f], 3));
  const x = r.view().reads[0];
  t.eq(name, [x.caught, x.place, x.date || '', x.traded || ''], want);
};
const [got, town1, town2, day1] = eggGot, [, town3, day2] = eggOut;
hid('RECEIVED with its date and HATCHED hidden', [[got, town1, town2, day2]], ['RECEIVED', 'West Haven, CT, United States', '', '']);
hid('RECEIVED with only the HATCHED place and date under it', [[got, town1, town2, town3, day2]], ['RECEIVED', 'West Haven, CT, United States', '', '']);
hid('then the whole box', [[got, town1, town2, day2], [got, town1, town2, day1], [...eggGot, ...eggOut]], ['HATCHED', 'Naugatuck, CT, United States', '10/6/2026', '']);
hid('RECEIVED with its own date, nothing below seen', [eggGot], ['RECEIVED', 'West Haven, CT, United States', '10/5/2026', '']);
const firstFrom = [line('CAUGHT IN THE WILD', 0.45, 0.702, 0.5), line('Naugatuck, CT, United States', 0.43, 0.721, 0.47), line('9/1/2026', 0.27, 0.746, 0.16)];
hid('a real trade, both boxes', [[...eggGot, ...firstFrom]], ['CAUGHT IN THE WILD', 'Naugatuck, CT, United States', '9/1/2026', 'yes']);
hid('a real trade, one box at a time', [eggGot, firstFrom], ['CAUGHT IN THE WILD', 'Naugatuck, CT, United States', '9/1/2026', 'yes']);

// Shiny from the sparkles around the model. The sky grid is the whiteness of the frame from 7% to 33% of its height, drawn
// here: four-pointed sparkles at any angle, six-armed snowflakes, embers (short streaks), the CP arc and a round dot.
const SW = 592, SH = 335;
function sky(shapes) {
  const v = new Array(SW * SH).fill(70);
  // An arm tapers from the centre to its tip, with soft edges.
  const arm = (cx, cy, len, ang, bright) => {
    for (let y = Math.max(0, cy - len - 3); y < Math.min(SH, cy + len + 3); y++) for (let x = Math.max(0, cx - len - 3); x < Math.min(SW, cx + len + 3); x++) {
      const d = (x - cx) * Math.cos(ang) + (y - cy) * Math.sin(ang), off = Math.abs((y - cy) * Math.cos(ang) - (x - cx) * Math.sin(ang));
      if (d < 0 || d > len) continue;
      const cover = Math.max(0, Math.min(1, 0.6 + 2 * (1 - d / len) - off)), c = 70 + cover * (bright - 70 - 40 * d / len);
      v[y * SW + x] = Math.max(v[y * SW + x], c);
    } };
  for (const s of shapes) {
    const n = { star: 4, flake: 6, ember: 2, dot: 0 }[s[0]], [, x, y, len, turn = 0] = s;
    for (let k = 0; k < n; k++) arm(x, y, len, turn + k * 2 * Math.PI / n, s[0] === 'ember' ? 180 : 250);
    if (s[0] === 'dot') for (let dy = -len; dy <= len; dy++) for (let dx = -len; dx <= len; dx++) if (dx * dx + dy * dy <= len * len) v[(y + dy) * SW + x + dx] = 250;
  }
  for (let a = Math.PI; a < 2 * Math.PI; a += 0.002) for (let k = -2; k <= 2; k++)   // the CP arc
    { const x = Math.round(296 + Math.cos(a) * (240 + k)), y = Math.round(270 + Math.sin(a) * (200 + k)); if (y >= 0 && y < SH) v[y * SW + x] = 240; }
  return { w: SW, h: SH, v };
}
const star = (x, y, turn) => ['star', x, y, 16, turn];
const found = shapes => createReader().sparkles(sky(shapes)).length;
t.eq('a sparkle is found at any angle', [0, 0.4, Math.PI / 4, 1.2].map(a => found([star(120, 120, a)])), [1, 1, 1, 1]);
t.eq('snowflakes, embers, dots and the arc are not sparkles', found([['flake', 120, 120, 18], ['flake', 450, 90, 14, 0.3], ['flake', 80, 250, 22, 0.7],
  ['ember', 160, 200, 16, 1], ['ember', 500, 250, 12], ['dot', 200, 80, 5]]), 0);
t.eq('the favourite star, the CP and the model are left out', found([star(540, 40, 0), star(296, 25, 0), star(296, 250, 0)]), 0);
t.eq('a sparkle under our window is left out', createReader().sparkles(sky([star(120, 120, 0)]), [{ x0: 0.1, x1: 0.4, y0: 0.1, y1: 0.25 }]).length, 0);
const shinyPage = [...status, line('CP177', 0.5, 0.1), line('Vulpix', 0.5, 0.44, 0.4, 0.035), line('45 / 45 HP', 0.5, 0.47, 0.3), line('10.33kg', 0.18, 0.56), line('0.58m', 0.82, 0.56)];
const shinyAfter = (skies, extra = []) => { const x = createReader(); skies.forEach(sh => x.feed(shinyPage, W, H, { sky: sky(sh) })); if (extra.length) feed(x, [...shinyPage, ...extra], 2); x.flush();
  const o = x.view().reads[0]; return o.shiny || (o.maybeShiny ? 'maybe' : ''); };
const moving = [[star(120, 120, 0)], [star(450, 180, 0.8)], [star(150, 280, 0.3)]];
t.eq('three reads with sparkles at different places: a maybe for the owner, never a tick', shinyAfter(moving), 'maybe');
t.eq('two reads are not enough', shinyAfter(moving.slice(0, 2).concat([[]])), '');
t.eq('one fixed bright shape is not enough', shinyAfter(Array(6).fill([star(120, 120, 0)])), '');
t.eq('snow only: unknown, not "no"', shinyAfter(Array(6).fill([['flake', 120, 120, 18]])), '');
t.eq('a location card (its background may sparkle): unknown', shinyAfter(moving, [line('LOCATION', 0.5, 0.9)]), '');
r = createReader(); moving.forEach(sh => r.feed(shinyPage, W, H, { sky: sky(sh) })); r.flush();
const chip = r.view().reads[0];
t.eq('the sky is asked for at the top of a page only', [r.wantsSky(shinyPage), r.wantsSky(shinyPage.filter(l => !/HP/.test(l.t)))], [true, false]);
r.setFlag(chip.id, 'shiny', 'no'); moving.forEach(sh => r.feed(shinyPage, W, H, { sky: sky(sh) }));
t.eq("the owner's no stays", r.view().reads[0].shiny, 'no');

// Our window at the bottom of the screen (the owner's phone): its mask reached into the bars' regions and hid all three.
const hpLineOf = a => a.find(l => l.t === 'HP') ;
const hpMid = l => l.y + l.h / 2;
const windowAt = y0 => ({ panel: [0.03, y0, 0.97, y0 + 0.1], bars: [15, 11, 12].map(bar) });
const hpRow = hpMid(hpLineOf(sno));
r = ir(); [1, 2].forEach(() => { v = r.feed(sno, W, H, windowAt(hpRow + 0.0277)); });
t.eq('a window just below the HP bar does not block the appraisal', v.ivs.map(x => x.iv), [[15, 11, 12]]);
r = ir(); [1, 2].forEach(() => { v = r.feed(sno, W, H, windowAt(hpRow + 0.012)); });
t.eq('a window over the HP bar still does', v.ivs.length, 0);
// CP read, then covered: the same weight says it is the same Pokemon. Another weight carries nothing over.
const noCp = lines => lines.filter(l => !/^CP/.test(l.t));
r = ir(); see(r, sno, [15, 11, 12]); v = see(r, noCp(sno), [15, 11, 12]);
t.eq('CP covered after it was read: taken', v.ivs.map(x => [x.name, x.cp]), [['Snorunt', 370]]);
r = ir(); see(r, sno, [15, 11, 12]); v = see(r, noCp(sno).map(l => (l.t === '12.82kg' ? { ...l, t: '11.11kg' } : l)), [15, 11, 12]); v = see(r, noCp(sno).map(l => (l.t === '12.82kg' ? { ...l, t: '11.11kg' } : l)), [15, 11, 12]);
t.eq('the next one with its CP covered gets no CP of the one before', v.ivs.length, 0);
r = ir(); [1, 2, 3].forEach(() => see(r, sno, [2, 2, 2])); v = see(r, vul, [3, 1, 14]);
t.eq('left without its IVs: the "missed" sound, once', [v.miss, see(r, vul, [3, 1, 14]).miss], [true, undefined]);
r = ir(); [1, 2, 3].forEach(() => see(r, sno, [15, 11, 12])); v = see(r, vul, [3, 1, 14]);
t.eq('left after it was taken: no such sound', v.miss, undefined);
// No Dynamax badge between the weight and the candy counts: proven absent. With the gap of the badge, or one line missing: not.
const card = (candyY, extra = []) => [line('90 / 90 HP', 0.5, 0.2), line('8.64kg', 0.18, 0.45), line('SABLEYE CANDY', 0.5, candyY), ...extra];
const noBadge = lines => createReader().parse(lines, W, H).noDmax;
t.eq('no badge is proven only when the space for it is not there', [noBadge(card(0.575)), noBadge(card(0.63)), noBadge(card(0.575).filter(l => !/kg/.test(l.t))), noBadge(card(0.63, [line('Dynamax', 0.5, 0.52)]))],
  ['yes', undefined, undefined, undefined]);

// Snorunt, not shiny, among snowflakes (the owner's phone ticked it): whatever the sky does, nothing is ticked.
const snowPage = shinyPage.map(l => (l.t === 'Vulpix' ? { ...l, t: 'Snorunt' } : l));
r = createReader(); [0, 0.3, 0.7, 1.1].forEach((a, i) => r.feed(snowPage, W, H, { sky: sky([['flake', 120 + i * 90, 120, 18, a], ['flake', 450, 90 + i * 40, 14, a]]) })); r.flush();
t.eq('turning snowflakes: nothing, not even a maybe', [r.view().reads[0].shiny || '', r.view().reads[0].maybeShiny || ''], ['', '']);
// A mega label cut off at the edge is not a third form.
const megaTile = (name, n, x) => [line(n, x, 0.7, 0.1), line(name + ' MEGA', x, 0.72, 0.2), line('ENERGY', x, 0.74, 0.12)];
r = createReader(); feed(r, [...shinyPage, ...megaTile('FROSLASS', '20', 0.3), ...megaTile('GLALIE', '50', 0.7)], 2); feed(r, [...shinyPage, ...megaTile('LALIE', '50', 0.7)], 2); r.flush();
t.eq('a cut-off GLALIE is not a species', r.view().reads[0].megaEnergy, 'FROSLASS 20; GLALIE 50');
// The date of a box seen after its heading went under the window.
const hatchPage = [...shinyPage, line('HATCHED', 0.5, 0.8, 0.3), line('Naugatuck, CT. United States', 0.5, 0.83, 0.6)];
r = createReader(); feed(r, hatchPage, 3); feed(r, [...shinyPage, line('Naugatuck, CT. United', 0.5, 0.92, 0.6), line('10/6/2026', 0.3, 0.945, 0.2)], 2); r.flush();
t.eq('the date is kept, the period is a comma', [r.view().reads[0].date, r.view().reads[0].place], ['10/6/2026', 'Naugatuck, CT, United States']);

// A clear case ticks by itself: stars turning up at new places, read after read, for 1.5 s or more.
const clock = Date.now; let ms = 0; Date.now = () => ms;
const timed = (skies, step = 600, extra = []) => { const x = createReader(); let said = []; ms = 0;
  skies.forEach(sh => { ms += step; said = said.concat(x.feed(shinyPage, W, H, { sky: sky(sh) }).debug); }); if (extra.length) feed(x, [...shinyPage, ...extra], 2); x.flush();
  const o = x.view().reads[0]; return [o.shiny || (o.maybeShiny ? 'maybe' : ''), said]; };
const many = [[star(120, 120, 0)], [star(450, 180, 0.8)], [star(150, 280, 0.3)], [star(500, 90, 1.1)], [star(90, 200, 0.5)]];
let out2 = timed(many);
t.eq('stars at new places over 1.5 s: shiny', out2[0], 'yes');
t.ok('each sighting and the tick are in the log', out2[1].filter(l => /^sparkle: Vulpix 177, sighting/.test(l)).length === 4 && out2[1].some(l => /-> shiny \(\d+ reads with a new place/.test(l)), out2[1]);
t.eq('the same, all within a second: only a maybe', timed(many, 200)[0], 'maybe');
t.eq('the same stars staying put, however long: only a maybe', timed(Array(8).fill([star(120, 120, 0), star(450, 180, 0.8), star(150, 280, 0.3)]))[0], 'maybe');
t.eq('a location card seen later takes the tick back', timed(many, 600, [line('LOCATION', 0.5, 0.9)])[0], '');
t.eq('snowflakes for as long: nothing', timed([0, 1, 2, 3, 4, 5].map(i => [['flake', 100 + i * 80, 120, 18, i * 0.3]]))[0], '');
Date.now = clock;

// The owner's run: "Sudowoodo" read turned upside down ("opooMopns"), with the same CP, HP and weight.
const nameData = { cpm: data.cpm,   // Litwick CP 689 at HP 100; no Delibird of 72 HP has that CP
   species: { Sudowoodo: [[167, 176, 172]], Delibird: [[128, 90, 128]], Litwick: [[108, 98, 137]] } };
const nr = () => { const x = createReader(); x.setData(nameData); return x; };
const pageOf = (name, cp, hp, kg, m) => [...status, ...(cp ? [line('CP' + cp, 0.5, 0.1)] : []), line(name, 0.5, 0.43, 0.3, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.47, 0.3), line(kg, 0.18, 0.56), line(m, 0.82, 0.56)];
const sudo = n => pageOf(n, 913, 96, '38.0kg', '1.2m'), names = x => x.flush().reads.map(o => o.name + ' ' + o.cp);
for (const [what, order] of [['after the name', ['Sudowoodo', 'Sudowoodo', 'opooMopns', 'opooMopns', 'opooMopns']], ['before it', ['opooMopns', 'opooMopns', 'Sudowoodo', 'Sudowoodo', 'Sudowoodo']], ['with no CP first', ['', 'opooMopns', 'opooMopns', 'opooMopns']]]) {
  const x = nr(); order.forEach(n => x.feed(n ? sudo(n) : pageOf('Sudowoodo', 0, 96, '38.0kg', '1.2m'), W, H));
  t.eq('a name that is no species does not replace the species on the same page (' + what + ')', names(x), ['Sudowoodo 913']);
}
const nick = nr(); feed(nick, sudo('Rocky'), 4);
t.eq('a nickname is kept', names(nick), ['Rocky 913']);
feed(nick, pageOf('Delibird', 454, 72, '16.0kg', '0.9m'), 4);
t.eq('and the next Pokemon is its own', names(nick), ['Rocky 913', 'Delibird 454']);
// Two junk rows from the owner's run: one page's name and HP with the CP and weight of the page swiped to.
const blend = (order) => { const x = nr(), delibird = pageOf('Delibird', 0, 72, '2.55kg', '0.79m');
  const frames = { junk: [[...delibird, line('CP689', 0.5, 0.1), line('CAUGHT DURING FIELD RESEARCH', 0.5, 0.86, 0.6)], 3], litwick: [pageOf('Litwick', 689, 100, '2.55kg', '0.35m'), 4] };
  order.forEach(k => feed(x, frames[k][0], frames[k][1])); return names(x); };
t.eq('a page with another page\'s impossible CP and weight is no row (blend first)', blend(['junk', 'litwick']), ['Litwick 689']);
t.eq('the same, blend last', blend(['litwick', 'junk']), ['Litwick 689']);
const topless = nr(); feed(topless, [...pageOf('Delibird', 0, 72, '16.0kg', '0.9m'), line('CAUGHT IN THE WILD', 0.5, 0.86, 0.6)], 4);
t.eq('a page whose top was never seen is still kept', names(topless), ['Delibird 0']);
t.eq('the shadow icon read before the heading, and a misread "States"', (() => { const c = createReader().parse([line('R CAUGHT AFTER DEFEATING GRUNT', 0.5, 0.86, 0.6), line('West Haven, CT, United Statos', 0.45, 0.885, 0.6)], W, H); return [c.caught, c.place]; })(),
  ['CAUGHT AFTER DEFEATING GRUNT', 'West Haven, CT, United States']);

t.exit();
