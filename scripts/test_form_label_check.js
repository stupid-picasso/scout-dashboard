#!/usr/bin/env node
// formLabelCheck (pokemon-mechanics.js): which forme / size variant's base stats reproduce a roster row's CP and HP, so a wrong label is
// flagged and never changed. The rows below are the real mislabelled rows of the owner's roster (species, label, CP, HP, IVs, level), plus
// rows the check must leave alone. The app side (detail sheet note, Review item, diagnostics line, no data change) is checked in the source.
// Run: node scripts/test_form_label_check.js
const fs = require('fs');
const path = require('path');
const { checker, loadMechanicsContext, REPO } = require('./lib/testkit');
const t = checker();
const { m } = loadMechanicsContext();
const DC = fs.readFileSync(path.join(REPO, 'Scout Dashboard.dc.html'), 'utf8');

t.ok('the mechanics module exports formLabelCheck', typeof m.formLabelCheck === 'function');
if (typeof m.formLabelCheck !== 'function') t.exit();
const chk = (name, form, cp, hp, ivs, lv) => m.formLabelCheck(m.resolveDexByName(name), form, cp, hp, ivs, lv, lv);
const fitKeys = r => r && r.fits.map(f => f.key);

// ---- the audit's rows
{
  const r = chk('Deoxys', 'attack', 1576, 100, [12, 12, 13], 25);
  t.eq('Deoxys labelled attack (CP 1576, HP 100, 12/12/13, level 25) fits defense', fitKeys(r), ['defense']);
  t.eq('the note is the visible text', r && r.note, 'label may be wrong: CP/HP fit defense');
  t.eq('Pumpkaboo large 49/26 (10/1/9, L2) fits super', fitKeys(chk('Pumpkaboo', 'large', 49, 26, [10, 1, 9], 2)), ['super']);
  t.eq('Pumpkaboo large 443/78 (11/14/11, L13) fits super', fitKeys(chk('Pumpkaboo', 'large', 443, 78, [11, 14, 11], 13)), ['super']);
  t.eq('Pumpkaboo large 227/57 (8/12/13, L7) fits super', fitKeys(chk('Pumpkaboo', 'large', 227, 57, [8, 12, 13], 7)), ['super']);
  t.eq('Pumpkaboo average 301/62 (9/15/12, L9) fits large', fitKeys(chk('Pumpkaboo', 'average', 301, 62, [9, 15, 12], 9)), ['large']);
  t.eq('Pumpkaboo average 385/70 (15/12/14, L11) fits large', fitKeys(chk('Pumpkaboo', 'average', 385, 70, [15, 12, 14], 11)), ['large']);
  const u = chk('Pumpkaboo', '', 212, 49, [5, 11, 8], 7);
  t.eq('an unlabelled Pumpkaboo (212/49, 5/11/8, L7) fits the Average default, so nothing is flagged', u, null);
  t.eq('its shown label is null (no label to show)', u && u.shown, null);
}

// ---- rows it must leave alone
{
  const d = m.resolveDexByName('Deoxys');
  const cpOf = (key, ivs, L) => m.cpFor(m.BASE_STATS_BY_FORM[d + '_' + key], ivs, L), hpOf = (key, ivs, L) => m.hpFor(m.BASE_STATS_BY_FORM[d + '_' + key], ivs[2], L);
  const ivs = [10, 11, 12];
  for (const k of ['attack', 'defense', 'speed']) t.eq('a correctly labelled Deoxys ' + k + ' is not flagged', chk('Deoxys', k, cpOf(k, ivs, 20), hpOf(k, ivs, 20), ivs, 20), null);
  t.eq('a label with the same case differences still matches (Attack)', chk('Deoxys', 'Attack', cpOf('attack', ivs, 20), hpOf('attack', ivs, 20), ivs, 20), null);
  t.eq('a numbers misread that no variant fits is not a label problem', chk('Deoxys', 'attack', 1576, 101, [12, 12, 13], 25), null);
  t.eq('without a level range the check searches every level', fitKeys(m.formLabelCheck(d, 'attack', cpOf('defense', ivs, 20), hpOf('defense', ivs, 20), ivs, NaN, NaN)).includes('defense'), true);
  t.eq('a level range that excludes the fitting level finds nothing', m.formLabelCheck(d, 'attack', cpOf('defense', ivs, 20), hpOf('defense', ivs, 20), ivs, 30, 31), null);
  t.eq('missing IVs: no verdict', m.formLabelCheck(d, 'attack', 1576, 100, null, 25, 25), null);
  t.eq('a bad IV (16): no verdict', m.formLabelCheck(d, 'attack', 1576, 100, [16, 12, 13], 25, 25), null);
  t.eq('missing HP: no verdict', m.formLabelCheck(d, 'attack', 1576, null, [12, 12, 13], 25, 25), null);
  t.eq('a label with no row of its own (Pumpkaboo "costume") is not judged', chk('Pumpkaboo', 'costume', 212, 49, [5, 11, 8], 7), null);
  t.eq('a species with no variants (Pikachu) is not judged', chk('Pikachu', 'attack', 500, 100, [1, 2, 3], 10), null);
  const dug = m.resolveDexByName('Dugtrio');
  t.eq('a regional-only species (Dugtrio / Alolan) is left to the regional check', m.formLabelCheck(dug, 'alola', 648, 100, [11, 12, 14], 15, 15), null);
  t.eq('an unlabelled Pumpkaboo whose stats fit the default row is not flagged', (() => { const b = m.BASE_STATS[m.resolveDexByName('Pumpkaboo')], iv = [1, 2, 3]; return chk('Pumpkaboo', '', m.cpFor(b, iv, 9), m.hpFor(b, iv[2], 9), iv, 9); })(), null);
}

// ---- pure: memoized and never touches the tables
{
  const before = JSON.stringify(m.BASE_STATS_BY_FORM) + JSON.stringify(m.BASE_STATS);
  const a = chk('Deoxys', 'attack', 1576, 100, [12, 12, 13], 25), b = chk('Deoxys', 'attack', 1576, 100, [12, 12, 13], 25);
  t.ok('the same row answers with the same object (memoized)', a === b && a !== null);
  t.eq('the base-stat tables are untouched', JSON.stringify(m.BASE_STATS_BY_FORM) + JSON.stringify(m.BASE_STATS), before);
}

// ---- the app: a note, a Review item and a diagnostics line; nothing is changed or auto-set
{
  const method = name => { const mt = new RegExp('^  ' + name + '\\(([^)]*)\\) \\{', 'm').exec(DC); if (!mt) return null; let depth = 0, j = DC.indexOf('{', mt.index + mt[0].length - 1); const s = j;
    for (; j < DC.length; j++) { if (DC[j] === '{') depth++; else if (DC[j] === '}' && --depth === 0) break; } return DC.slice(s + 1, j); };
  const body = method('formLabelOf');
  t.ok('the app has a formLabelOf helper', !!body);
  t.ok('it does no setState, patching or AI work', body && !/setState|patchMon|askConfirm|callGemini|\bfetch\(/.test(body), body);
  t.ok('it calls the memoized mechanics check', body && /formLabelCheck\(/.test(body));
  const ctx = { mechanics: m, ivsOf: p => [p.a, p.d, p.s], formMismatchOf: () => null };
  const fn = body && new Function('p', body).bind(ctx);
  const row = { dex: m.resolveDexByName('Deoxys'), form: 'attack', cp: 1576, hp: 100, a: 12, d: 12, s: 13, lvlMin: 25, lvlMax: 25, ivMeasured: true };
  t.eq('formLabelOf flags the audit row', fn && fitKeys(fn(row)), ['defense']);
  t.eq('formLabelOf is silent for guessed IVs (they are solved from the same CP and HP)', fn && fn({ ...row, ivMeasured: false }), null);
  t.eq('formLabelOf leaves the row untouched', JSON.stringify(row), JSON.stringify({ dex: row.dex, form: 'attack', cp: 1576, hp: 100, a: 12, d: 12, s: 13, lvlMin: 25, lvlMax: 25, ivMeasured: true }));
  t.ok('a Review item lists it (typeof guarded)', /mk\('formlabel', 'Form label may be wrong'[\s\S]{0,700}typeof this\.formLabelOf === 'function'/.test(DC));
  t.ok('the detail sheet shows "FORM LABEL MAY BE WRONG" without a button that changes data', /FORM LABEL MAY BE WRONG<\/div>\s*<div class="su79">\{\{ detail\.formLabel\.text \}\}<\/div>\s*<\/div>/.test(DC));
  t.ok('the detail data has a typeof-guarded formLabel', /formLabel: \(\(\) => \{\s*const fl = typeof this\.formLabelOf === 'function'/.test(DC));
  t.ok('the copyable diagnostics carry the count', /form label may be wrong: ' \+ n/.test(DC));
}
t.exit();
