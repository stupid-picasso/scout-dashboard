#!/usr/bin/env node
/**
 * test_flag_import.js - accuracy of the costume / background / shiny import from the game's search (Scout Dashboard.dc.html):
 * ghost tiles of a recording are not marked (gridResult), a misread CP is offered as "probably" and never marked by itself, twins take the
 * copy already suspected first, and a suspected costume / background is a soft keep. Real method source is extracted from the shipped file;
 * FLAG_IMPORT_SRC=<path> points it at an older copy (to prove the tests fail on it).
 *
 * USAGE: node scripts/test_flag_import.js
 */
const fs = require('fs');
const path = require('path');
const { loadMechanics } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.FLAG_IMPORT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
function body(sig) {
  const i = SRC.indexOf(sig), open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
function make(names, stubs, state) {
  const ctx = { mechanics: m, state: state || {}, ...stubs };
  names.forEach(n => {
    const at = SRC.indexOf('\n  ' + n + '(');
    if (at < 0) throw new Error('no method ' + n);
    const sig = SRC.slice(at + 1, SRC.indexOf('{', at));
    const args = sig.slice(sig.indexOf('(') + 1, sig.lastIndexOf(')')).split(',').map(x => x.trim()).filter(Boolean);
    ctx[n] = new Function(...args, body(sig.trim() + ' {')).bind(ctx);
  });
  return ctx;
}
let pass = 0; const failures = [];
function check(name, actual, expected) { const a = JSON.stringify(actual), e = JSON.stringify(expected); if (a === e) pass++; else failures.push('  ' + name + '\n    expected: ' + e + '\n    actual:   ' + a); }
const mon = (idx, name, cp, o) => ({ idx, name, cp, ...(o || {}) });
const R = (name, cp, n) => ({ name, cp, n: n || 1 });
const t = (name, cp) => ({ name, cp });
const flagCtx = (roster, state) => make(['costumeNorm', 'flagMatch', 'gridMerge', 'gridResult'], { roster, effectiveRosterForMatch() { return this.roster; } }, { costumeKind: '', ...(state || {}) });

// ---- 1. ghost tiles of a recording (video path) ----
(function ghosts() {
  const roster = [mon('s1', 'Staryu', 393), mon('p1', 'Piplup', 844), mon('g1', 'Gengar', 200)];
  const c = flagCtx(roster);
  // frame 2 shares nothing with frame 1 (a jump), so its top row (Staryu, Eevee, Rattata) is suspect: the cut-off row can read as another row's CP
  const res = c.gridResult([[t('Pikachu', 100), t('Gengar', 200), t('Zubat', 300)], [t('Staryu', 393), t('Eevee', 500), t('Rattata', 50), t('Piplup', 844)]], [], 'costume');
  check('a Staryu read only in the cut-off top row after a jump is not marked, although the roster has one at that CP', res.idxs, ['g1', 'p1']);
  check('it is listed to check by hand, and the tiles are still counted', [res.unconfirmed, res.tiles], [['Staryu 393'], 7]);
  const back = c.gridResult([[t('Pikachu', 100), t('Staryu', 393), t('Gengar', 200), t('Zubat', 300)], [t('Staryu', 393), t('Eevee', 500), t('Rattata', 50), t('Piplup', 844)]], [], 'costume');
  check('a read that another frame backs up counts as before', [back.idxs.indexOf('s1') >= 0, back.unconfirmed], [true, []]);
  const clean = c.gridResult([[t('Pikachu', 100), t('Gengar', 200), t('Zubat', 300), t('Piplup', 844)], [t('Zubat', 300), t('Piplup', 844), t('Gengar', 200)]], [], 'costume');
  check('a stitched recording has nothing unconfirmed', [clean.unconfirmed, clean.idxs], [[], ['g1', 'p1']]);
  const marked = flagCtx([mon('c1', 'Pidgey', 100), mon('c2', 'Rattata', 8, { costume: true }), mon('c3', 'Zubat', 40, { costume: true })]);
  const jump = marked.gridResult([[t('Pidgey', 100)], [t('Zubat', 40)]], [], 'costume');
  check('after a jump a tile for an already marked Pokemon still counts as already marked, nothing is held', [jump.idxs, jump.already, jump.unconfirmed, jump.tiles], [['c1'], 1, [], 2]);
  const none = c.gridResult([], [], 'costume');
  check('no frames: nothing, no throw', [none.idxs, none.unconfirmed], [[], []]);
})();

// ---- 2. a misread CP is offered, never marked ----
(function near() {
  const one = flagCtx([mon('a1', 'Piplup', 843), mon('b1', 'Gengar', 843)]).flagMatch([R('Piplup', 844)], 'costume');
  check('a CP one digit off is offered as probably, not marked', [one.idxs, one.near, one.unmatched], [[], [{ read: 'Piplup 844', idx: 'a1', name: 'Piplup 843' }], ['Piplup 844']]);
  const tie = flagCtx([mon('a1', 'Piplup', 843), mon('a2', 'Piplup', 845)]).flagMatch([R('Piplup', 844)], 'costume');
  check('two equally near copies: not guessed', tie.near, []);
  const far = flagCtx([mon('a1', 'Piplup', 600)]).flagMatch([R('Piplup', 844)], 'costume');
  check('a CP far away is not offered', far.near, []);
  const exact = flagCtx([mon('a1', 'Piplup', 844), mon('a2', 'Piplup', 843)]).flagMatch([R('Piplup', 844)], 'costume');
  check('a copy at the exact CP is matched, nothing is offered', [exact.idxs, exact.near], [['a1'], []]);
  const marked = flagCtx([mon('a1', 'Piplup', 843, { costume: true })]).flagMatch([R('Piplup', 844)], 'costume');
  check('an already marked copy is not offered again', marked.near, []);
  const two = flagCtx([mon('a1', 'Piplup', 843), mon('a2', 'Piplup', 903)]).flagMatch([R('Piplup', 844), R('Piplup', 904)], 'costume');
  check('two misreads, two copies: each pairs with its own', two.near.map(n => n.read + '>' + n.idx), ['Piplup 844>a1', 'Piplup 904>a2']);
  check('flagMatch with no reads does not throw', flagCtx([]).flagMatch([], 'shiny').near, []);
})();

// ---- 3. twins prefer the suspected copy ----
(function twins() {
  const c = flagCtx([mon('p1', 'Pidgey', 5), mon('p2', 'Pidgey', 5, { costumeSuspected: true })]).flagMatch([R('Pidgey', 5)], 'costume');
  check('costume: the suspected twin is the one marked', c.idxs, ['p2']);
  const b = flagCtx([mon('p1', 'Pidgey', 5), mon('p2', 'Pidgey', 5, { backgroundSuspected: true })]).flagMatch([R('Pidgey', 5)], 'background');
  check('background: the suspected twin is the one marked', b.idxs, ['p2']);
  const s = flagCtx([mon('p1', 'Pidgey', 5), mon('p2', 'Pidgey', 5, { shiny: true, shinyState: 'suspected' }), mon('p3', 'Pidgey', 5, { shiny: true, shinyState: null })]).flagMatch([R('Pidgey', 5, 2)], 'shiny');
  check('shiny: the suspected twin goes before the plain one, the confirmed one counts as already marked', [s.idxs, s.already], [['p2'], 1]);
  const plain = flagCtx([mon('p1', 'Pidgey', 5), mon('p2', 'Pidgey', 5)]).flagMatch([R('Pidgey', 5)], 'costume');
  check('no suspicion: the first twin as before', plain.idxs, ['p1']);
})();

// ---- 4. a suspected costume / background is a soft keep ----
(function keeps() {
  const FNS = ['keepKey', 'keepContext', 'keepRules', 'isSoftKeep', 'keepReasons', 'keepFull', 'tierStaleNote', 'extraCopyOf', 'floatCut', 'cutScoreRows', 'isShadow', 'isPurified', 'needsAppraisal'];
  const STUBS = {
    memoDeps: () => 0, sameDeps: (a, b) => a === b, raidRoleTypeBest: () => ({ r: {}, s: {} }), effectiveRosterForMatch() { return this.roster; },
    sizeProtected: () => false, sizeTagOf: () => '', leagueBestFor: () => [], masterBestFor: () => null, hasRaidRole: () => false, maxTopFor: () => null,
    risingReason: () => null, cupKeepMap: () => new Map(), tagKeepReason: () => null, sizeOf: () => null, lookalikeOf: () => null, formMismatchOf: () => null,
    megaTagFor: () => null, movesetDataNote: () => 'unknown', keeperOverrideOf: () => null, raidProfile: () => null, attackerCeilingOf: () => null,
    goodLeagues: () => [], bestRank: () => 0, masterRankFor: () => null, typesOf: () => [], starsOf: () => 0
  };
  let nextIdx = 1;
  const pk = (o) => ({ idx: nextIdx++, name: 'Pikachu', dex: 25, form: '', ivMeasured: true, atkIV: 1, defIV: 1, staIV: 1, ivAvg: 6.7, cp: 300, shadowPurified: '0', great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, ...o });
  const ctxOf = roster => { const ctx = make(FNS, { ...STUBS, roster }, { cutTarget: 300 }); return { ctx, c: ctx.keepContext(roster) }; };
  const sc = pk({ costumeSuspected: true }), sb = pk({ backgroundSuspected: true }), cf = pk({ costume: true, costumeSuspected: true }), plain = pk({});
  const roster = [sc, sb, cf, plain];
  const { ctx, c } = ctxOf(roster);
  const f = p => { const k = ctx.keepFull(p, c); return [k.hard, k.soft]; };
  check('a suspected costume is a soft keep, not a hard one', f(sc), [[], ['May be a costume (unconfirmed)']]);
  check('a suspected background is a soft keep', f(sb), [[], ['May be an event background (unconfirmed)']]);
  check('a confirmed costume keeps its own reason, no "may be"', f(cf)[0].concat(f(cf)[1]).filter(x => /May be/.test(x)), []);
  check('a Pokemon with no flag has neither', f(plain)[1].filter(x => /May be/.test(x)), []);
  check('isSoftKeep knows both', [ctx.isSoftKeep('May be a costume (unconfirmed)'), ctx.isSoftKeep('May be an event background (unconfirmed)'), ctx.isSoftKeep('Costume')], [true, true, false]);
})();

if (failures.length) { console.error('FAIL ' + failures.length + ' (passed ' + pass + ')\n' + failures.join('\n')); process.exit(1); }
console.log('test_flag_import: ' + pass + ' checks passed');
