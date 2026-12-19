#!/usr/bin/env node
/**
 * test_replacedby_moves.js - "Replaced by your X CP" counts moves too (same moveCoverOk gate as dominatedDuplicates). A copy with its second
 * charged move, or a move the replacement lacks, is not replaceable; a replacement with no moves on file only replaces a copy with none.
 * USAGE: node scripts/test_replacedby_moves.js     SCOUT_SRC=<path> runs it on another copy of the source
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
// The league machinery is stubbed so a winner always exists and beats p: only the move gate decides.
const mk = (p, w) => {
  const c = {
    goodLeagues() { return [{ lk: 'great', rank: 90, to: 'Sableye', form: '' }]; }, isShadow() { return false; }, leagueIndexOf() { return {}; },
    leagueListFor() { return [{ q: w, rank: 97, steps: 0, toName: 'Sableye' }]; }, leagueWinner(l) { return l[0]; }, leagueCopyBeats() { return true; }
  };
  ['replacedBy', 'moveCoverOk'].forEach(n => { const f = method(n); if (f) c[n] = f.bind(c); });
  return c;
};
const base = { dex: 302, name: 'Sableye', form: '' };
const L = (o) => ({ ...base, idx: 1, cp: 818, ...o }), W = (o) => ({ ...base, idx: 2, cp: 829, ...o });
const rep = (l, w) => { const p = mk(l, w).replacedBy(l, {}); return p ? p.q.idx : null; };
const same = { quickMove: 'Shadow Claw', chargeMove: 'Foul Play' };
t.eq('R1 control: same moves, better IVs: replaced', rep(L(same), W(same)), 2);
t.eq('R2 loser knows a move the replacement lacks (Zacian Snarl vs Quick Attack): not replaced', rep(L({ quickMove: 'Snarl', chargeMove: 'Close Combat' }), W({ quickMove: 'Quick Attack', chargeMove: 'Close Combat' })), null);
t.eq('R3 loser has its second charged move: not replaced', rep(L({ ...same, chargeMove2: 'Power Gem' }), W({ ...same, chargeMove2: 'Power Gem' })), null);
t.eq('R4 replacement has no moves on file, loser has some: not replaced', rep(L(same), W({})), null);
t.eq('R5 neither has moves on file: replaced', rep(L({}), W({})), 2);
t.eq('R6 replacement knows more: replaced', rep(L(same), W({ ...same, chargeMove2: 'Power Gem' })), 2);
t.exit();
