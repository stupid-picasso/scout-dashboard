#!/usr/bin/env node
/**
 * test_trade_suggestions.js - tradeSuggestions(roster, opts): the extra copies the Tags screen offers for trade.
 *   S1 3 shiny Pawniard keep the best shiny, suggest 2   S2 shiny and normal groups are independent   S3 favourite / lucky / shadow / purified /
 *   keepReasons-protected copies are never suggested   S4 already-marked copies are not re-suggested   S5 keep 2   S6 Legendary toggle, Mythical never
 *   S7 oldest-first sort, missing dates last   S8 regional form is its own group   S9 deterministic, cached, no setState   S10 wiring (button, Mark, undo)
 * USAGE: node scripts/test_trade_suggestions.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext } = require('./lib/testkit');
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), 'Scout Dashboard.dc.html'), 'utf8');
const t = checker();
function method(name) {
  const m = new RegExp('\\n  ' + name + '\\(([^)]*)\\) \\{').exec(SRC);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) break; }
  return { body: SRC.slice(open + 1, j), fn: new Function(...m[1].split(',').map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j)) };
}
const real = loadMechanicsContext().m;
const sug = method('tradeSuggestions');
t.ok('S0 tradeSuggestions exists', !!sug);
if (!sug) t.exit();
t.ok('S9 the compute never calls setState', !/setState\s*\(/.test(sug.body));
t.ok('S9 the mark action is the only roster writer and goes through patchEach + offerUndo', /patchEach\(ids, \{ forTrade: true \}/.test(method('tradeSugMark').body) && /offerUndo\(/.test(method('tradeSugMark').body));

let seq = 0;
const mon = (o) => ({ idx: 'i' + (++seq), name: 'Pawniard', dex: 624, form: '', cp: 1000, ivAvg: 50, atk: 5, def: 5, sta: 5, ...o });
// protect: idx -> reasons; the stub keep check has no opinion otherwise (shiny always says 'Shiny', as the real one does)
function mk(roster, protect, extra) {
  const calls = { setState: 0, keepCtx: 0 };
  const ctx = { state: {}, mechanics: { speciesClassFor: d => real.speciesClassFor(d) }, protect: protect || {},
    setState() { calls.setState++; throw new Error('setState called'); },
    keepContext(r) { calls.keepCtx++; return { r }; },
    keepKey(p) { return p.dex + '_' + String(p.form || '').toLowerCase(); },
    keepReasons(p) { return (p.shiny ? ['Shiny'] : []).concat(this.protect[p.idx] || []); },
    bestRank(p) { return p.rank || 0; }, ivsOf(p) { return [p.atk, p.def, p.sta]; },
    isShadow(p) { return p.shadowPurified === '1'; }, isPurified(p) { return p.shadowPurified === '2'; },
    memoDeps() { return [1]; }, sameDeps(a, b) { return JSON.stringify(a) === JSON.stringify(b); }, calls, ...(extra || {}) };
  ctx.tradeSuggestions = sug.fn.bind(ctx);
  return ctx;
}
const idxs = r => r.groups.reduce((a, g) => a.concat(g.rows.map(x => x.idx)), []);

{ const a = mon({ shiny: true, ivAvg: 90, cp: 900 }), b = mon({ shiny: true, ivAvg: 60 }), c = mon({ shiny: true, ivAvg: 40 });
  const x = mk([a, b, c]), r = x.tradeSuggestions([a, b, c], {});
  t.eq('S1 keeps the best shiny, suggests the other two', idxs(r).sort(), [b.idx, c.idx].sort());
  t.ok('S1 keeping line names the kept copy', r.groups[0].keepLine.indexOf('Keeping: CP 900') === 0 && /Best shiny copy/.test(r.groups[0].keepLine), r.groups[0].keepLine);
  t.eq('S1 total', r.total, 2); }
{ const fav = mon({ shiny: true, favorite: true, ivAvg: 20, cp: 988 }), hi = mon({ shiny: true, ivAvg: 90 }), x = mk([hi, fav], { [fav.idx]: ['Favourite'] }), r = x.tradeSuggestions([hi, fav], {});
  t.eq('S3 a copy that is kept anyway is the one kept, so the better unprotected one is the extra', idxs(r), [hi.idx]);
  t.ok('S3 keeping line gives its reason', r.groups[0].keepLine === 'Keeping: CP 988 \u00b7 Favourite', r.groups[0].keepLine); }
{ const s1 = mon({ shiny: true, ivAvg: 90 }), s2 = mon({ shiny: true, ivAvg: 10 }), n1 = mon({ ivAvg: 80 }), n2 = mon({ ivAvg: 20 }), solo = mon({ dex: 25, name: 'Pikachu', shiny: true });
  const x = mk([s1, s2, n1, n2, solo]), r = x.tradeSuggestions([s1, s2, n1, n2, solo], {});
  t.eq('S2 one extra per group, a single shiny alone is not touched', idxs(r).sort(), [s2.idx, n2.idx].sort());
  t.eq('S2 two groups', r.groups.length, 2); }
{ const best = mon({ ivAvg: 99 }), fav = mon({ favorite: true }), lucky = mon({ lucky: true }), shadow = mon({ shadowPurified: '1' }), pure = mon({ shadowPurified: '2' }), prot = mon({}), ok = mon({ ivAvg: 1 });
  const all = [best, fav, lucky, shadow, pure, prot, ok];
  const x = mk(all, { [best.idx]: ['IV 99%'], [prot.idx]: ['Best Great League copy'], [fav.idx]: ['Favourite'] }), r = x.tradeSuggestions(all, {});
  t.eq('S3 only the copy with no reason to keep is suggested', idxs(r), [ok.idx]);
  const favOnly = mk(all, {}), r2 = favOnly.tradeSuggestions(all, {});
  t.ok('S3 favourite / lucky / shadow / purified never appear even if the keep check is silent', [fav, lucky, shadow, pure].every(p => idxs(r2).indexOf(p.idx) < 0), idxs(r2)); }
{ const a = mon({ ivAvg: 90 }), b = mon({ ivAvg: 50, forTrade: true }), c = mon({ ivAvg: 40 });
  const x = mk([a, b, c]), r = x.tradeSuggestions([a, b, c], {});
  t.eq('S4 already-marked is not re-suggested, and not counted as the kept one', idxs(r), [c.idx]);
  t.eq('S4 counted as already marked', [r.already, r.groups[0].already], [1, 1]); }
{ const l = [90, 80, 70, 60].map(v => mon({ ivAvg: v }));
  const x = mk(l);
  t.eq('S5 keep 1 suggests 3', x.tradeSuggestions(l, { keep: 1 }).total, 3);
  t.eq('S5 keep 2 suggests 2', x.tradeSuggestions(l, { keep: 2 }).total, 2);
  t.eq('S5 keep 3 suggests 1', x.tradeSuggestions(l, { keep: 3 }).total, 1);
  t.eq('S5 keep is clamped to 1..3', [x.tradeSuggestions(l, { keep: 0 }).total, x.tradeSuggestions(l, { keep: 9 }).total, x.tradeSuggestions(l, { keep: 2 }).groups[0].keepLine.split('CP').length - 1], [3, 1, 2]); }
{ const L = [mon({ dex: 150, name: 'Mewtwo', ivAvg: 90 }), mon({ dex: 150, name: 'Mewtwo', ivAvg: 20 })], M = [mon({ dex: 151, name: 'Mew', ivAvg: 90 }), mon({ dex: 151, name: 'Mew', ivAvg: 20 })];
  const x = mk(L.concat(M));
  t.eq('S6 legendary extra is suggested by default', idxs(x.tradeSuggestions(L.concat(M), {})), [L[1].idx]);
  t.eq('S6 toggle off drops it', x.tradeSuggestions(L.concat(M), { legend: false }).total, 0);
  t.eq('S6 mythical is never suggested (it cannot be traded)', idxs(x.tradeSuggestions(M, {})), []); }
{ const best = mon({ ivAvg: 99 }), o1 = mon({ ivAvg: 10, catchDate: '2020-05-01', cp: 300 }), o2 = mon({ ivAvg: 10, catchDate: '2016-07-02', cp: 500 }), none = mon({ ivAvg: 10, cp: 100 }), bad = mon({ ivAvg: 10, catchDate: 'soon', cp: 200 });
  const all = [best, o1, o2, none, bad], x = mk(all);
  t.eq('S7 oldest first, missing / unreadable dates last', idxs(x.tradeSuggestions(all, { oldest: true })), [o2.idx, o1.idx, none.idx < bad.idx ? none.idx : bad.idx, none.idx < bad.idx ? bad.idx : none.idx]);
  t.eq('S7 dates shown as day', x.tradeSuggestions(all, { oldest: true }).groups[0].rows.slice(0, 2).map(r => r.date), ['2016-07-02', '2020-05-01']);
  t.eq('S7 noDates flag', x.tradeSuggestions(all, { oldest: true }).noDates, true);
  const nod = [mon({}), mon({ cp: 5 })], y = mk(nod);
  t.eq('S7 all dates missing still works', [y.tradeSuggestions(nod, { oldest: true }).total, y.tradeSuggestions(nod, { oldest: true }).groups[0].rows[0].date], [1, '']); }
{ const a = mon({ ivAvg: 90 }), b = mon({ ivAvg: 10 }), ra = mon({ form: 'Alolan', dex: 27, name: 'Sandshrew', ivAvg: 90 }), rb = mon({ form: 'Alolan', dex: 27, name: 'Sandshrew', ivAvg: 10 }), plain = mon({ dex: 27, name: 'Sandshrew', ivAvg: 50 });
  const all = [a, b, ra, rb, plain], x = mk(all), r = x.tradeSuggestions(all, {});
  t.eq('S8 the plain Sandshrew is alone in its group and stays', idxs(r).indexOf(plain.idx) < 0, true);
  t.eq('S8 regional extra suggested separately', idxs(r).sort(), [b.idx, rb.idx].sort()); }
{ const l = [90, 80, 70].map(v => mon({ ivAvg: v })), x = mk(l), r1 = x.tradeSuggestions(l, { keep: 1 }), n = x.calls.keepCtx;
  const r2 = x.tradeSuggestions(l, { keep: 1 });
  t.ok('S9 same roster + options is served from the cache', r1 === r2 && x.calls.keepCtx === n);
  t.ok('S9 other options recompute', x.tradeSuggestions(l, { keep: 2 }) !== r1);
  const y = mk(l.slice().reverse());
  t.eq('S9 deterministic whatever the input order', JSON.stringify(y.tradeSuggestions(l.slice().reverse(), {})), JSON.stringify(mk(l).tradeSuggestions(l, {})));
  t.eq('S9 never called setState', x.calls.setState + y.calls.setState, 0); }
{ const ctxless = { state: {}, mechanics: null, keepContext: () => ({}), keepReasons: () => [], keepKey: p => p.dex + '_' };
  ctxless.tradeSuggestions = sug.fn.bind(ctxless);
  const l = [mon({ ivAvg: 90 }), mon({ ivAvg: 10 })];
  t.eq('S9 works on a bare context (no memo, no ivsOf, no bestRank)', ctxless.tradeSuggestions(l, {}).total, 1); }
// wiring
t.ok('S10 Suggest trades button is on the Tags screen and always visible', /data-trade-suggest="1"[^]*?\{\{ tsBtnLabel \}\}/.test(SRC) && /tsBtnLabel: open \? 'Hide suggestions' : 'Suggest trades'/.test(SRC));
t.ok('S10 tagsVals only merges the new helper behind a typeof guard', /typeof this\.tradeSugVals === 'function' \? this\.tradeSugVals\(\) : \{\}/.test(SRC));
t.ok('S10 empty state text', /No extras: every species has just the copies you keep\./.test(SRC));
t.ok('S10 UI-only state keys do not bust the memo', /'tradeSugOpen', 'tradeSugKeep', 'tradeSugLegend', 'tradeSugOldest', 'tradeSugOff', 'tradeSugShown', 'tradeSugDone'\]\)/.test(SRC));
t.ok('S10 no in-game odds are stated', !/lucky[^.\n]{0,60}\d+\s*%/i.test(method('tradeSugVals').body + SRC.slice(SRC.indexOf('data-trade-suggest'), SRC.indexOf('data-trade-suggest') + 5000)));
t.exit();
