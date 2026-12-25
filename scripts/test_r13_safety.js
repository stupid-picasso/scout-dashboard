#!/usr/bin/env node
/* Audit r13 "keep": lucky-trade picks are marked on the cut list, a forme with its own
 * height is not "impossible", and a copy whose size label the stats contradict is never queued. */
const path = require('path');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), width: 390, height: 844, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();
  await s.page.waitForFunction(() => window.PokemonLazy);

  const r = await s.logic(l => {
    const fresh = () => { l._memoStore = {}; l._cutSum = null; l._sqc = null; };
    // Two copies the cut list releases (the keep check is stubbed: the fixture roster releases nothing by itself).
    const roster = l.effectiveRosterForMatch(), [a, b] = roster.slice(0, 2).map(p => String(p.idx)), by = i => roster.find(p => String(p.idx) === i);
    const keep = l.keepReasons, sum = l.cutSafeSummary, held = l.keepBattleCopy;
    l.keepReasons = p => ([a, b].includes(String(p.idx)) ? [] : ['stays']);
    l.cutSafeSummary = () => ({ show: [a, b].map(i => ({ p: by(i), reason: 'Bottom' })), safe: [], protectedCount: 0 });
    l.keepBattleCopy = (r, list) => list;
    l.state.cutTarget = 1; l.state.cutListRevealed = true;
    const real = l.tradeAdvice;
    l.tradeAdvice = () => ({ lucky: [{ p: by(a), floor: 1, rank: 90, gain: 9 }], dupes: [{ loser: by(b), winner: by(a), loserRank: 1, winnerRank: 2 }] }); fresh();
    const cards = l.renderVals().cutList, reason = i => (cards.find(c => String(c.idx) === i) || {}).reason || '';
    const queue = l.transferCandidates(), inStrings = new Set(l.buildTransferBatches().batches.flatMap(x => x.pokemon.map(p => String(p.idx))));
    const out = { a: reason(a), b: reason(b), inStrings: [a, b].filter(i => inStrings.has(i)), rows: queue.filter(x => [a, b].includes(String(x.p.idx))).map(x => [x.tradeFirst, x.why]) };
    Object.assign(l, { tradeAdvice: real, keepReasons: keep, cutSafeSummary: sum, keepBattleCopy: held });
    // Pumpkaboo labelled large whose CP and HP fit only super.
    const M = window.PokemonMechanics, base = M.BASE_STATS_BY_FORM['710_super'], ivs = [1, 2, 3];
    const p = { idx: 'pk', name: 'Pumpkaboo', dex: 710, form: 'large', cp: M.cpFor(base, ivs, 10), hp: M.hpFor(base, ivs[2], 10), atkIV: 1, defIV: 2, staIV: 3, ivAvg: 6 / 45 * 100, ivMeasured: true, lvlMin: 10, lvlMax: 10 };
    out.flagged = !!l.formLabelOf(p);
    out.pk = l.keepFull(p, l.keepContext(l.effectiveRosterForMatch().concat(p))).hard.filter(x => /Data inconsistent: the form/.test(x));
    const size = (d, f, h) => { const i = M.sizeInfoFor(d, f, h); return i ? i.valid : null; };
    out.formes = [size(492, 'sky', 0.49), size(720, 'unbound', 6.5), size(718, '10%', 1.2), size(800, 'Dusk Mane', 3.8), size(800, 'ultra', 7.5), size(487, 'origin', 6.9)];
    out.plain = [size(492, '', 0.49), size(492, 'land', 0.2), size(487, 'altered', 4.5)];
    return out;
  });
  t.ok('the lucky pick is marked on the cut list', /^Lucky trade pick · /.test(r.a), r);
  t.ok('the trade-instead pick is marked on the cut list', /^Trade instead of transferring · /.test(r.b), r);
  t.eq('neither is in a transfer string', r.inStrings, []);
  t.ok('both queue rows say trade first', r.rows.length === 2 && r.rows.every(x => x[0] && /^(Lucky trade pick|Trade instead)/.test(x[1])), r);
  t.ok('the wrong size label is detected', r.flagged, r);
  t.ok('and that copy is hard-locked', r.pk.length === 1, r.pk);
  t.eq('a forme with its own height has no size verdict', r.formes, [null, null, null, null, null, null]);
  t.eq('the base formes are still checked', r.plain, [false, true, true]);
  t.ok('no page errors', s.errors.length === 0, s.errors.slice(0, 3));
  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
