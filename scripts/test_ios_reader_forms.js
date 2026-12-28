#!/usr/bin/env node
/**
 * test_ios_reader_forms.js - reader.js of the iOS app: a Pokemon whose form changes its type (a Sunny Castform is Fire) is
 * saved like any other, and a read that really mixes two pages does not show as complete.
 */
const fs = require('fs'), path = require('path');
const { checker, REPO, loadMechanics } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });
const src = fs.readFileSync(path.join(REPO, 'pokemon-mechanics.js'), 'utf8');
const body = src.slice(src.indexOf('  const readerData = () => {'), src.indexOf('  // Keep or transfer: what the reader cannot work out'));
const data = new Function('window', body + 'return readerData();')({ PokemonMechanics: loadMechanics() });
const make = () => { const r = createReader(); r.setData(data); return r; };
const page = (name, cp, hp, type) => [line('9:41', 0.14, 0.03, 0.1), line('CP' + cp, 0.5, 0.1), line(name, 0.5, 0.44, 0.4, 0.035), line(hp + ' / ' + hp + ' HP', 0.5, 0.495, 0.3),
  line('0.69kg', 0.18, 0.56), line('0.26m', 0.82, 0.56), line('WEIGHT', 0.18, 0.585), line('HEIGHT', 0.82, 0.585), line(type, 0.5, 0.585)];
const feed = (r, lines, n = 3) => { let v; for (let i = 0; i < n; i++) v = r.feed(lines, W, H); return v; };

for (const [name, type] of [['Castform', 'FIRE'], ['Castform', 'WATER'], ['Castform', 'ICE'], ['Castform', 'NORMAL']]) {
  const r = make(), v = feed(r, page(name, 770, 101, type));
  t.eq(type + ' ' + name + ' is counted', [v.count, v.reads[0] && v.reads[0].name], [1, name]);
}
for (const [name, form] of [['Rotom', 'wash'], ['Oricorio', 'sensu'], ['Shaymin', 'sky'], ['Hoopa', 'unbound']]) {
  const types = (data.types[name] || []).join(), want = loadMechanics().speciesInfo(name, form).types.map(x => x.toLowerCase());
  t.ok(name + ' knows the types of its ' + form + ' form', want.every(x => types.split(',').includes(x)), { types, want });
}
// Fire is no Castform form's type here: a Cramorant is never Fire, so this is two pages.
const r = make(), v = feed(r, page('Cramorant', 1191, 109, 'FIRE'), 5);
t.eq('a type the species never has is not saved', v.count, 0);
t.ok('and its name box is not ticked', /☐ NAME/.test(r.panel().join('\n')), r.panel());
t.exit();
