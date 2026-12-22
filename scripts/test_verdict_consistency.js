#!/usr/bin/env node
/**
 * test_verdict_consistency.js - every screen gives the Sort queue's verdict, and the queue says why.
 *   V1 the detail sheet (verdict word and recommendation) agrees with the Box word and the Transfer queue for every copy
 *   V2 Keeper review does not count a copy the queue lets go as kept
 *   V3 a lucky trade is advised only for a raid or Master League species, never for a high league spread, biggest gain first
 *   V4 storage and strings copy: the number that can be transferred, no FULL on an assumed bag size, the real count while gated
 *   V5 each queue row names its league rank, place among your copies and the copy that stays
 * Needs playwright (PW_CHROMIUM to point at a browser). Run: node scripts/test_verdict_consistency.js [index.html]
 */
const path = require('path');
const { session, close } = require('./qa/qa_lib');
const { checker } = require('./lib/testkit');

const REPO = path.resolve(__dirname, '..');
const t = checker();
const mk = (idx, name, dex, iv, cp, extra) => ({ idx, name, dex, cp, hp: 60, atkIV: iv[0], defIV: iv[1], staIV: iv[2], ivAvg: (iv[0] + iv[1] + iv[2]) / 45 * 100,
  lvlMin: 20, lvlMax: 20, ivMeasured: true, great: { rankPct: 0 }, ultra: { rankPct: 0 }, little: { rankPct: 0 }, scanDate: new Date().toISOString().slice(0, 10), ...extra });

(async () => {
  const s = await session({ url: 'file://' + path.join(REPO, process.argv[2] || 'index.html'), pinTiers: false, feed: false, width: 390, height: 844 });
  const logic = (fn, a) => s.page.evaluate(([f, a]) => (new Function('l', 'a', 'return (' + f + ')(l, a)'))(window.__qaFindLogic(), a), [String(fn), a]);

  await s.load(path.join(REPO, 'scripts', 'fixtures', 'smoke.csv'));
  const today = new Date().toISOString().slice(0, 10);
  const roster = [
    // Twelve Diglett: the spares go, although their Little Cup rank is high.
    ...[...Array(12)].map((_, i) => mk('d' + i, 'Diglett', 50, [i % 4, 15, 15 - (i % 3)], 100 + i, { little: { rankPct: 99 - i / 4 } })),
    // Lucky-trade candidates: Fearow (no raid or Master use), Metagross spares (Master League), a high-spread Metagross.
    mk('f1', 'Fearow', 22, [1, 2, 1], 900, { great: { rankPct: 80 } }), mk('f2', 'Fearow', 22, [1, 2, 2], 901),
    ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => mk('m' + i, 'Metagross', 376, [i < 3 ? 1 : 10, 10 + (i % 3), 10], 2000 + i, { great: { rankPct: 0 } })),
    mk('mh', 'Metagross', 376, [0, 15, 15], 1400, { great: { rankPct: 99 } })];
  await s.set({ roster: [], addedPokemon: roster, cutTarget: 4, bagCapacity: null, transferFreshAck: today });
  await s.recalc();

  const v = await logic(l => {
    const ros = l.effectiveRosterForMatch(), ctx = l.keepContext(ros), q = new Set(l.transferCandidates().map(c => String(c.p.idx)));
    return ros.map(p => ({ idx: p.idx, box: l.boxVerdict(p, ctx), sheet: l.verdictFor(p).verdict, rec: l.computeRecommendation(p), queued: q.has(String(p.idx)) }));
  });
  t.ok('V1 fixture: the queue lets some Diglett go', v.filter(x => x.queued && /^d/.test(x.idx)).length >= 3, v);
  const bad = v.filter(x => x.queued ? !(x.sheet === x.box.toUpperCase() && /Transfer|Trade/.test(x.box) && /^(Transfer|Trade) it\./.test(x.rec)) : /TRANSFER|TRADE/.test(x.sheet) || /^(Transfer|Trade) it|safe to transfer/.test(x.rec));
  t.eq('V1 detail sheet and Box give the Sort queue\'s verdict for every copy', bad, []);
  const dusted = await logic(l => { const plan = l.buildOptimizePlan(l.effectiveRosterForMatch()), q = new Set(l.transferCandidates().map(c => String(c.p.idx))); return [...plan.powerUp, ...plan.needsSecondMove].map(x => (x.p || x).idx).filter(i => q.has(String(i))); });
  t.eq('V1 no power-up or second move is advised for a queued copy', dusted, []);
  const gone = v.find(x => x.queued).idx;
  await logic((l, id) => l.holdTransfer(l.effectiveRosterForMatch().find(p => p.idx === id)), gone);
  await s.page.waitForTimeout(300);
  t.eq('V1 "Keep for now" reads Keep on the Box and the sheet', await logic((l, id) => { const ros = l.effectiveRosterForMatch(), p = ros.find(p => p.idx === id); return [l.boxVerdict(p, l.keepContext(ros)), /TRANSFER|TRADE/.test(l.verdictFor(p).verdict)]; }, gone), ['Keep', false]);
  await logic(l => l.releaseHolds()); await s.page.waitForTimeout(300);

  await s.set({ cutTarget: 8 });
  const kr = await logic(l => {
    const q = new Set(l.transferCandidates().map(c => String(c.p.idx))), r = l.keeperReviewVals();
    return { groups: r.krGroups.map(g => ({ sub: g.sub, kept: g.copies.filter(c => !q.has(c.key)).length, total: g.copies.length, wrong: g.copies.filter(c => q.has(c.key) && c.why !== 'Over your target: will be transferred').map(c => c.why) })) };
  });
  t.ok('V2 fixture: a review group holds queued copies', kr.groups.some(g => g.total > g.kept), kr);
  t.eq('V2 queued copies are labelled, not shown as kept', kr.groups.flatMap(g => g.wrong), []);
  t.ok('V2 the headline counts kept copies and counts the others apart', kr.groups.every(g => g.sub === g.kept + ' copies kept or chosen' + (g.total > g.kept ? ' \u00b7 ' + (g.total - g.kept) + ' over your target' : '')), kr);
  await s.set({ cutTarget: 4 });

  const lucky = await logic(l => l.tradeAdvice().lucky.map(r => ({ idx: r.p.idx, name: r.p.name, gain: r.gain })));
  t.ok('V3 a raid / Master species is still advised', lucky.some(r => r.name === 'Metagross'), lucky);
  t.ok('V3 no Fearow, no Diglett, no high league spread', lucky.every(r => r.name === 'Metagross' && r.idx !== 'mh'), lucky);
  t.eq('V3 biggest expected gain first', lucky.map(r => r.gain), lucky.map(r => r.gain).slice().sort((a, b) => b - a));

  const rows = await logic(l => { const q = l.transferCandidates().map(c => String(c.p.idx)); return l.sqRows('recommend', {}).filter(r => q.includes(r.key)).map(r => r.reason); });
  t.ok('V5 every queue row gives a place among your copies and what stays', rows.length > 3 && rows.every(r => /#\d+ of \d+|your only one/.test(r) && /keeping your .+ CP|no copy stays|your only one|Replaced by|Beaten on/.test(r)), rows);
  t.ok('V5 a ranked copy names the league and rank', rows.some(r => /best rank Little \d+%/.test(r)), rows);

  const st = await logic(l => ({ unknown: l.storageWarning() }));
  t.ok('V4 a small roster is not warned about', st.unknown.level === 'ok', st);
  await s.set({ bagCapacity: 10 });
  const full = await logic(l => l.storageWarning());
  t.ok('V4 full: says how many can be transferred and how far over', full.level === 'full' && !/pass the keep check/.test(full.text) && /can be transferred safely/.test(full.text), full);
  await s.set({ bagCapacity: null });
  const big = await logic(l => { const ros = l.effectiveRosterForMatch(); l.storageCap = () => 1075; l.effectiveRosterForMatch = () => ({ length: 1495 }); l.transferCandidates = () => []; try { return l.storageWarning(); } finally { delete l.storageCap; delete l.effectiveRosterForMatch; delete l.transferCandidates; } });
  t.ok('V4 past the assumed 1,075 with no bag size: asks for it, never says FULL', !/FULL/.test(big.text) && /Enter your bag size/.test(big.text), big);
  await s.set({ transferFreshAck: null, roster: [], addedPokemon: roster.map(p => ({ ...p, scanDate: '2020-01-01' })) });
  await s.recalc();
  const gated = await logic(l => { const b = l.bulkStringVals(null); return [b.bulkGate, b.bulkTotal, l.transferCandidates().filter(c => !c.tradeFirst).length]; });
  t.ok('V4 while the freshness gate is up the count is the real one', gated[0] === true && gated[1] === gated[2] && gated[1] > 0, gated);

  await close();
  t.exit();
})().catch(e => { console.error(e); process.exit(1); });
