#!/usr/bin/env node
/**
 * test_r11_search.js - audit r11, search and import fixes, on the real page (Chromium).
 *   S1 Box search knows shiny, lucky, favourite, shadow, purified, size, legendary, mythical, dex number, CP range, stars and "!"
 *   S2 the builder does not count "Can evolve" as if the app could check it
 *   S3 a CP range does not count rows with no CP
 *   I2 a CSV that is not a Pokemon export is refused        I3 the paste and server import summaries say what happened to every read
 * USAGE: node scripts/test_r11_search.js     SCOUT_INDEX=<path> runs it on another page (to see it fail on the old one)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checker } = require('./lib/testkit');
const REPO = path.resolve(__dirname, '..');
const t = checker();

(async () => {
  const { session, close } = require('./qa/qa_lib');
  const s = await session({ url: 'file://' + path.resolve(REPO, process.env.SCOUT_INDEX || 'index.html'), pinTiers: false, width: 390, height: 844, feed: false });
  await s.load(path.join(REPO, 'scripts', 'fixtures', 'qa_roster.csv')); await s.recalc();

  // S1: whole-query keywords
  const found = await s.logic((l, queries) => {
    const R = [
      { idx: 'shiny', name: 'Aaa', dex: 25, cp: 500, shiny: true },
      { idx: 'lucky', name: 'Bbb', dex: 445, cp: 1500, lucky: true },
      { idx: 'fav', name: 'Ccc', dex: 1, cp: 1501, favorite: true },
      { idx: 'shadow', name: 'Ddd', dex: 2, cp: 2000, shadowPurified: '1' },
      { idx: 'purified', name: 'Eee', dex: 3, cp: null, shadowPurified: '2' },
      { idx: 'xxl', name: 'Fff', dex: 4, cp: 10, sizeClass: 'XXL' },
      { idx: 'xs', name: 'Ggg', dex: 5, cp: 20, sizeClass: 'XS' },
      { idx: 'legend', name: 'Mewtwo', dex: 150, cp: 3000, quickMove: 'Shadow Claw' },
      { idx: 'myth', name: 'Mew', dex: 151, cp: 3001 },
      { idx: 'four', name: 'Hhh', dex: 6, cp: 40, atkIV: 15, defIV: 15, staIV: 15 },
      { idx: 'zero', name: 'Iii', dex: 7, cp: 50, atkIV: 1, defIV: 1, staIV: 1 }
    ];
    return queries.map(q => { const f = l.rosterSearchPredicate(q, R); return R.filter(p => !f || f(p)).map(p => p.idx); });
  }, ['shiny', 'Lucky', 'favorite', 'favourite', 'shadow', 'purified', 'xxl', 'xs', 'legendary', 'mythical', '445', '#445', 'cp-1500', 'cp1500-2000', 'cp3000-', '4*', '0*', '!shiny', 'mewtwo', 'shadow claw']);
  const all = ['shiny', 'lucky', 'fav', 'shadow', 'purified', 'xxl', 'xs', 'legend', 'myth', 'four', 'zero'];
  [['shiny', ['shiny']], ['Lucky', ['lucky']], ['favorite', ['fav']], ['favourite', ['fav']], ['shadow', ['shadow']], ['purified', ['purified']], ['xxl', ['xxl']], ['xs', ['xs']],
   ['legendary', ['legend']], ['mythical', ['myth']], ['445', ['lucky']], ['#445', ['lucky']], ['cp-1500', ['shiny', 'lucky', 'xxl', 'xs', 'four', 'zero']],
   ['cp1500-2000', ['lucky', 'fav', 'shadow']], ['cp3000-', ['legend', 'myth']], ['4*', ['four']], ['0*', ['zero']], ['!shiny', all.slice(1)], ['mewtwo', ['legend']], ['shadow claw', ['legend']]]
    .forEach(([q, want], i) => t.eq('S1 search "' + q + '"', found[i], want));

  // S2 and S3: the search builder count
  const b = await s.logic(l => {
    const was = { ...l.state };
    const set = o => Object.assign(l.state, { toolsMode: 'search', srchName: '', srchTypes: [], srchForm: '', srchFlags: {}, srchStars: [], srchCpMin: '', srchCpMax: '' }, o);
    set({ srchFlags: { evolve: 1 } });
    const evolve = l.toolsVals().searchMatches;
    const real = l.effectiveRosterForMatch;
    l.effectiveRosterForMatch = () => [{ name: 'A', cp: 1200 }, { name: 'B', cp: null }, { name: 'C', cp: 1600 }];
    set({ srchCpMax: '1500' });
    const count = l.searchMatchCount();
    l.effectiveRosterForMatch = real;
    Object.assign(l.state, was);
    return { evolve, count };
  });
  t.ok('S2 "Can evolve" says it is checked in game only, with no count', /checked in game only/.test(b.evolve) && !/\d+ of your Pokemon match/.test(b.evolve), b.evolve);
  t.eq('S3 cp-1500 does not count a row with no CP', b.count, 1);

  // I2: a junk CSV is refused, a real name with no CP is not
  const imp = await s.logic(l => {
    const before = l.state.roster.length;
    const read = (text) => { l.state.pendingConfirm = null; l.state.csvError = ''; l.importCsvText(text, 'x.csv'); return { err: l.state.csvError, ask: !!l.state.pendingConfirm }; };
    const junk = read('hello,world\n1,2');
    const named = read('Name,CP,HP\nPikachu,,');
    l.state.pendingConfirm = null; l.state.csvError = '';
    return { junk, named, same: l.state.roster.length === before };
  });
  t.ok('I2 junk CSV shows an error and asks nothing', /x\.csv does not look like a Pokemon export\./.test(imp.junk.err) && !imp.junk.ask && imp.same, imp);
  t.ok('I2 a CSV with a known species and no CP is still offered', !imp.named.err && imp.named.ask, imp.named);

  // I3: merged and dropped partial reads, then held reads, are reported
  const items = [{ name: 'Pikachu', cp: 321, hp: 50 }, { name: 'Pikachu' }, { name: 'Snorlax' }];
  await s.set({ pasteDraft: JSON.stringify(items) });
  await s.call('applyPastedImport');
  const paste = (await s.state()).pasteSummary;
  t.ok('I3 paste summary names merged and dropped reads', / 1 merged\. 1 partial reads dropped\./.test(paste) && !/held/.test(paste), paste);
  await s.page.evaluate(rows => { window.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(rows) }); }, items);
  await s.logic(l => { const real = l.mergeVideoImport; l.mergeVideoImport = function (x) { l.mergeVideoImport = real; return { ...real.call(this, x), held: 2 }; }; });
  await s.call('importFromServer'); await s.page.waitForTimeout(800);
  const server = (await s.state()).serverImportSummary;
  t.ok('I3 server summary names merged, dropped and held reads', / 1 merged\. 1 partial reads dropped\. 2 held for review\./.test(server), server);

  t.eq('no page errors', s.errors, []);
  await close(); t.exit();
})().catch(e => { console.error(e); process.exit(1); });
