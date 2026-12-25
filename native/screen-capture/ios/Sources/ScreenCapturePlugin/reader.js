// Turns the text Apple Vision sees on a Pokemon GO detail screen into reads. Runs natively in JavaScriptCore (it must work while the app
// is in the background) and in Node (scripts/test_ios_reader.js).
// A line is {t, x, y, w, h}: text and box as fractions of the frame, origin top-left.
function createReader() {
  var TOP = 0.06;          // status bar and Dynamic Island: everything above this is ignored
  var STABLE = 3;          // full reads (name, CP, HP) that must agree
  var PIP_ASPECT = 0.8;    // height / width of our floating window (600 x 480, see ReaderPanel.swift)
  var shown = {}, key = '', hits = 0, visit = null, reads = [];

  // Our own floating window is in the captured frames. Its first and last line ("PROFESSOR READER", "PROFESSOR FOOTER") span 90%
  // of its width, so either one gives the whole rectangle; every line inside it is dropped.
  function mask(lines, width, height) {
    var rects = [];
    lines.forEach(function (a) {
      if (!/PROFESS/i.test(a.t)) return;
      var left = a.x, right = a.x + a.w, footer = /FOOT/i.test(a.t), mid = a.y + a.h / 2;
      lines.forEach(function (b) {   // Vision may split the line in two
        if (b !== a && /READER|FOOT/i.test(b.t) && Math.abs(b.y + b.h / 2 - mid) < a.h) {
          left = Math.min(left, b.x); right = Math.max(right, b.x + b.w); footer = footer || /FOOT/i.test(b.t);
        }
      });
      var w = (right - left) / 0.9, h = w * PIP_ASPECT * width / height;
      var top = mid - h * (footer ? 0.92 : 0.08);
      rects.push({ x0: left - 0.05 * w - 0.01, x1: left + 0.95 * w + 0.01, y0: top - 0.01, y1: top + h + 0.01 });
    });
    return lines.filter(function (l) {
      var cx = l.x + l.w / 2, cy = l.y + l.h / 2;
      return !/PROFESS/i.test(l.t) && !rects.some(function (r) { return cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1; });
    });
  }

  function cleanName(t) {
    var s = String(t).replace(/[^A-Za-z0-9\u00C0-\u024F♀♂.' -]+/g, ' ').replace(/\s+/g, ' ').trim();
    if ((s.match(/[A-Za-z\u00C0-\u024F]/g) || []).length < 2) return '';
    if (/\b(HP|CP\s*\d|kg|weight|height|health|combat power|stardust|candy|power up|evolve|swipe|reading|pokemon read)\b/i.test(s)) return '';
    return s;
  }

  // One frame -> {name, cp, hp, weight, height}, only the fields that are visible.
  function parse(lines, width, height) {
    var out = {}, hpLine = null, m;
    var seen = mask(lines, width || 1206, height || 2622).filter(function (l) { return l.y + l.h / 2 >= TOP; });
    seen.forEach(function (l) {
      var t = String(l.t).trim();
      if (!out.cp && l.y < 0.35 && (m = t.match(/^\W*c\s*p\s*(\d{2,5})\W*$/i))) out.cp = Number(m[1]);
      if (!out.hp && (m = t.match(/(\d{1,3})\s*\/\s*(\d{1,3})\s*HP\b/i))) { out.hp = m[1] + ' / ' + m[2]; hpLine = l; }
      if (!out.weight && (m = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i))) out.weight = m[1].replace(',', '.') + 'kg';
      if (!out.height && (m = t.match(/(?:^|[^\d.,])(\d+[.,]\d+)\s*m\b/i))) out.height = m[1].replace(',', '.') + 'm';
    });
    if (hpLine) {   // the name is the centred line just above the HP bar; without HP there is no name
      var best = null;
      seen.forEach(function (l) {
        var gap = (hpLine.y + hpLine.h / 2) - (l.y + l.h / 2);
        if (gap < 0.012 || gap > 0.1 || Math.abs(l.x + l.w / 2 - 0.5) > 0.2 || !cleanName(l.t)) return;
        if (!best || gap < best.gap) best = { gap: gap, name: cleanName(l.t) };
      });
      if (best) out.name = best.name;
    }
    return out;
  }

  function compatible(a, b) { return !a || !b || a === b; }

  function view() {
    return {
      name: shown.name || '', cp: shown.cp || 0, hp: shown.hp || '', weight: shown.weight || '', height: shown.height || '',
      done: !!visit && hits >= STABLE, count: reads.length, reads: reads
    };
  }

  function feed(lines, width, height) {
    var r = parse(lines, width, height);
    if (!Object.keys(r).length) return view();   // a transition or another screen: keep what is shown
    if (['name', 'cp', 'hp'].some(function (f) { return r[f] && shown[f] && r[f] !== shown[f]; })) { shown = {}; key = ''; hits = 0; visit = null; }
    Object.keys(r).forEach(function (f) { shown[f] = r[f]; });
    if (r.name && r.cp && r.hp) {
      var k = r.name + '|' + r.cp + '|' + r.hp;
      if (k !== key) { key = k; hits = 0; visit = null; }
      hits++;
      if (hits === STABLE) {
        visit = reads.filter(function (x) {
          return x.name === r.name && x.cp === r.cp && x.hp === r.hp && compatible(x.weight, shown.weight) && compatible(x.height, shown.height);
        })[0];
        if (!visit) { visit = { name: r.name, cp: r.cp, hp: r.hp, weight: '', height: '' }; reads.push(visit); }
      }
    }
    if (visit) { visit.weight = visit.weight || shown.weight || ''; visit.height = visit.height || shown.height || ''; }
    return view();
  }

  // The floating window between its header and footer. No line matches what parse() looks for, in case the mask misses.
  function panel(mode) {
    if (mode === 'ivs') return ['IV reading is not built yet'];
    var row = function (label, v) { return label + (v ? ' ✓ ' + v : ' ✗ missing'); };
    var v = view();
    return [
      row('Name', v.name), row('Combat power', v.cp), row('Health', v.hp.replace(' / ', ' of ')),
      row('Weight', v.weight.replace('kg', '')), row('Height', v.height.replace('m', '')),
      v.done ? 'DONE - swipe to next' : 'Reading...', 'Pokemon read: ' + v.count
    ];
  }

  function text() {
    return ['Name,CP,HP,Weight,Height'].concat(reads.map(function (x) { return [x.name, x.cp, x.hp, x.weight, x.height].join(','); })).join('\n');
  }

  return { parse: parse, feed: feed, view: view, panel: panel, text: text };
}
if (typeof module !== 'undefined') module.exports = createReader;
