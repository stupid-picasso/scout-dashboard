#!/usr/bin/env node
/**
 * test_trade_mark.js - the per-Pokemon "For trade" mark (forTrade, stored in ivOverrides like the favourite).
 *   T1 toggle on/off through toggleTradeOf (one undo offer each) and bulkForTrade (all on, then all off)
 *   T2 persisted in ivOverrides (survives a JSON round trip) and carried to the new record on a power-up merge
 *   T3 keepReasons lists "Marked for trade"; the bulk transfer split puts a marked one in the kept list; an unmarked one is unaffected
 *   T4 the Roster "For trade" filter returns only marked Pokemon, and the chip appears only when one is marked
 * USAGE: node scripts/test_trade_mark.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const roster = [{ idx: 'a', name: 'Aron' }, { idx: 'b', name: 'Bulbasaur' }];
function mk(state) {
  const calls = { undo: [] };
  const ctx = { calls, state: { ivOverrides: {}, selectedIdx: [], ...state },
    setState(u, cb) { Object.assign(this.state, typeof u === 'function' ? u(this.state) : u); if (cb) cb(); },
    haptic() {}, clearDerivedCaches() {}, queueCloudPush() {},
    offerUndo(label, keys) { calls.undo.push(label); },
    monWithOverrides(i) { return { ...roster.find(r => r.idx === i), ...this.state.ivOverrides[i] }; },
    effectiveRosterForMatch() { return roster.map(r => this.monWithOverrides(r.idx)); } };
  ['patchMons', 'patchMon', 'patchEach', 'toggleTradeOf', 'bulkForTrade', 'keepReasons'].forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const has = (c, n) => typeof c[n] === 'function';
const mon = (c, i) => c.monWithOverrides(i);

{ const c = mk({});
  if (has(c, 'toggleTradeOf')) { c.toggleTradeOf(mon(c, 'a')); } 
  t.eq('T1 toggle on', !!mon(c, 'a').forTrade, true);
  t.eq('T1 other Pokemon unaffected', !!mon(c, 'b').forTrade, false);
  if (has(c, 'toggleTradeOf')) c.toggleTradeOf(mon(c, 'a'));
  t.eq('T1 toggle off', !!mon(c, 'a').forTrade, false);
  t.eq('T1 two undo offers', c.calls.undo.length, 2);
  c.state.selectedIdx = ['a', 'b']; if (has(c, 'bulkForTrade')) c.bulkForTrade();
  t.eq('T1 bulk marks all', [mon(c, 'a').forTrade, mon(c, 'b').forTrade], [true, true]);
  c.state.selectedIdx = ['a', 'b']; if (has(c, 'bulkForTrade')) c.bulkForTrade();
  t.eq('T1 bulk again unmarks all', [!!mon(c, 'a').forTrade, !!mon(c, 'b').forTrade], [false, false]);
  c.toggleTradeOf && c.toggleTradeOf(mon(c, 'b'));
  const back = JSON.parse(JSON.stringify(c.state.ivOverrides));
  t.eq('T2 survives a JSON round trip', back.b && back.b.forTrade, true);
  t.eq('T2 unmarked one has no mark', !!(back.a && back.a.forTrade), false);
}
t.ok('T2 power-up merge carries the mark', /'backgroundKind', 'forTrade', 'noEvolve'/.test(SRC));
{ // keepReasons through the real keepFull, with every other method stubbed
  const c = mk({});
  const full = method('keepFull');
  const stub = new Proxy(c, { get: (o, k) => k in o ? o[k] : k === 'keepFull' ? full.bind(stub) : k === 'keepRules' ? () => ({ formCollectors: [] }) : k === 'mechanics' ? null : k === 'isSoftKeep' ? () => false : k === 'tierStaleNote' ? () => null : k === 'extraCopyOf' ? () => null : k === 'keeperOverrideOf' ? () => null : k === 'isShadow' ? () => false : k === 'cupKeepMap' ? () => new Map() : k === 'floatCut' ? () => ({ set: new Set() }) : (typeof k === 'string' ? () => [] : undefined) });
  const ctx = { cacheFull: new Map(), groups: new Proxy({}, { get: () => [] }) };
  const why = p => { try { return method('keepReasons').call(stub, p, ctx); } catch (e) { return ['ERR ' + e.stack.split('\n').slice(0,3).join('|')]; } };
  const marked = { idx: 'a', name: 'Aron', forTrade: true }, plain = { idx: 'b', name: 'Bulbasaur' };
  t.ok('T3 keepReasons lists Marked for trade', why(marked).indexOf('Marked for trade') >= 0, why(marked));
  t.ok('T3 an unmarked one is not given the reason', why(plain).indexOf('Marked for trade') < 0);
  const safe = [marked, plain].filter(p => !why(p).length);
  t.ok('T3 the bulk transfer split (no keep reasons) excludes the marked one', safe.indexOf(marked) < 0);
}
{ const m = /if \(rosterFilter === 'forTrade'\) return ([^;]+);/.exec(SRC);
  t.ok('T4 filter exists', !!m);
  const f = m ? new Function('p', 'return ' + m[1]) : () => true;
  t.eq('T4 filter returns only the marked', [{ n: 1, forTrade: true }, { n: 2 }].filter(f).map(p => p.n), [1]);
  t.ok('T4 chip appears only when one is marked', /roster\.some\(p => p\.forTrade\) \? \[\{ key: 'forTrade'/.test(SRC)); }
t.exit();
