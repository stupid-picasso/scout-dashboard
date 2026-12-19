#!/usr/bin/env node
/**
 * test_cut_wipes_species.js - when the Keep-best cut would release EVERY copy of a species you own 2+ of, the cut panel says so
 * (cutPlan.wipeWarning names the species and counts). The headline text is unchanged.
 * USAGE: node scripts/test_cut_wipes_species.js     SCOUT_SRC=<path> runs it on another copy of the source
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
const f = method('cutWipedSpecies');
t.ok('W0 helper exists', !!f);
const P = (idx, name, dex, form) => ({ idx, name, dex, form: form || '' });
const roster = [P(1, 'Aggron', 306), P(2, 'Aggron', 306), P(3, 'Aggron', 306), P(4, 'Pidgey', 16), P(5, 'Pidgey', 16), P(6, 'Mew', 151), P(7, 'Rattata', 19), P(8, 'Rattata', 19, 'Alolan')];
const shown = [1, 2, 3, 4, 6, 7, 8].map(i => ({ p: roster[i - 1] }));
const w = f ? f.call({}, roster, shown) : null;
t.eq('W1 only fully released multi-copy species are listed', w && w.map(x => x.name + ' x' + x.n), ['Aggron x3']);
t.eq('W2 nothing shown, nothing wiped', f ? f.call({}, roster, []) : null, []);
// the cut panel exposes it as a separate field and keeps the headline text
t.ok('W3 cutPlan carries wipeWarning', /return \{ target, overBy, headline, buttonLabel, wipeWarning \}/.test(SRC));
t.ok('W4 warning names the species and counts', /'Warning: this cut releases every copy of '/.test(SRC) && /'all ' \+ w\.n \+ ' of your ' \+ w\.name/.test(SRC));
t.ok('W5 template shows it beside the headline', /\{\{ cutPlan\.wipeWarning \}\}/.test(fs.readFileSync(path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8')));
t.exit();
