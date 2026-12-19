#!/usr/bin/env node
/**
 * test_dominated_moves.js - "Beaten on every stat" counts moves too. A copy is NOT dominated when it knows a move the winner lacks, when its
 * second charged move is unlocked (triageQueue already leaves those out), or when the winner's moves are not on file. Same rule in dominatedDuplicates (replacedBy is unchanged: its existing QA tests EVOLINE-01 / EVENTMOVE-03 use rosters with no moves on file).
 * USAGE: node scripts/test_dominated_moves.js     SCOUT_SRC=<path> runs it on another copy of the source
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
const mk = roster => { const c = { effectiveRosterForMatch() { return roster; }, ivsOf(p) { return p.ivs; }, keepContext() { return {}; }, keepReasons() { return []; },
  needsAppraisal() { return false; }, isShadow() { return false; }, isPurified() { return false; } };
  ['dominatedDuplicates', 'moveCoverOk'].forEach(n => { const f = method(n); if (f) c[n] = f.bind(c); }); return c; };
const base = { dex: 302, name: 'Sableye', form: '', lvlMin: 20 };
const loser = (o) => ({ ...base, idx: 1, cp: 818, ivs: [14, 11, 12], ivAvg: 82, ...o });
const winner = (o) => ({ ...base, idx: 2, cp: 829, ivs: [14, 12, 12], ivAvg: 84, lvlMin: 20, ...o });
const dom = (a, b) => mk([a, b]).dominatedDuplicates([a, b]).map(x => x.loser.idx);
t.eq('D1 control: same moves on both, strictly better IVs: dominated', dom(loser({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play' }), winner({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play' })), [1]);
t.eq('D2 winner has no moves on file, loser has some: not dominated', dom(loser({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play' }), winner({})), []);
t.eq('D3 loser knows a move the winner lacks: not dominated', dom(loser({ quickMove: 'Shadow Claw', chargeMove: 'Return' }), winner({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play' })), []);
t.eq('D4 loser has its second charged move unlocked: not dominated', dom(loser({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play', chargeMove2: 'Power Gem' }), winner({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play', chargeMove2: 'Power Gem' })), []);
t.eq('D5 the winner may know more than the loser: dominated', dom(loser({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play' }), winner({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play', chargeMove2: 'Power Gem' })), [1]);
t.eq('D6 move names compare without case', dom(loser({ quickMove: 'shadow claw', chargeMove: 'foul play' }), winner({ quickMove: 'Shadow Claw', chargeMove: 'Foul Play' })), [1]);
t.eq('D7 neither has moves on file: still dominated (nothing known is lost)', dom(loser({}), winner({})), [1]);
t.exit();
