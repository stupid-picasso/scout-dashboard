#!/usr/bin/env node
/**
 * test_meta_list_view.js - the weekly meta list in the PvP -> Meta view: the pure helpers in pokemon-mechanics.js (hint text, the
 * disagreement rule, the stale warning), the page's Meta methods run on synthetic rows (no sim numbers, "PvPoke moved" only where
 * the list has it, today's view when the list is missing), then a Chromium smoke: PvP -> Meta with data/meta_signals.json present and
 * absent; no setState while rendering, the render count settles.
 *   node scripts/test_meta_list_view.js
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');

const ROOT = path.dirname(__dirname);
const SRC = fs.readFileSync(path.join(ROOT, 'Scout Dashboard.dc.html'), 'utf8');
const m = loadMechanics();
const t = checker();
const DATA = path.join(ROOT, 'data', 'meta_signals.json');
const REAL = JSON.parse(fs.readFileSync(DATA, 'utf8'));

function body(name) {
  const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(SRC);
  if (!mt) return null;
  let depth = 0, j = SRC.indexOf('{', mt.index + mt[0].length - 1);
  const start = j;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return { args: mt[1].split(',').map(s => s.trim()).filter(Boolean), text: SRC.slice(start + 1, j) };
}
const method = name => { const b = body(name); return b ? new Function(...b.args, b.text) : null; };

// ---- pure helpers ----
const sg = (o) => Object.assign({ s: 'x', pv: 90, t: 'A', sim: 5, ss: 80, d: 0, tr: 0, f: '' }, o);
{
  const I = m.metaSignalInfo;
  t.ok('hint: no sim number and no disagreement is shown', !/sim/i.test(JSON.stringify([I(sg({ sim: 12, d: 40, tr: 3, f: 'sim-low' }))])));
  t.eq('hint: a row with no PvPoke move has no text', I(sg({ sim: 12, d: 40, f: 'sim-low' })).text, '');
  t.eq('hint: PvPoke moved up / down from the score change, labelled as PvPoke', [I(sg({ tr: 3.2 })).moveText, I(sg({ tr: -2.5 })).moveText], ['PvPoke moved up +3.2', 'PvPoke moved down -2.5']);
  t.eq('hint: a flag without a score change still says PvPoke moved', [I(sg({ f: 'up' })).moveText, I(sg({ f: 'down' })).move], ['PvPoke moved up', 'down']);
  t.eq('hint: a score change under 2 points is not a move', I(sg({ tr: 1.9 })).move, '');
  t.ok('hint: never talks about player usage', !/usage|used by|popular/i.test(JSON.stringify([I(sg({ tr: 5, d: 30 }))])));
  t.eq('hint: junk rows give nothing', [I(null), I({}), I(sg({ sim: 'a' }))], [null, null, null]);
  t.eq('valid: needs a date and a leagues object', [m.metaSignalsValid(REAL), m.metaSignalsValid({}), m.metaSignalsValid(null), m.metaSignalsValid({ asof: '2026-12-16', leagues: 5 })], [true, false, false, false]);
  const rows = [{ id: 'lopunny' }, { id: 'zzz' }], ap = m.metaSignalsApply(rows, { asof: '2026-12-16', leagues: { great: { rows: [sg({ s: 'lopunny', tr: 3 })] } } }, 'great');
  t.ok('apply: a row with a signal gets .sig, one without is untouched, the input is not changed', ap[0].sig && ap[0].sig.moveText === 'PvPoke moved up +3' && ap[1] === rows[1] && !rows[0].sig);
  t.eq('apply: no list for the key returns the rows as they are', m.metaSignalsApply(rows, REAL, 'cup:nothing@1'), rows);
  const F = (asof, today) => m.metaSignalsFreshness({ asof, pvpokeAsOf: '2026-12-13', leagues: {} }, today);
  t.eq('fresh: the line names both dates', F('2026-12-16', '2026-12-16').line, 'Meta list built 2026-12-16 from PvPoke 2026-12-13');
  t.eq('fresh: 10 days old is fine, 11 is stale with a warning', [F('2026-12-06', '2026-12-16').stale, F('2026-12-05', '2026-12-16').stale, F('2026-12-05', '2026-12-16').staleLine], [false, true, 'The sim and trend hints are over 10 days old.']);
  t.eq('fresh: no list, no line', m.metaSignalsFreshness(null), null);
}

// ---- the page's methods on synthetic rows ----
const mkRows = ids => ids.map((id, i) => ({ id, name: id, tier: 'A', score: 90 - i, dex: null, p: null, rank: null, cp: null, iv: '', state: 'none', tm: false, label: 'Not owned', color: '', trend: null }));
const ROWS = mkRows(['lopunny', 'pyroar', 'mimikyu', 'snorlax']);
const LIST = { asof: new Date().toISOString().slice(0, 10), pvpokeAsOf: '2026-12-13', caveat: 'CAVEAT TEXT', leagues: { 'cup:holiday@1500': { rows: [
  sg({ s: 'lopunny', sim: 40, d: 38, f: 'sim-low' }), sg({ s: 'pyroar', sim: 2, d: 0, tr: 3, f: 'up' }), sg({ s: 'mimikyu', sim: 1, d: -30, f: 'form' })] } } };
function makeCtx(state) {
  const ctx = { mechanics: m, state: Object.assign({ metaFilter: 'all', metaShow: 20, metaPaste: '', metaSignals: null }, state || {}), setStateCalls: [] };
  ['metaPick', 'metaMissing', 'pvpMetaVals'].forEach(n => { ctx[n] = method(n).bind(ctx); });
  Object.assign(ctx, { setState: o => ctx.setStateCalls.push(o), pvpMetaRows: () => ROWS, pvpIdealSquad: () => null, tierColor: () => 'x', makeSpriteRefByDex: () => null });
  return ctx;
}
const D = (o) => Object.assign({ leagueKey: 'great', cupRule: null, tableKey: 'cup:holiday@1500', cp: 1500, megaMode: false, teamRaw: null, eligibleFn: null, cupName: '' }, o || {});
{
  const cOn = makeCtx({ metaSignals: LIST }), v = cOn.pvpMetaVals(D());
  const by = n => v.pvpMetaRows.find(r => r.name === n);
  t.ok('view: only a row PvPoke moved carries a hint', by('pyroar').hasSig && !by('lopunny').hasSig && !by('mimikyu').hasSig && !by('snorlax').hasSig, v.pvpMetaRows.map(r => r.hasSig));
  t.ok('view: no sim number or disagreement anywhere', !/Sim #|Sim ranks|Disagreements/.test(JSON.stringify(v)));
  t.ok('view: PvPoke moved is labelled as PvPoke', /^PvPoke moved up/.test(by('pyroar').moveText) && by('pyroar').moveColor === 'var(--grass-700)');
  t.ok('view: the hint\'s tooltip says it is PvPoke\'s score, not usage', /not player usage/.test(by('pyroar').sigAria));
  t.ok('view: one date line only', /PvPoke data/.test(v.pvpMetaFreshLine) && v.pvpMetaSigLine === undefined && v.pvpMetaLegend === undefined, v.pvpMetaFreshLine);
  t.eq('view: three filters', v.pvpMetaFilters.length, 3);
  const old = makeCtx({ metaSignals: LIST, metaFilter: 'disagree' }), dis = old.pvpMetaVals(D());
  t.ok('filter: a remembered Disagreements filter falls back to All', dis.pvpMetaRows.length === 4 && dis.pvpMetaFilters.find(c => c.label === 'All').pressed);
  const none = makeCtx({ metaSignals: LIST }).pvpMetaVals(D({ tableKey: null, leagueKey: 'great' }));
  t.ok('missing: a league with no list in the file shows no hint', none.pvpMetaRows.every(r => !r.hasSig) && none.pvpMetaRows.length === 4);
  const off = makeCtx({ metaSignals: null }).pvpMetaVals(D());
  t.ok('missing: no list at all is today\'s view', off.pvpMetaRows.length === 4 && off.pvpMetaRows.every(r => !r.hasSig && r.moveText === ''));
  const stale = makeCtx({ metaSignals: Object.assign({}, LIST, { asof: '2020-01-01' }) }).pvpMetaVals(D());
  t.ok('stale: an old list adds no hint', stale.pvpMetaRows.every(r => !r.hasSig));
  t.eq('render safety: building the values never calls setState', [cOn.setStateCalls.length, old.setStateCalls.length], [0, 0]);
  const mega = makeCtx({ metaSignals: LIST }).pvpMetaVals(D({ megaMode: true }));
  t.ok('mega editions: no hints (their list is empty here)', mega.pvpMetaRows.length === 0);
  const ctx2 = makeCtx({ metaSignals: LIST }); const a = ctx2.pvpMetaVals(D()), b = ctx2.pvpMetaVals(D());
  t.ok('memo: the annotated rows are reused while rows and list are the same objects', ctx2._metaSigCache && ctx2._metaSigCache.rows === ROWS && a.pvpMetaRows.length === b.pvpMetaRows.length);
}

// ---- source guards ----
{
  const ld = body('metaSignalsLoad');
  t.ok('load: fetches data/meta_signals.json, validates it, no setState outside the fetch callback', !!ld && /data\/meta_signals\.json/.test(ld.text) && /metaSignalsValid/.test(ld.text) && (ld.text.match(/setState\(/g) || []).length === 1);
  const mv = body('pvpMetaVals');
  t.ok('pvpMetaVals never calls setState outside click handlers and never fetches', !!mv && !/fetch\(/.test(mv.text) && !/metaSignalsLoad/.test(mv.text));
  t.ok('the Meta chip starts the load from its click, behind a typeof guard', /k === 'meta' && typeof this\.metaSignalsLoad === 'function'\) this\.metaSignalsLoad\(\)/.test(SRC));
  const ui = /MEMO_UI_KEYS\(\) \{\s*return new Set\(\[([^\]]*)\]/.exec(SRC);
  t.ok('metaSignals is a UI-only memo key and not a synced field', !!ui && ui[1].includes("'metaSignals'") && !/key: 'metaSignals'/.test(SRC));
}

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const CSV = path.join(__dirname, 'fixtures', 'qa_roster.csv');
  async function run(label, present) {
    const s = await session({ feed: false, width: 390, height: 844 });
    let hits = 0;
    await s.page.route('**/data/meta_signals.json*', r => { hits++; return present ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(REAL) }) : r.fulfill({ status: 404, body: 'no' }); });
    await s.load(CSV); await s.go('PVP');
    await s.logic(() => {
      const l = window.__qaFindLogic(), P = Object.getPrototypeOf(l);
      window.__rn = 0; window.__bad = 0; window.__in = false;
      if (!P.__ml) { P.__ml = 1; const o = P.renderVals, ss = P.setState;
        P.renderVals = function (...a) { window.__rn++; window.__in = true; try { return o.apply(this, a); } finally { window.__in = false; } };
        P.setState = function (...a) { if (window.__in) window.__bad++; return ss.apply(this, a); }; }
    });
    t.eq(label + ': nothing is fetched before the Meta view is opened', hits, 0);
    await s.page.getByRole('button', { name: 'Meta', exact: true }).first().click();
    await s.page.waitForSelector('[data-pvp-meta]');
    await s.page.waitForTimeout(1500);
    const hints = await s.page.locator('[data-meta-hint]').count(), txt = await s.page.locator('[data-pvp-meta]').innerText();
    const rn = await s.page.evaluate(() => window.__rn);
    await s.page.waitForTimeout(1500);
    t.eq(label + ': the render count settles', await s.page.evaluate(() => window.__rn), rn);
    t.eq(label + ': no setState while rendering', await s.page.evaluate(() => window.__bad), 0);
    t.ok(label + ': the list itself and the freshness line draw', (await s.page.locator('[data-pvp-meta] [role=listitem]').count()) > 0 && /PvPoke data refreshed/.test(txt));
    t.ok(label + ': no sim number, legend, built-from line or Disagreements chip', !/Sim #|Sim ranks|Sim = our own|Meta list built/.test(txt) && (await s.page.getByRole('button', { name: 'Disagreements' }).count()) === 0, txt.slice(0, 300));
    if (!present) t.eq(label + ': no hints', hints, 0);
    t.eq(label + ': no setState during render', await s.page.evaluate(() => window.__bad), 0);
    t.eq(label + ': no page errors', s.errors, []);
    await s.close();
  }
  await run('data present', true);
  await run('data absent', false);
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
