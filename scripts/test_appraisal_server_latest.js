#!/usr/bin/env node
/**
 * test_appraisal_server_latest.js - "Import IV from server" reads data/appraisal_import_latest.json first and falls back to data/appraisal_import.json.
 *   L1 latest present: it is used and the old file is not fetched
 *   L2 latest 404 / network error: the old file is used
 *   L3 latest not JSON / not an array / empty: the old file is used
 *   L4 both missing: a meaningful error is shown
 * USAGE: node scripts/test_appraisal_server_latest.js   (SCOUT_SRC: another copy of the source, to prove it fails on the old one)
 */
const fs = require('fs');
const path = require('path');
const { checker } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function body(sig) {
  const i = SRC.indexOf(sig);
  if (i < 0) throw new Error('Could not find "' + sig + '"');
  const open = SRC.indexOf('{', i);
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return SRC.slice(open + 1, j);
}
const fn = new Function('fetch', 'Date', body('importIvFromServer() {'));
async function run(routes) {
  const asked = [];
  const fetchStub = (url) => {
    const f = url.split('/data/')[1].split('?')[0];
    asked.push(f);
    const r = routes[f];
    if (r === 'throw') return Promise.reject(new Error('network'));
    if (!r) return Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(new Error('x')) });
    return Promise.resolve({ ok: true, status: 200, json: () => (r === 'bad' ? Promise.reject(new SyntaxError('bad json')) : Promise.resolve(r.v)) });
  };
  const ctx = { state: {}, seen: null,
    setState(u, cb) { Object.assign(this.state, u); },
    normalizeAppraisalItems(items) { ctx.seen = items; return items; },
    mergeAppraisalImport() { throw new Error('STOP'); } };   // stop after the fetch step; the rest is unchanged behaviour
  fn.call(ctx, fetchStub, Date);
  await new Promise(r => setTimeout(r, 20));
  return { asked, seen: ctx.seen, err: ctx.state.ivServerError };
}
(async () => {
  const L = [{ name: 'L' }], O = [{ name: 'O' }];
  let r = await run({ 'appraisal_import_latest.json': { v: L }, 'appraisal_import.json': { v: O } });
  t.eq('L1 latest preferred, old not fetched', [r.seen, r.asked], [L, ['appraisal_import_latest.json']]);
  r = await run({ 'appraisal_import.json': { v: O } });
  t.eq('L2 latest 404 falls back', [r.seen, r.asked], [O, ['appraisal_import_latest.json', 'appraisal_import.json']]);
  r = await run({ 'appraisal_import_latest.json': 'throw', 'appraisal_import.json': { v: O } });
  t.eq('L2 latest network error falls back', r.seen, O);
  r = await run({ 'appraisal_import_latest.json': 'bad', 'appraisal_import.json': { v: O } });
  t.eq('L3 invalid JSON falls back', r.seen, O);
  r = await run({ 'appraisal_import_latest.json': { v: { not: 'array' } }, 'appraisal_import.json': { v: O } });
  t.eq('L3 non-array falls back', r.seen, O);
  r = await run({ 'appraisal_import_latest.json': { v: [] }, 'appraisal_import.json': { v: O } });
  t.eq('L3 empty array falls back', r.seen, O);
  r = await run({});
  t.ok('L4 both missing: meaningful error', /No appraisal file yet \(HTTP 404\)/.test(r.err || ''), r.err);
  t.exit();
})();
