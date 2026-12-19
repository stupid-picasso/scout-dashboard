#!/usr/bin/env node
/**
 * test_unknown_moves_replaced.js - a copy with NO moves on file is not offered as "Replaced by" / dominated when the winner's moves ARE known:
 * the unknown moves may include a legacy or elite move. Both sides unknown behaves as before.
 * USAGE: node scripts/test_unknown_moves_replaced.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs'), path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1; let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const mk = (w) => {
  const c = {
    goodLeagues() { return [{ lk: 'great', rank: 90, to: 'Sableye', form: '' }]; }, isShadow() { return false; }, leagueIndexOf() { return {}; },
    leagueListFor() { return [{ q: w, rank: 97, steps: 0, toName: 'Sableye' }]; }, leagueWinner(l) { return l[0]; }, leagueCopyBeats() { return true; }
  };
  ['replacedBy', 'moveCoverOk'].forEach(n => { const f = method(n); if (f) c[n] = f.bind(c); });
  return c;
};
const base = { dex: 302, name: 'Sableye', form: '' };
const L = (o) => ({ ...base, idx: 1, cp: 818, ...o }), W = (o) => ({ ...base, idx: 2, cp: 829, ...o });
const rep = (l, w) => { const p = mk(w).replacedBy(l, {}); return p ? p.q.idx : null; };
const mv = { quickMove: 'Shadow Claw', chargeMove: 'Foul Play' };
t.eq('U1 loser moves unknown, winner moves known: not replaced', rep(L({}), W(mv)), null);
t.eq('U2 both unknown: still replaced', rep(L({}), W({})), 2);
t.eq('U3 both known and covered: still replaced', rep(L(mv), W(mv)), 2);
t.eq('U4 moveCoverOk directly: unknown loser, known winner is false', mk(W(mv)).moveCoverOk(L({}), W(mv)), false);
t.eq('U5 moveCoverOk directly: both unknown is true', mk(W({})).moveCoverOk(L({}), W({})), true);
// dominatedDuplicates uses the same gate
const dd = method('dominatedDuplicates');
const run = (l, w) => {
  const c = { ivsOf: p => [p.a, p.d, p.s], keepKey: p => p.dex + '|', keepContext: () => ({}), keepReasons: () => [], needsAppraisal: () => false, isShadow: () => false, isPurified: () => false };
  c.moveCoverOk = method('moveCoverOk').bind(c);
  return dd.call(c, [{ ...l, a: 10, d: 10, s: 10, lvlMin: 10 }, { ...w, a: 15, d: 15, s: 15, lvlMin: 20 }]).length;
};
t.eq('U6 dominated: unknown loser vs known winner is not listed', run(L({}), W(mv)), 0);
t.eq('U7 dominated: both unknown is listed', run(L({}), W({})), 1);
t.exit();
