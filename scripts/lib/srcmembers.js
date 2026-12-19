// Pulls single members (methods and getters) out of the app source and binds them to a small stand-in class, so a test runs the REAL code
// without a browser. Used by the tests that check one method or a few: member(SRC, 'name') -> its source text or null.
const fs = require('fs');
const path = require('path');
const SRC_PATH = process.env.SCOUT_SRC || path.join(__dirname, '..', '..', 'Scout Dashboard.dc.html');
const readSrc = () => fs.readFileSync(SRC_PATH, 'utf8');

function member(SRC, name) {
  const m = new RegExp('\\n  ((?:async )?(?:get )?' + name + '\\(([^)]*)\\) \\{)').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open, q = null;
  for (; j < SRC.length; j++) {
    const c = SRC[j], d = SRC[j + 1];
    if (q) { if (c === '\\') j++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '/' && d === '/') { while (j < SRC.length && SRC[j] !== '\n') j++; continue; }
    if (c === '/' && d === '*') { j = SRC.indexOf('*/', j + 2) + 1; continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) break;
  }
  return SRC.slice(m.index + 1, j + 1);
}

// A class holding the named members; extra (globals the code reads) are passed by name. Members missing from the source are skipped.
function makeClass(SRC, names, globals) {
  const body = names.map(n => member(SRC, n)).filter(Boolean).join('\n');
  const keys = Object.keys(globals || {});
  return new Function(...keys, `return class Sim {\n${body}\n}`)(...keys.map(k => globals[k]));
}

module.exports = { readSrc, member, makeClass, SRC_PATH };
