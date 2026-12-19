#!/usr/bin/env node
/**
 * test_search_substring_isolation.js - the game matches a name term as a SUBSTRING ("pidgeot" also selects Pidgeotto), so a search string
 * for Pidgeot CP1098 must not be offered when a Pidgeotto CP1098 would be selected too. With the game's NOT operator verified the longer
 * name is cut out with `& !pidgeotto`; otherwise the Pokemon goes to the by-hand list. Covers gridStrings, the transfer / keeper / tag
 * string builders, the roster search and the builder's prefix note.
 * USAGE: node scripts/test_search_substring_isolation.js     SCOUT_SRC=<path> runs it on another copy of the source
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
// strSets/strMatched are one-line methods
function oneLine(name) { const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{ (.*) \\}\\n').exec(SRC); return m ? new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), m[2]) : null; }
function mk(state, roster) {
  const ctx = { state, effectiveRosterForMatch() { return roster; }, starsOf(p) { return p.stars == null ? null : p.stars; } };
  ['gridStrings', 'strExcl', 'isolationStrings', 'buildKeeperBatches', 'searchPrefixNote'].forEach(n => { const f = method(n); if (f) ctx[n] = f.bind(ctx); });
  ['strSets', 'strMatched'].forEach(n => { const f = oneLine(n); if (f) ctx[n] = f.bind(ctx); });
  return ctx;
}
const game = [{ name: 'Pidgeot', cp: 1098 }, { name: 'Pidgeotto', cp: 1098 }, { name: 'Mew', cp: 500 }, { name: 'Mewtwo', cp: 500 }];
const covers = (text, name, cp) => { const [ns, cs, ...rest] = text.split(' & '); return ns.split(',').some(n => name.includes(n)) && cs.split(',').includes('cp' + cp) && !rest.some(r => /^!/.test(r) && name.includes(r.slice(1))); };
const selectsPidgeotto = b => b.batches.some(x => covers(x.text, 'pidgeotto', 1098));

// gridStrings: substring-aware isolation
{ const c = mk({}, []);
  const r = c.gridStrings([{ name: 'Pidgeot', cp: 1098 }], game);
  t.ok('G1 without the NOT operator, Pidgeot CP1098 is not offered as a string that also selects Pidgeotto', !selectsPidgeotto(r), r);
  t.eq('G1 it goes to the by-hand list', r.manual.map(x => x.name.toLowerCase()), ['pidgeot']);
  const r2 = c.gridStrings([{ name: 'Pidgeotto', cp: 1098 }], game);
  t.eq('G2 the longer name is isolated (Pidgeot is not a substring of the term)', r2.batches.map(b => b.text), ['pidgeotto & cp1098']);
  const r3 = c.gridStrings([{ name: 'Pidgeot', cp: 1098 }, { name: 'Pidgeotto', cp: 1098 }], game);
  t.eq('G3 both wanted: one string covers both', r3.batches.map(b => b.text.split(' & ')[0].split(',').sort().join(',') + ' & ' + b.text.split(' & ')[1]), ['pidgeot,pidgeotto & cp1098']);
  const r4 = c.gridStrings([{ name: 'Mew', cp: 500 }], game);
  t.eq('G4 Mew CP500 with Mewtwo CP500 in the game is by hand too', r4.manual.map(x => x.name.toLowerCase()), ['mew']);
  const r5 = c.gridStrings([{ name: 'Mew', cp: 500 }], [{ name: 'Mew', cp: 500 }, { name: 'Mewtwo', cp: 900 }]);
  t.eq('G5 a longer name at another CP is no collision', r5.batches.map(b => b.text), ['mew & cp500']);
}
{ const c = mk({ negationOk: true }, []);
  const r = c.gridStrings([{ name: 'Pidgeot', cp: 1098 }], game);
  t.eq('G6 NOT operator verified: the longer name is cut out', r.batches.map(b => b.text), ['pidgeot & cp1098 & !pidgeotto']);
  t.ok('G6 and the string no longer selects Pidgeotto', !selectsPidgeotto(r));
  const r3 = c.gridStrings([{ name: 'Pidgeot', cp: 1098 }, { name: 'Pidgeotto', cp: 1098 }], game);
  t.eq('G7 a wanted longer name is never excluded', r3.batches.map(b => b.text.split(' & ')[0].split(',').sort().join(',') + ' & ' + b.text.split(' & ').slice(1).join(' & ')), ['pidgeot,pidgeotto & cp1098']);
}

// Keeper strings
{ const roster = [{ idx: 1, name: 'Pidgeot', cp: 1098, stars: 3 }, { idx: 2, name: 'Pidgeotto', cp: 1098, stars: 3 }];
  const mkK = (state, keepIdx) => { const c = mk(state, roster); c.keeperCandidates = () => roster.filter(p => keepIdx.includes(p.idx)); return c; };
  let r = mkK({}, [1]).buildKeeperBatches();
  t.ok('K1 a keeper string for Pidgeot does not select the Pidgeotto that is not a keeper', !r.batches.some(b => /pidgeot\b/.test(b.text.split(' & ')[0]) && !/!pidgeotto/.test(b.text)), r.batches.map(b => b.text));
  t.eq('K1 Pidgeot goes to the by-hand list', r.manual.map(m => m.p.name), ['Pidgeot']);
  r = mkK({ negationOk: true }, [1]).buildKeeperBatches();
  t.eq('K2 NOT operator verified: Pidgeotto is cut out', r.batches.map(b => b.text.includes('!pidgeotto')), [true]);
  r = mkK({}, [1, 2]).buildKeeperBatches();
  t.eq('K3 both keepers: one string, nothing to cut', r.batches.map(b => b.text), ['pidgeot,pidgeotto & cp1098 & 3*']);
}
// Tag strings
{ const roster = [{ idx: 1, name: 'Pidgeot', cp: 1098, stars: 3 }, { idx: 2, name: 'Pidgeotto', cp: 1098, stars: 3 }];
  const r = mk({}, roster).isolationStrings([roster[0]], new Set(['1']));
  t.ok('I1 a tag string for Pidgeot does not select Pidgeotto', !r.batches.length && r.manual.length === 1, r);
}
// Builder note and roster search
{ const roster = [{ name: 'Pidgeot' }, { name: 'Pidgeotto' }, { name: 'Mew' }];
  const c = mk({ srchName: 'pidgeot' }, roster);
  t.ok('N1 the builder warns that pidgeot also selects pidgeotto', typeof c.searchPrefixNote === 'function' && /pidgeot also selects pidgeotto/.test(c.searchPrefixNote()), typeof c.searchPrefixNote === 'function' ? c.searchPrefixNote() : 'missing');
  t.eq('N2 no note for a name nothing else contains', mk({ srchName: 'mew' }, roster).searchPrefixNote && mk({ srchName: 'mew' }, roster).searchPrefixNote(), '');
}
t.ok('R1 the roster search prefers a whole species name', /sExact = !!sWord && roster\.some\(q => String\(q\.name \|\| ''\)\.toLowerCase\(\) === sWord\)/.test(SRC));
t.exit();
