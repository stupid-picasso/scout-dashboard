#!/usr/bin/env node
// Builds the deployed index.html from the generated bundle `Scout Dashboard.html`.
//
// index.html is derived from it here: the app's class script (~650 KB with comments) is minified, which cuts ~80 KB of gzip
// transfer and a good share of parse time. Nothing else changes.
//
//   node scripts/build_index.js          write index.html
//   node scripts/build_index.js --check  exit 1 if index.html is not what this would write
const fs = require('fs'), path = require('path');
const { minify } = require('terser');
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'Scout Dashboard.html'), OUT = path.join(ROOT, 'index.html');

// Content-Security-Policy for the deployed page, injected here (never hand-edited into index.html). GitHub Pages sends no
// headers, so it is a <meta> tag. 'unsafe-inline' and 'unsafe-eval' are required by the runtime (see SECURITY.md): this policy
// limits where code may load from and where data may be sent, it does not stop injected inline script.
// The push Worker's origin (PUSH_CONFIG in the source, empty by default) is the only thing added to connect-src for it: no wildcard, no path.
const pushCfg = require('./push_config');
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://unpkg.com https://www.gstatic.com https://apis.google.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://raw.githubusercontent.com https://*.githubusercontent.com",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  pushCfg.connectSrc((pushCfg.configured() || {}).workerUrl || ''),
  "frame-src https://pokemon-professor.firebaseapp.com https://accounts.google.com https://apis.google.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');
const CSP_META = '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">';

// The policy goes into every HTML page the site serves, not only the entry point: they share one origin (and its localStorage).
// Idempotent: an existing policy tag is replaced, so a changed CSP reaches every page.
const CSP_TAG = /\n?[ \t]*<meta http-equiv="Content-Security-Policy"[^>]*>/;
const withCsp = (html) => {
  const h = html.indexOf('<head>'); if (h < 0) throw new Error('no <head> to put the CSP in');
  html = html.replace(CSP_TAG, '');
  const c = html.indexOf('>', html.indexOf('<meta charset', h)) + 1;
  return html.slice(0, c) + '\n  ' + CSP_META + html.slice(c);
};
const OTHER_PAGES = ['Scout Dashboard.html', 'Scout Dashboard Standalone.dc.html', 'Scout Dashboard.dc.html'].map(n => path.join(ROOT, n));

async function build() {
  const src = fs.readFileSync(SRC, 'utf8');
  const st = src.indexOf('<script type="__bundler/template">');
  const a = src.indexOf('>', st) + 1, b = src.indexOf('</script>', a);
  const tpl = JSON.parse(src.slice(a, b));
  const m = tpl.match(/<script type="text\/x-dc"[^>]*>/);
  if (!m) throw new Error('class script not found in the template');
  const s0 = m.index + m[0].length, e0 = tpl.indexOf('</script>', s0);
  const code = tpl.slice(s0, e0);
  const r = await minify(code, {
    compress: { passes: 2 },
    // Method and property names are referenced from the template ({{ name }}) and via this.x,
    // so only local variables are renamed; the class keeps its name for the runtime.
    mangle: { keep_classnames: true, reserved: ['Component', 'DCLogic'] },
    keep_classnames: true,
    format: { comments: false }
  });
  if (!r.code || r.code.length < code.length * 0.2) throw new Error('minifier produced no output');
  // Indentation at the start of a line is one collapsed space in HTML either way: drop it from the markup and the stylesheet (not from the script).
  const flat = t => t.replace(/\n[ \t]+/g, '\n');
  // The template travels as a JSON string, where every double quote of an attribute costs a backslash too: write attribute values that hold no single quote with single quotes
  // (the parsed page is the same). Only inside real tags of the body markup, never in the <helmet> head, <script>, <style> or text.
  const TAG = /<[a-zA-Z][\w-]*(?:\s+[^\s=>\/"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*\s*\/?>/g;
  const head = t => { const h = t.indexOf('</helmet>'); return h < 0 ? t : t.slice(0, h) + requote(t.slice(h)); };   // the <helmet> head (meta, link, title) keeps its quotes: tests and tools read it
  const requote = t => t.split(/(<(script|style)\b[\s\S]*?<\/\2>)/i).filter((x, i) => i % 3 !== 2).map((x, i) => i % 2 ? x
    : x.replace(TAG, tag => tag.replace(/(=\s*)"([^"']*)"/g, "$1'$2'"))).join('');
  // Stylesheet comments are for the source; the shipped page does not need them.
  const bare = t => t.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, x => x.replace(/\/\*[\s\S]*?\*\//g, ''));
  const newTpl = head(bare(flat(tpl.slice(0, m.index)))) + flat(tpl.slice(m.index, s0)) + r.code + requote(flat(tpl.slice(e0)));
  const esc = JSON.stringify(newTpl).replace(/<\/([sS][cC][rR][iI][pP][tT])/g, '<\\u002F$1');
  return withCsp(src.slice(0, a) + '\n' + esc + '\n' + src.slice(b));
}

build().then(out => {
  const pages = OTHER_PAGES.map(f => [f, withCsp(fs.readFileSync(f, 'utf8'))]);
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (cur !== out) { console.error('index.html is out of date: run node scripts/build_index.js'); process.exit(1); }
    const stale = pages.filter(([f, t]) => fs.readFileSync(f, 'utf8') !== t).map(([f]) => path.basename(f));
    if (stale.length) { console.error('no current CSP tag in: ' + stale.join(', ') + ' (run node scripts/build_index.js)'); process.exit(1); }
    console.log('index.html is up to date (' + out.length + ' bytes); the CSP tag is current in ' + pages.length + ' other pages');
    return;
  }
  fs.writeFileSync(OUT, out);
  pages.forEach(([f, t]) => { if (fs.readFileSync(f, 'utf8') !== t) fs.writeFileSync(f, t); });
  console.log('index.html written: ' + out.length + ' bytes (from ' + fs.statSync(SRC).size + '); CSP tag set in ' + pages.length + ' other pages');
}).catch(e => { console.error(e); process.exit(1); });
