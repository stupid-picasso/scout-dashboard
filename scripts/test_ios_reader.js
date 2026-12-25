#!/usr/bin/env node
/**
 * test_ios_reader.js - reader.js of the iOS app: what Apple Vision reads on the game's screen becomes a list of reads.
 * The strings are real ones from the owner's phone; the boxes are fractions of a 1206x2622 frame.
 */
const path = require('path');
const { checker, REPO } = require('./lib/testkit');
const createReader = require(path.join(REPO, 'native/screen-capture/ios/Sources/ScreenCapturePlugin/reader.js'));
const t = checker();
const W = 1206, H = 2622;
const line = (text, cx, cy, w = 0.2, h = 0.022) => ({ t: text, x: cx - w / 2, y: cy - h / 2, w, h });

const status = [line('9:41', 0.14, 0.03, 0.1), line('100 m', 0.85, 0.03, 0.1), line('CP9999', 0.5, 0.025)];
const detail = (name = 'Cramorant', cp = 'CP1191') => [...status, line(cp, 0.5, 0.1), line(name, 0.5, 0.44, 0.4, 0.035), line('109 / 109 HP', 0.5, 0.495, 0.3),
  line('20.69kg', 0.18, 0.56), line('0.87m', 0.82, 0.56), line('WEIGHT', 0.18, 0.585), line('HEIGHT', 0.82, 0.585), line('2.5 km', 0.5, 0.8)];
const full = { name: 'Cramorant', cp: 1191, hp: '109 / 109', weight: '20.69kg', height: '0.87m' };
const feed = (r, lines, n = 1) => { let v; for (let i = 0; i < n; i++) v = r.feed(lines, W, H); return v; };

let r = createReader();
t.eq('the real strings parse', r.parse(detail(), W, H), { cp: 1191, hp: '109 / 109', weight: '20.69kg', height: '0.87m', name: 'Cramorant' });
t.eq('status bar and Dynamic Island text is ignored', r.parse(status, W, H), {});
t.ok('two agreeing reads are not enough', !feed(r, detail(), 2).done && r.view().count === 0);
let v = feed(r, detail());
t.ok('the third read is done and counted', v.done && v.count === 1, v);
t.eq('the read', v.reads, [full]);
t.eq('the same Pokemon again adds nothing', feed(r, detail(), 10).count, 1);
t.eq('a transition frame keeps what is shown', feed(r, [line('POWER UP', 0.3, 0.7)]).name, 'Cramorant');

// Scrolled down: no CP, no name, no HP.
const scrolled = [...status, line('20.69kg', 0.18, 0.2), line('0.87m', 0.82, 0.2), line('Fly', 0.2, 0.5), line('STARDUST', 0.5, 0.3)];
r = createReader();
t.eq('a scrolled view makes no entry', feed(r, scrolled, 6).count, 0);
r = createReader(); feed(r, detail(), 3);
t.eq('a scrolled view after a read makes no second entry', feed(r, scrolled, 6).count, 1);
t.eq('back on top: still one', feed(r, detail(), 4).count, 1);
r = createReader();
t.eq('no CP, no entry', feed(r, detail().filter(l => l.t !== 'CP1191'), 6).count, 0);

// The next Pokemon.
r = createReader(); feed(r, detail(), 3);
v = feed(r, detail('Pidgey', 'CP312'));
t.ok('a swipe starts over', !v.done && v.name === 'Pidgey' && v.cp === 312, v);
t.eq('the second one is listed', feed(r, detail('Pidgey', 'CP312'), 2).reads.map(x => x.name), ['Cramorant', 'Pidgey']);
t.eq('swiping back does not repeat the first', feed(r, detail(), 3).count, 2);
t.eq('a twin with another weight is a second Pokemon', feed(r, detail('Cramorant', 'CP12'), 3).count, 3);

// Weight that shows up only after the read was done is filled in.
r = createReader(); feed(r, detail().filter(l => !/kg/.test(l.t)), 3);
t.eq('a late field fills the entry', feed(r, detail()).reads, [full]);

// The floating window is in the captured frames: drawn here over the lower part, showing another read.
const pip = (x, y, w) => {
  const h = w * 0.8 * W / H, at = (text, fx, fy, fw) => line(text, x + w * fx, y + h * fy, w * fw, h * 0.09);
  return [at('PROFESSOR READER', 0.5, 0.08, 0.9), at('Name ✓ Zubat', 0.3, 0.25, 0.5), at('CP 4000', 0.3, 0.35, 0.3), at('999 / 999 HP', 0.3, 0.45, 0.4),
    at('1.11kg', 0.3, 0.55, 0.2), at('PROFESSOR FOOTER', 0.5, 0.92, 0.9)];
};
r = createReader();
const covered = [...detail(), ...pip(0.05, 0.08, 0.42)];
t.eq('text inside the floating window is ignored', r.parse(covered, W, H), r.parse(detail(), W, H));
const footerOnly = [...status, ...pip(0.05, 0.1, 0.42).slice(1)];
t.eq('the footer alone masks the window', r.parse(footerOnly, W, H), {});
const headerSplit = [...status, ...pip(0.5, 0.12, 0.42).slice(1, -1), line('PROFESSOR', 0.6, 0.12 + 0.42 * 0.8 * W / H * 0.08, 0.17), line('READER', 0.81, 0.12 + 0.42 * 0.8 * W / H * 0.08, 0.13)];
t.eq('a header read in two pieces masks the window', r.parse(headerSplit, W, H), {});

// Even unmasked, the window's own wording is not read as a Pokemon.
r = createReader(); feed(r, detail(), 3);
const own = ['details', 'ivs'].flatMap(m => r.panel(m)).map((text, i) => line(text, 0.5, 0.2 + i * 0.03, 0.4));
t.eq('the window wording parses to nothing', r.parse(own, W, H), {});
t.eq('the window shows ticks, done and the count', r.panel('details'), ['Name ✓ Cramorant', 'Combat power ✓ 1191', 'Health ✓ 109 of 109', 'Weight ✓ 20.69', 'Height ✓ 0.87', 'DONE - swipe to next', 'Pokemon read: 1']);
t.ok('missing fields are marked', createReader().panel('details').filter(s => s.endsWith('✗ missing')).length === 5);
t.eq('the copied text', r.text(), 'Name,CP,HP,Weight,Height\nCramorant,1191,109 / 109,20.69kg,0.87m');
t.exit();
