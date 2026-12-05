#!/usr/bin/env node
/**
 * test_cp_covered_keep.js - a Pokemon whose CP is partly hidden behind it keeps a CP that was READ when it fits the HP and the Power Up cost,
 * even if the visible digits the reader reported disagree with it (recoverItemCp). On the real method source and the real mechanics data.
 *   T1 Noivern 2828, HP 169, 12,000 dust, visible digits "?2??" (wrong): keeps 2828, tagged CHECK CP, cpFrom 'read-fits'
 *   T2 Duraludon 1694, HP 109, 2,500 dust, nothing visible: keeps 1694 the same way
 *   T3 a read CP that does not fit (Noivern 2138): no CP, candidates kept, cpFrom 'hidden', as before
 *   T4 a unique roster row with the same name and HP agreeing with the digits wins over the read CP
 *   T5 no read CP: unchanged (never read-fits)
 * USAGE: node scripts/test_cp_covered_keep.js [path to the app source]
 */
const fs = require('fs');
const path = require('path');
const { loadMechanicsContext, checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.argv[2] || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const { m } = loadMechanicsContext();
const t = checker();
function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '" in the source');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
const ctx = { mechanics: m };
['baseStatCandidates(item)', 'cpAssess(item)', 'recoverItemCp(item, roster)'].forEach(sig => {
  const n = sig.slice(0, sig.indexOf('(')), a = sig.slice(sig.indexOf('(') + 1, -1);
  ctx[n] = new Function(...a.split(', '), body(sig + ' {')).bind(ctx);
});
const noivern = o => ({ name: 'Noivern', dex: 715, cp: 2828, cpCovered: true, cpVisible: '?2??', hp: 169, powerUpDust: 12000, powerUpCandy: 12, powerUpIsXl: false, ...o });
const dura = o => ({ name: 'Duraludon', dex: 884, cp: 1694, cpCovered: true, cpVisible: '???', hp: 109, powerUpDust: 2500, powerUpCandy: 2, powerUpIsXl: false, ...o });
const run = (item, roster) => ctx.recoverItemCp(item, roster || []);

let r = run(noivern());
t.ok('T1 Noivern keeps the read 2828', r.cp === 2828, r.cp);
t.ok('T1 tagged CHECK CP', r.cpCheck === true);
t.ok('T1 cpFrom read-fits', r.cpFrom === 'read-fits', r.cpFrom);
t.ok('T1 note says to check it', /fits the HP and the Power Up cost/.test(r.cpNote || ''), r.cpNote);
r = run(dura());
t.ok('T2 Duraludon keeps the read 1694', r.cp === 1694 && r.cpCheck === true && r.cpFrom === 'read-fits', [r.cp, r.cpCheck, r.cpFrom]);
r = run(noivern({ cp: 2138 }));
t.ok('T3 a read CP that does not fit is dropped as before', r.cp === null && r.cpCheck === true && r.cpFrom === 'hidden', [r.cp, r.cpCheck, r.cpFrom]);
r = run(noivern({ cpVisible: '28?8' }), [{ name: 'Noivern', cp: 2818, hp: 169 }]);
t.ok('T4 a unique roster row agreeing with the digits wins', r.cp === 2818 && r.cpFrom === 'roster' && r.cpCheck === false, [r.cp, r.cpFrom, r.cpCheck]);
r = run(noivern({ cp: null }));
t.ok('T5 no read CP: not read-fits', r.cpFrom !== 'read-fits' && (r.cp === null || r.cpFrom === 'solved'), [r.cp, r.cpFrom]);
t.exit(t.pass + ' passed, ' + t.fail + ' failed');
