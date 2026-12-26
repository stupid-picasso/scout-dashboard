#!/usr/bin/env node
/**
 * test_ios_reader_bugs.js - three reads that failed on the owner's phone: a hyphenated move ("Power-Up Punch"), a CP with its
 * "P" covered ("C 1768"), and Armored Mewtwo, whose CP and HP only fit the armored stats.
 */
const path = require('path');
const { checker, REPO, loadMechanics } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker(), m = loadMechanics();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });
const status = [line('9:41', 0.14, 0.03, 0.1), line('87', 0.88, 0.03, 0.05)];
const page = (name, hp, top, extra = []) => [...status, ...top, line(name, 0.5, 0.44, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.495, 0.3), ...extra];
const dex = n => Number(Object.keys(m.DEX_NAMES).find(d => m.DEX_NAMES[d] === n));
const data = {
  species: { Mewtwo: [m.BASE_STATS[150], m.BASE_STATS_BY_FORM['150_a']], Hitmonchan: [m.BASE_STATS[dex('Hitmonchan')]] },
  cpm: Object.values(m.CPM), fast: ['counter', 'lock on', 'mud slap'], charged: ['power up punch', 'x scissor', 'thunder punch'],
  alt: { Mewtwo: { base: m.BASE_STATS[150], forms: { a: m.BASE_STATS_BY_FORM['150_a'] } } }
};
const read = lines => { const r = createReader(); r.setData(data); return r.parse(lines, W, H); };

// Moves: letters only.
const moves = (fast, ...charged) => read([...status, line(fast, 0.3, 0.6), ...charged.map((c, i) => line(c, 0.3, 0.66 + i * 0.05))]);
let v = moves('Counter', 'Power-Up Punch', 'Thunder Punch');
t.eq('Power-Up Punch is read, in the spelling the app knows', v.charged, ['Power Up Punch', 'Thunder Punch']);
t.eq('X-Scissor, Lock-On, Mud-Slap', [moves('Lock-On', 'X-Scissor').fast, moves('Lock-On', 'X-Scissor').charged, moves('Mud-Slap').fast], ['Lock On', ['X Scissor'], 'Mud Slap']);

// CP with the P covered.
const hitmon = (top) => read(page('Mewtwo', 134, top));
t.eq('"C 1768" is the CP when the species can have it', hitmon([line('C 1768', 0.5, 0.1)]).cp, 1768);
t.eq('in two boxes too', hitmon([line('C', 0.42, 0.1, 0.04), line('1768', 0.53, 0.1, 0.14)]).cp, 1768);
t.eq('bare digits are not a CP', hitmon([line('1768', 0.5, 0.1)]).cp, undefined);
t.eq('nor a number the species cannot have', hitmon([line('C 68', 0.5, 0.1)]).cp, undefined);
t.eq('nor one off centre or low on the page', [hitmon([line('C 1768', 0.88, 0.1, 0.1)]).cp, hitmon([line('C 1768', 0.5, 0.27)]).cp], [undefined, undefined]);
t.eq('nor without a known species', read(page('Bobby', 134, [line('C 1768', 0.5, 0.1)])).cp, undefined);

// Armored Mewtwo.
v = hitmon([line('CP1768', 0.5, 0.1)]);
t.eq('1768 CP with 134 HP fits only the armored stats', [v.cp, v.form], [1768, 'a']);
t.eq('with the P covered as well', hitmon([line('C 1768', 0.5, 0.1)]).form, 'a');
const usual = (() => { const f = m.BASE_STATS[150], c = m.CPM[20] || Object.values(m.CPM)[38];
  return { hp: Math.floor((f[2] + 15) * c), cp: Math.floor((f[0] + 15) * Math.sqrt(f[1] + 15) * Math.sqrt(f[2] + 15) * c * c / 10) }; })();
t.eq('a normal Mewtwo gets no form', read(page('Mewtwo', usual.hp, [line('CP' + usual.cp, 0.5, 0.1)])).form, undefined);

// The app sends the forms.
const src = require('fs').readFileSync(path.join(REPO, 'pokemon-mechanics.js'), 'utf8');
t.ok('the web app sends the differing forms to the reader', /forms, types, alt \}/.test(src));
t.exit();
