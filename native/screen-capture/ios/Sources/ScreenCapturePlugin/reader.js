// Turns the text Apple Vision sees on a Pokemon GO detail screen into reads. Runs natively in JavaScriptCore (it must work while the app
// is in the background) and in Node (scripts/test_ios_reader.js).
// A line is {t, x, y, w, h}: text and box as fractions of the frame, origin top-left.
function createReader() {
  var TOP = 0.06;          // status bar and Dynamic Island: everything above this is ignored
  var STABLE = 3;          // full reads (name, CP, HP) that must agree
  var shown = {}, key = '', hits = 0, visit = null, reads = [];
  var data = { species: {}, cpm: [], fast: {}, charged: {}, forms: {} };
  // Where the favourite star is looked for (top right). TextReader.swift samples the same rectangle. Position not yet checked on a phone.
  var STAR = { x0: 0.84, x1: 0.96, y0: 0.065, y1: 0.135 };
  var debug = [], seenDebug = {}, cropped = {}, cropFor = null, masked = [], tagPass = false, gridMode = false, grid = {};
  var dinged = {};   // reads already announced as complete
  var megaSeen = '';
  // "Read IVs": the appraisals read so far, the one on screen, and whether that mode is on.
  var ivs = [], seenIv = {}, ivMode = false, missed = false;
  // "Keep or transfer": a verdict for each appraisal, and what the Pokemon's own page showed before it.
  var keeps = [], signs = {}, onPage = null, keepMode = false, told = {}, say = '';
  var mechanics = typeof PokemonMechanics !== 'undefined' ? PokemonMechanics : null;
  var shared = typeof ScoutKeep !== 'undefined' ? ScoutKeep : null;   // the keep tests, from the same file
  // Flags the owner confirms or sets by hand after reading. "no" and "yes" are answers; blank is unknown.
  var OWNER_FLAGS = ['shiny', 'purified', 'background', 'costume', 'lucky'];
  // The picture kept to confirm by: the whole width from under the status bar (CP above the model) down to the white card.
  var MODEL = { x0: 0, x1: 1, y0: 0.058, y1: 0.36 };

  // {species: {name: [[atk, def, sta], ...]}, cpm: [..], fast: [move names], charged: [move names],
  //  forms: {name: {"ground/poison": "paldea", ...}}, types: {name: [types of all its forms]},
  //  alt: {name: {base: [..], forms: {formKey: [..]}}} for species whose forms differ in stats}, sent by the web app.
  function setData(json) {
    var d = typeof json === 'string' ? JSON.parse(json) : json;
    var species = {}, set = function (list) { var o = {}; (list || []).forEach(function (m) { o[String(m).toLowerCase()] = true; }); return o; };
    Object.keys(d.species || {}).forEach(function (n) { species[speciesKey(n)] = d.species[n]; });
    var forms = {}, types = {};
    Object.keys(d.forms || {}).forEach(function (n) { forms[speciesKey(n)] = d.forms[n]; });
    Object.keys(d.types || {}).forEach(function (n) { types[speciesKey(n)] = d.types[n]; });
    var charged = set(d.charged);
    Object.keys(charged).forEach(function (m) { var base = m.match(/^(weather ball|techno blast|aura wheel) /); if (base) charged[base[1]] = true; });
    var gmax = {};
    Object.keys(d.gmax || {}).forEach(function (n) { gmax[speciesKey(n)] = d.gmax[n]; });
    data = { gmax: gmax, species: species, cpm: d.cpm || [], fast: set(d.fast), charged: charged, forms: forms, types: types, keep: keepData(d.keep), alt: {} };
    Object.keys(d.alt || {}).forEach(function (n) { data.alt[speciesKey(n)] = d.alt[n]; });
    if (charged['vice grip']) charged['vise grip'] = true;   // the game's spelling
    data.fastLoose = loose(data.fast); data.chargedLoose = loose(data.charged);
    if (d.keep && mechanics && mechanics.setPvpMaxLevel && d.keep.maxLevel) mechanics.setPvpMaxLevel(d.keep.maxLevel);
  }

  // Move names compare by their letters only: the game writes "Power-Up Punch", the tables "power up punch".
  function letters(s) { return String(s).toLowerCase().replace(/[^a-z]/g, ''); }
  function loose(set) { var o = {}; Object.keys(set).forEach(function (m) { o[letters(m)] = m; }); return o; }
  // The name to save: as on screen when the table spells it so, else the table's spelling. '' when it is no move.
  function moveName(set, index, name) {
    if (/^vise grip$/i.test(name)) name = 'vice grip';   // saved as the tables spell it
    if (set[name.toLowerCase()]) return name.replace(/(^|\s)([a-z])/g, function (m, gap, c) { return gap + c.toUpperCase(); });
    var own = index && index[letters(name)];
    return own ? own.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }) : '';
  }

  function speciesKey(n) { return String(n).toLowerCase().replace(/♀/g, 'f').replace(/♂/g, 'm').replace(/[^a-z0-9]/g, ''); }

  // Can a Pokemon of this species with this max HP have this CP? null when the species is not known (a nickname).
  function possibleCp(name, maxHp, cp) {
    var forms = data.species[speciesKey(name)];
    if (!forms || !data.cpm.length) return null;
    return canBe(forms, maxHp, cp);
  }
  // Is there a level and IVs that give this max HP and CP with one of these stats?
  function canBe(forms, maxHp, cp) {
    var at = function (a, d, s, m) { return Math.max(10, Math.floor(a * Math.sqrt(d) * Math.sqrt(s) * m * m / 10)); };
    return forms.some(function (f) {
      return data.cpm.some(function (m) {
        for (var iv = 0; iv <= 15; iv++) {
          if (Math.max(10, Math.floor((f[2] + iv) * m)) !== maxHp) continue;
          if (cp >= at(f[0], f[1], f[2] + iv, m) && cp <= at(f[0] + 15, f[1] + 15, f[2] + iv, m)) return true;
        }
        return false;
      });
    });
  }

  // Vision returns Cyrillic and Greek look-alikes ("CР66", "ХL", "єP443"): they are written back as Latin.
  var LOOKALIKE = { 'А': 'A', 'В': 'B', 'С': 'C', 'Є': 'C', 'Е': 'E', 'Н': 'H', 'І': 'I', 'К': 'K', 'М': 'M', 'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X', 'У': 'Y',
    'а': 'a', 'в': 'b', 'с': 'c', 'є': 'c', 'е': 'e', 'і': 'i', 'к': 'k', 'м': 'm', 'о': 'o', 'р': 'p', 'т': 't', 'х': 'x', 'у': 'y', 'ϲ': 'c', 'Ρ': 'P', 'Χ': 'X' };
  LOOKALIKE['З'] = '3'; LOOKALIKE['ı'] = 'i';   // "МЗ" for M3, "vulpıx"
  function latin(t) { return String(t).replace(/[\u0131\u0370-\u04FF]/g, function (c) { return LOOKALIKE[c] || c; }); }

  // What our window writes. Dropped even when the window itself was not found.
  var LABEL = /^\s*(NEXT|NAME|SHINY|SHADOW|ATK|DEF|STA|M[123]|CATCH)\s*\??\s*$/i;
  var OWN = /^\s*[✔☐✓✗]|^\s*(KEEP|TRANSFER|CHECK)\s*$|^\s*(NEXT|NAME|SHINY|SHADOW|ATK|DEF|STA|M[123]|CATCH)\s*\??\s*$|^\s*scroll to top\s*$|^\s*(DONE - swipe|Reading\.\.\.|Pokemon read|Shiny: check|Tags:|Candy \d|Mega: )/i;

  // Our own floating window is in the captured frames. It has no coloured edge: its footer, "PROFESSOR" at the left and
  // "3 read" at the right, says where it is. The numbers are where ReaderPanel.swift drawTall() writes them in its 540 x 954
  // picture. The last place found is kept for a few reads, in case the footer is not read in one of them.
  var lastOwn = null, ownAge = 0;
  function ownWindow(lines, width, height) {
    var found = null;
    lines.forEach(function (a) {
      if (!/^\s*PROFESSOR\b/.test(a.t)) return;
      lines.forEach(function (b) {
        if (!/\d\s*read\s*$/i.test(b.t) || Math.abs(b.y - a.y) > 0.012 || b.x + b.w <= a.x) return;
        var sx = (b.x + b.w - a.x) / 472, sy = sx * (width || 1) / (height || 1);
        found = [a.x - 34 * sx, a.y - 900 * sy, a.x + 506 * sx, a.y + 56 * sy];
      });
    });
    if (found) { lastOwn = found; ownAge = 0; return found; }
    return lastOwn && ++ownAge <= 3 ? lastOwn : null;
  }
  // A line inside the window is ours, and a line that runs into it is cut off ("West Haven, States"): both are dropped.
  function mask(lines, panel, rects) {
    if (panel && panel.length === 4) rects.push({ x0: panel[0] - 0.012, x1: panel[2] + 0.012, y0: panel[1] - 0.004, y1: panel[3] + 0.004 });
    // The border may be missed (a small window). Two or more of the strip's labels close together show where it is, so that
    // what is written under them (the name) is not read either.
    var labels = lines.filter(function (l) { return LABEL.test(l.t); });
    if (labels.length > 1) {
      var edge = function (f, pick) { return pick.apply(null, labels.map(f)); };
      var y0 = edge(function (l) { return l.y; }, Math.min), y1 = edge(function (l) { return l.y + l.h; }, Math.max);
      if (y1 - y0 < 0.1) rects.push({ x0: edge(function (l) { return l.x; }, Math.min) - 0.03, x1: edge(function (l) { return l.x + l.w; }, Math.max) + 0.03, y0: y0 - 0.003, y1: y1 + 0.012 });
    }
    return lines.filter(function (l) {
      return !OWN.test(l.t) && !rects.some(function (r) { return l.x < r.x1 && l.x + l.w > r.x0 && l.y < r.y1 && l.y + l.h > r.y0; });
    });
  }

  function cleanName(t) {
    var s = String(t).replace(/[^A-Za-z0-9\u00C0-\u024F♀♂.' -]+/g, ' ').replace(/\s+/g, ' ').trim();
    if ((s.match(/[A-Za-z\u00C0-\u024F]/g) || []).length < 2) return '';
    if (/\b(HP|CP\s*\d|kg|weight|height|health|combat power|stardust|candy|power up|evolve|swipe|reading|pokemon read)\b/i.test(s)) return '';
    return s;
  }

  function mid(l) { return l.y + l.h / 2; }

  // "CP" is small and its digits large: Vision may return them, or the last digit, as separate boxes, so the boxes of one row
  // are joined. A CP that ends where our floating window begins may be cut off by it: not read.
  // loose: something covers the "P" ("C 1768"). Only a centred line near the top; parse checks the number against the species.
  function readCp(seen, rects, loose) {
    var top = seen.filter(function (l) { return mid(l) < 0.3; }), best = 0;
    top.forEach(function (l) {
      var row = top.filter(function (o) { return Math.abs(mid(o) - mid(l)) < 0.015; }).sort(function (a, b) { return a.x - b.x; });
      var m = row.map(function (o) { return o.t; }).join('').replace(/\s+/g, '').match(loose ? /^\W*c[^\d]{0,2}(\d{2,5})\W*$/i : /^\W*cp(\d{2,5})\W*$/i);
      if (!m) return;
      var x0 = row[0].x, x1 = Math.max.apply(null, row.map(function (o) { return o.x + o.w; }));
      if (loose && (mid(l) > 0.2 || Math.abs((x0 + x1) / 2 - 0.5) > 0.15)) return;
      if (rects.some(function (r) { return mid(l) >= r.y0 && mid(l) <= r.y1 && x1 > r.x0 - 0.02 && x0 < r.x1 + 0.02; })) return;
      if (m && String(m[1]).length > String(best || '').length) best = Number(m[1]);
    });
    return best;
  }

  // The CP's digits when something covers one of them for good: "CP2" + "67", or "CP2 67", is "2?67", never 267. '?' stands for
  // the digits under the sprite, as many as the gap is wide. '' when nothing shows a gap.
  function readCpParts(seen, rects) {
    var top = seen.filter(function (l) { return mid(l) < 0.2; }), best = '';
    top.forEach(function (l) {
      var row = top.filter(function (o) { return Math.abs(mid(o) - mid(l)) < 0.015; }).sort(function (a, b) { return a.x - b.x; });
      var s = '', prev = null;
      row.forEach(function (o) {
        var t = String(o.t).trim().replace(/(\d)[^\d]+(?=\d)/g, '$1?');
        if (prev && /\d$/.test(s) && /^\d/.test(t)) {
          var gap = o.x - prev.x - prev.w, one = prev.w / Math.max(1, String(prev.t).length);
          if (gap > one * 0.5) s += new Array(Math.min(3, Math.max(1, Math.floor(gap / one))) + 1).join('?');
        }
        s += t; prev = o;
      });
      var m = s.replace(/\s+/g, '').match(/^[^A-Za-z0-9?]*c[^\d?]{0,2}(\d[\d?]*\d)[^A-Za-z0-9?]*$/i);
      if (!m || m[1].indexOf('?') < 0) return;
      var x0 = row[0].x, x1 = Math.max.apply(null, row.map(function (o) { return o.x + o.w; }));
      if (rects.some(function (r) { return mid(l) >= r.y0 && mid(l) <= r.y1 && x1 > r.x0 - 0.02 && x0 < r.x1 + 0.02; })) return;
      if (digits(m[1]).length > digits(best).length) best = m[1];
    });
    return best;
  }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }

  // The CPs that fit what the page shows (species and form, HP, Power Up stardust, flags, the digits seen, IVs when appraised):
  // the app's own rule (PokemonMechanics.cpCandidatesFor). null when it cannot be asked.
  function cpList(x, iv) {
    var m = mechanics, key = speciesKey(x.name || ''), all = data.species[key];
    if (!m || !m.cpCandidatesFor || !all || !x.hp) return null;
    var alt = (data.alt || {})[key], byType = x.types && (data.forms[key] || {})[x.types.toLowerCase().split(' / ').sort().join('/')];
    var bases = alt && x.form && alt.forms[x.form] ? [alt.forms[x.form]] : alt && byType === 'normal' ? [alt.base] : all;
    var obs = { hp: Number(String(x.hp).split('/').pop()), lucky: x.lucky === 'yes', shadow: x.shadow === 'yes', purified: x.purified === 'yes' };
    if (x.dust) obs.dust = Number(x.dust);
    if (iv) obs.ivs = iv;
    var seen = digits(x.cpSeen || x.badCp), pattern = x.cpSeen || '';
    var out = pattern ? m.cpCandidatesFor(bases, Object.assign({ pattern: pattern }, obs)).cps : [];
    // The width of the gap is a guess: else any CP that holds the digits seen, in their order.
    if (!out.length) out = m.cpCandidatesFor(bases, obs).cps.filter(function (c) { return !seen || (String(c).length > seen.length && cutOff(c, seen)); });
    return out;
  }
  // One candidate is filled in, marked as worked out; several are kept for the owner to pick. Never a guess as a fact.
  function solve(x) {
    var list = cpList(x);
    if (!list || (!x.cpSeen && (list.length > 24 || !list.length))) return;
    delete x.cpFrom; delete x.cpChoices;
    if (list.length === 1) { x.cp = list[0]; x.cpFrom = 'solved'; }
    else { x.cp = 0; x.cpChoices = list.length > 24 ? [] : list; }
    delete x.cpDoubt;
  }

  var MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?';
  // Four-digit years only: "12/21/20" is a date with its end covered.
  var DATE = new RegExp('(\\d{1,2}[\\/.\\-]\\d{1,2}[\\/.\\-]\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2} ' + MONTH + ' \\d{4}|' + MONTH + ' \\d{1,2},? \\d{4})', 'i');
  var upper = function (t) { return /[A-Z]{3}/.test(t) && t === t.toUpperCase(); };
  var HEAD = /\b(CAUGHT|HATCHED|TRADED|TRADE|RECEIVED|RAID|RESEARCH|EGG)\b/;

  // Headings seen with letters covered or misread on the owner's phone. Only ones that can mean a single thing: "IN THE" or
  // "AT A M" alone could be two, and stay as read.
  var HEADINGS = [
    [/^CAUGHT IN THE (?:V|W|WI|WIL|MILD)$/, 'CAUGHT IN THE WILD'],
    [/^CAUGHT AT A M ?(?:BA|B)?T?TLE$/, 'CAUGHT AT A MAX BATTLE'],
    [/^CAUGHT AT A MA [A-Z]?TLE$/, 'CAUGHT AT A MAX BATTLE'],   // the game's close button lies over "X BAT"
    [/^CAUGHT AT A RAIL$/, 'CAUGHT AT A RAID'],
    [/^CAUGHT THR[A-Z]* (?:[A-Z] )?P?[GS]?O PASS$/, 'CAUGHT THROUGH A GO PASS'],
    [/^CAUGHT AFTER (?:[A-Z]* )?[A-Z]*ING GRUNT$/, 'CAUGHT AFTER DEFEATING GRUNT'],
    [/^CAUGHT DURING F[A-Z]* ?RESEARCH$/, 'CAUGHT DURING FIELD RESEARCH'],
    [/^A MEGA RAID REMOTELY CAUG[A-Z ]*$/, 'REMOTELY CAUGHT AT A MEGA RAID'],
    [/^CAUGHT THROUG[A-Z]?$/, 'CAUGHT THROUGH A GO PASS'],
    // "TIMED" or "FIELD" lost: still a research catch.
    [/^CAUGHT DURIN[A-Z]* (?:(?:D|[^A-Z ]+) )?RESEARCH$/, 'CAUGHT DURING RESEARCH']
  ];
  function heading(t) { var known = HEADINGS.filter(function (h) { return h[0].test(t); })[0]; return known ? known[1] : t; }
  // A date the game could show: from 2016 on, with a day and a month that exist.
  function realDate(d) {
    var n = String(d).match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
    if (!n) return true;   // written with a month's name, or year first
    var a = Number(n[1]), b = Number(n[2]);
    return Number(n[3]) >= 2016 && a >= 1 && b >= 1 && Math.min(a, b) <= 12 && Math.max(a, b) <= 31;
  }
  // "1/27/2026" is "11/27/2026" with its start covered.
  function cutDate(a, b) { return !!a && !!b && a.length < b.length && b.slice(-a.length) === a; }
  // A place with its end or middle covered ("West Haven, C", "West Haven, States") is the one whole place of that town that
  // this scan has read. Two whole places for a town, or a state that does not agree, change nothing.
  var WHOLE = /^([^,]+), ([A-Z]{2}), United States$/;
  function mendPlaces() {
    var towns = {};
    reads.forEach(function (o) { var w = String(o.place || '').match(WHOLE); if (w) (towns[w[1]] = towns[w[1]] || {})[o.place] = w[2]; });
    reads.forEach(function (o) {
      var p = String(o.place || '');
      if (!p || WHOLE.test(p)) return;
      var cut = p.indexOf(', '), places = cut > 0 ? Object.keys(towns[p.slice(0, cut)] || {}) : [];
      if (places.length !== 1) return;
      var state = p.slice(cut + 2).match(/^([A-Z]{1,2})(?![A-Za-z])/);
      if (!state || towns[p.slice(0, cut)][places[0]].indexOf(state[1]) === 0) o.place = places[0];
    });
  }

  // A Gigantamax attack is fixed by the species: a name read under a cover ("G-Max Semor") is replaced by the right one.
  function mendMaxNames() {
    reads.forEach(function (o) { var right = data.gmax && data.gmax[speciesKey(o.name || '')]; if (right && /^G-/i.test(o.maxAttack || '')) o.maxAttack = right; });
  }

  // The caught boxes: a heading in capitals ("CAUGHT IN THE ...", hatched, received ...), a place and a date. A traded Pokemon
  // has two ("RECEIVED" and where it first came from); the first origin box is reported, and RECEIVED marks it traded - unless
  // the other says HATCHED: then RECEIVED was the egg (the owner's Sableye), and nothing was traded.
  function readCaught(seen) {
    var sorted = seen.slice().sort(function (a, b) { return a.y - b.y; });
    // A heading Vision returned in two pieces on one row is read left to right.
    for (var i = 0; i + 1 < sorted.length; i++) {
      var p = sorted[i], q = sorted[i + 1];
      if (Math.abs(mid(p) - mid(q)) >= 0.008 || !upper(p.t) || !upper(q.t) || !/CAUGHT|HATCHED|RECEIVED/.test(p.t + ' ' + q.t)) continue;
      var l = p.x < q.x ? p : q, r = l === p ? q : p;
      if (r.x - (l.x + l.w) < 0.2) sorted.splice(i--, 2, { t: l.t + ' ' + r.t, x: l.x, y: l.y, w: r.x + r.w - l.x, h: l.h });
    }
    var location = sorted.filter(function (l) { return /^\W*LOCATION\W*$/.test(l.t.trim()); })[0];
    var heads = [];
    sorted.forEach(function (l) {
      // "GYMS & RAIDS" is a tab, not a box. A heading half below the edge of the screen is misread ("RECEIVED" for "HATCHED").
      if (!upper(l.t) || !HEAD.test(l.t) || /GYMS/.test(l.t) || mid(l) > 0.975) return;
      var last = heads[heads.length - 1];
      if (!last || mid(l) - mid(last) >= 0.035) heads.push(l);
    });
    if (!heads.length) return null;
    var boxes = heads.map(function (head, i) {
      // A Shadow's icon beside the heading is read as a letter ("R CAUGHT AFTER DEFEATING GRUNT").
      var next = heads[i + 1], out = { caught: head.t.trim().replace(/^\S\s+(?=CAUGHT\b)/, ''), place: '', date: '' }, last = head, above = '', above2 = null, other = false;
      sorted.forEach(function (l) {
        var gap = mid(l) - mid(head), t = l.t.trim(), m;
        if (l === head || gap < -0.1 || gap > 0.2 || (location && mid(l) >= mid(location)) || (next && mid(l) >= mid(next))) return;
        // A date with a place above the heading is the end of the box above (RECEIVED, scrolled half away).
        if (gap <= 0) { if (i === 0 && (m = t.match(DATE))) above = m[1]; if (i === 0 && /[A-Za-z]{2},/.test(t)) other = true; return; }
        // Only a date right under this box's place (or its heading): with a line hidden, the next box's date is below.
        if ((m = t.match(DATE))) {
          // A date that starts to the right of the box's other lines has its first digit covered.
          var shifted = above2 && t === m[1] && Math.abs(above2.x - head.x) < 0.006 && l.x > head.x + 0.012 && l.x < head.x + 0.06;
          var clipped = masked.some(function (r) { return l.x < r.x1 && l.x + l.w > r.x0 && l.y < r.y1 + 0.008 && l.y + l.h > r.y0 - 0.008; });
          if (!out.date && !shifted && !clipped && realDate(m[1]) && mid(l) - mid(above2 || head) < (above2 ? 0.045 : 0.09)) out.date = m[1];
          t = t.replace(m[1], '').trim();
        }
        if (upper(t) && !out.place && mid(l) - mid(last) < 0.035) { out.caught += ' ' + t; last = l; }
        else if ((!above2 || mid(l) - mid(above2) < 0.04) && (/[A-Za-z\u00C0-\u024F]{2},/.test(t) || (out.place.slice(-1) === ',' && /[A-Za-z]{3}/.test(t)))) { out.place = (out.place + ' ' + t).trim(); above2 = l; }
        else if (above2 && !out.date && mid(l) - mid(above2) < 0.03 && /^[A-Z\u00C0-\u024F][A-Za-z\u00C0-\u024F .'-]+$/.test(t) && !upper(t)) { out.place += ' ' + t; above2 = l; }   // "…, United" / "States"
      });
      if (out.date && !out.place && !masked.some(function (r) { return r.y0 < head.y + 0.12 && r.y1 > head.y; })) out.placeless = 1;
      if (!out.date && heads.length === 1 && !other && realDate(above)) out.date = above;
      out.caught = heading(out.caught);
      // The end of a long line may be under one of the game's buttons. After a US state's two letters, "United" is "United States".
      out.place = out.place.replace(/(, [A-Z]{2})\. /, '$1, ').replace(/(, [A-Z]{2}, United)( St[a-z]{0,4})?$/, '$1 States');
      return out;
    });
    var traded = function (b) { return /\b(RECEIVED|TRADED|TRADE)\b/.test(b.caught); };
    var box = boxes.filter(function (b) { return !traded(b); })[0] || boxes[0];
    box.rank = traded(box) ? 1 : 2;
    // Traded takes both boxes: RECEIVED and where it first came from. RECEIVED alone may be an egg with HATCHED not seen yet.
    if (boxes.some(function (b) { return /\bRECEIVED\b|\bIN A TRADE\b/.test(b.caught); })) box.got = 'yes';
    if (box.got && box.rank === 2 && !hatched(box.caught)) box.traded = 'yes';
    return box;
  }

  // An origin box beats a RECEIVED box as a whole. The same box seen again only improves it, field by field: a heading or a
  // place cut off in one frame never replaces a longer one, and a date once read stays.
  function fuller(a, b) {
    a = String(a || ''); b = String(b || '');
    var cut = function (s) { return /,\s*$/.test(s); };
    if (a && b && cut(a) !== cut(b) && Math.abs(a.length - b.length) < 12) return cut(a) ? b : a;
    return b.length > a.length ? b : a;
  }
  function sameBox(a, b) { var x = String(a.caught || ''), y = String(b.caught || ''); return x.indexOf(y.slice(-12)) >= 0 || y.indexOf(x.slice(-12)) >= 0; }
  function hatched(heading) { return /\bHATCHED\b/.test(String(heading || '')); }
  // RECEIVED and HATCHED are often seen in different frames: once HATCHED is known, the RECEIVED seen earlier was the egg.
  function fillBox(to, from) {
    takeBox(to, from);
    if (to.tail && !to.date && to.place && town(to.tail.place) === town(to.place)) to.date = to.tail.date;
    if (to.got && to.rank === 2) to.traded = 'yes';
    if (hatched(to.caught)) delete to.traded;
  }
  // The town is enough to say it is the same place: the end of the line is often under a button.
  function town(place) { return String(place || '').split(/[,.]/)[0].trim().toLowerCase(); }
  function takeBox(to, from) {
    if (from.tail) to.tail = from.tail;
    ['traded', 'got'].forEach(function (f) { if (from[f]) to[f] = from[f]; });
    if (!from.caught) return;
    // A heading read without its place and date (half on screen) gives way to a box that has them.
    var bare = !to.place && !to.date && (from.place || from.date) && (from.rank || 0) >= (to.rank || 0);
    // The same heading cut short does not replace the whole one seen before.
    var whole = bare && to.caught && to.caught.length > from.caught.length && to.caught.slice(0, 12) === from.caught.slice(0, 12) ? to.caught : from.caught;
    // The same place with a date, after one without: a heading broken by a button must not shut the whole box out.
    var dated = !to.date && !!from.date && !!to.place && (from.rank || 0) === (to.rank || 0) && town(to.place) === town(from.place);
    if (dated) { to.caught = fuller(from.caught, to.caught); to.place = fuller(to.place, from.place); to.date = from.date; return; }
    if (!to.caught || bare || (from.rank || 0) > (to.rank || 0)) { to.caught = whole; to.place = from.place || ''; to.date = from.date || ''; to.rank = from.rank; return; }
    if ((from.rank || 0) === (to.rank || 0) && sameBox(to, from)) {
      to.caught = fuller(to.caught, from.caught);
      to.place = fuller(to.place, from.place);
      to.date = !to.date || cutDate(to.date, from.date || '') ? from.date || '' : to.date;
    }
  }

  // Move rows are written "Peck", "Hydro Pump" (a type label such as PSYCHIC is in capitals). Top to bottom.
  function readMoves(seen) {
    var out = { fast: '', charged: [] };
    seen.slice().sort(function (a, b) { return a.y - b.y; }).forEach(function (l) {
      if (l.x > 0.6 || !/[a-z]/.test(l.t) || /\b(G-)?Max\b/i.test(l.t)) return;   // "Max ..." names are Max Moves
      // Apex moves end in "+" or "++", which the tables spell "plus".
      var apex = (l.t.match(/[A-Za-z](\+{1,2})[\s\d.]*$/) || [])[1];
      var words = l.t.replace(/weather\s*bonus/i, '').replace(/[\s\d+.]+$/, '').replace(/^[^A-Za-z]+/, '').split(/\s+/);
      for (var i = 0; i < Math.min(2, words.length); i++) {   // the type icon may be read as a short first "word"
        if (i && words[0].length > 2) break;
        var name = words.slice(i).join(' ');
        var fast = !out.fast && moveName(data.fast, data.fastLoose, name);
        if (fast) { out.fast = fast; break; }
        var long = apex && name + (apex === '++' ? ' plus plus' : ' plus');
        var charged = moveName(data.charged, data.chargedLoose, long && data.charged[long.toLowerCase()] ? long : name);
        if (charged) { if (out.charged.indexOf(charged) < 0 && out.charged.length < 2) out.charged.push(charged); break; }
      }
    });
    return out;
  }

  // The words or phrases of a line with their own centre: Vision may return neighbouring tiles as one line.
  function pieces(l, re) {
    var out = [], m;
    while ((m = re.exec(l.t))) out.push({ t: m[0].trim(), cx: l.x + l.w * (m.index + m[0].trim().length / 2) / l.t.length, y: mid(l) });
    return out;
  }

  var MAX_ATTACKS = /^(Flare|Flutterby|Lightning|Strike|Knuckle|Phantasm|Hailstorm|Ooze|Geyser|Airstream|Starfall|Wyrmwind|Mindstorm|Rockfall|Quake|Darkness|Overgrowth|Steelspike)$/;
  // The Max Moves tiles: attack, guard and spirit side by side, each with its name (often on two lines) and "LEVEL n", "MAX" or "LOCKED".
  function readMax(seen) {
    var words = [], levels = [];
    seen.forEach(function (l) {
      words = words.concat(pieces(l, /(?:G-)?Max\b|[A-Za-z][A-Za-z']+/g));
      levels = levels.concat(pieces(l, /LEVEL\s*\d|LOCKED|\bMAX\b!?(?![ -]*[A-Za-z])/g));
    });
    var out = {}, raw = [];
    var isMax = function (o) { return /^(G-)?Max$/i.test(o.t); };
    var sameLine = function (o, w) { return Math.abs(o.y - w.y) < 0.008; };
    words.forEach(function (w) {
      if (!isMax(w) || w.t === 'MAX') return;
      // The rest of the name: words to the right on the same line, then the words on the line below ("G-Max Chi" / "Strike").
      var name = [], last = w;
      words.filter(function (o) { return sameLine(o, w) && o.cx > w.cx; }).sort(function (a, b) { return a.cx - b.cx; }).some(function (o) {
        if (isMax(o) || o.cx - last.cx > 0.14) return true;
        name.push(o); last = o;
        return false;
      });
      var centre = (w.cx + last.cx) / 2;
      words.filter(function (o) { return o.y - w.y > 0.008 && o.y - w.y < 0.035 && Math.abs(o.cx - centre) < 0.1 && !isMax(o) && /^[A-Z]/.test(o.t); })
        .sort(function (a, b) { return a.cx - b.cx; }).forEach(function (o) { name.push(o); });
      if (!name.length || /^(Moves?|BATTLE|Battle)$/.test(name[0].t)) return;
      var end = name[name.length - 1].t, cx = centre, best = null;
      levels.forEach(function (v) {
        var dx = Math.abs(v.cx - cx), dy = Math.abs(v.y - w.y);
        // The level is written above its tile: what is under the name is our own window's "MAX".
        if (v.y < w.y && dx < 0.14 && dy < 0.13 && (!best || dx + dy < best.d)) best = { v: v.t, d: dx + dy };
      });
      // A tile name may be cut short ("Max Sp" is Max Spirit): it is still not the attack. A plain "Max" name is taken as the
      // attack only when it is one of the game's.
      var field = /^Gu(a(rd?)?)?$/.test(end) ? 'guardLevel' : /^Sp(i(r(it?)?)?)?$/.test(end) ? 'spiritLevel' : 'maxAttackLevel';
      if (field === 'maxAttackLevel' && w.t === 'Max' && !(name.length === 1 && MAX_ATTACKS.test(end))) return;
      if (field === 'maxAttackLevel') out.maxAttack = [w].concat(name).map(function (o) { return o.t; }).join(' ');
      if (best) {
        out[field] = best.v === 'LOCKED' ? '0' : /^MAX/.test(best.v) ? '3' : best.v.replace(/\D/g, '');
        raw.push((field === 'maxAttackLevel' ? 'attack ' : field.replace('Level', ' ')) + best.v);
      }
    });
    if (raw.length) out.maxLevelText = raw.join('; ');
    return out;
  }

  // The types line ("POISON / GROUND"), and the size badge and record labels around weight and height.
  var TYPE = '(?:NORMAL|FIRE|WATER|GRASS|ELECTRIC|ICE|FIGHTING|POISON|GROUND|FLYING|PSYCHIC|BUG|ROCK|GHOST|DRAGON|DARK|STEEL|FAIRY)';
  var TYPES = new RegExp('^' + TYPE + '(?:\\s*/\\s*' + TYPE + ')?$');
  function readBody(seen, out, hpLine) {
    var measures = seen.filter(function (l) { return /\d\s*(kg|m)\b/i.test(l.t); }), records = [];
    seen.forEach(function (l) {
      var t = l.t.trim();
      if (hpLine && !out.types && mid(l) > mid(hpLine) && mid(l) - mid(hpLine) < 0.15 && TYPES.test(t)) out.types = t.replace(/\s*\/\s*/, ' / ');
      var rec = t.match(/\b(HEAVIEST|LIGHTEST|TALLEST|SHORTEST)\b/);
      if (rec && records.indexOf(rec[1]) < 0) records.push(rec[1]);
      // "XL" also ends a wrapped "... CANDY XL" label: a size badge sits beside the weight or height.
      if (/^(XXL|XL|XS|XXS)$/.test(t) && measures.some(function (o) { return Math.abs(mid(o) - mid(l)) < 0.045; }) &&
          !seen.some(function (o) { var gap = mid(l) - mid(o); return /candy/i.test(o.t) && gap > 0 && gap < 0.035; })) out.size = t;
    });
    if (records.length) out.record = records.sort().join(' ').toLowerCase();
  }

  // Only what the text says for certain; blank means not known. canEvolve is "no" only when the whole button area was in view
  // (POWER UP above it, a move row below it). Shiny, special background and costume cannot be read from text yet.
  function has(seen, re) { return seen.some(function (l) { return re.test(l.t.trim()); }); }
  function readFlags(seen, out) {
    var moves = [out.fast].concat(out.charged || []);
    if (has(seen, /^\W*evolve\b/i)) out.canEvolve = 'yes';
    else if (has(seen, /^\W*power\s*up\b/i) && out.fast) out.canEvolve = 'no';
    if (has(seen, /^\W*lucky(\s+pok[eé]mon)?\W*$/i)) out.lucky = 'yes';
    // Their place is at the left: text further right is the next card sliding in during a swipe.
    var left = seen.filter(function (l) { return l.x + l.w / 2 < 0.6; });
    if (has(left, /^\W*purify\b|\bshadow\s*bonus\b/i) || moves.indexOf('Frustration') >= 0) out.shadow = 'yes';
    if (has(seen, /^\W*power\s*up\b/i)) out.powerUp = true;
    if (moves.indexOf('Return') >= 0) out.purified = 'yes';
  }

  // The mega level is not text: a row of circles (red = reached) left of "Mega Evolve your Pokémon for bonus Candy ...".
  // Where to look, found from that text; TextReader.swift sends those pixels back as screen.circles. null when not on screen.
  function megaRegion(lines) {
    var found = lines.map(function (l) { return { t: latin(l.t), x: l.x, y: l.y, w: l.w, h: l.h }; }).filter(function (l) {
      return /evolve your|your\s*pok|bonus\s*candy|and boosted/i.test(l.t);
    });
    if (!found.length) return null;
    var first = found.filter(function (l) { return /evolve|your/i.test(l.t); })[0];
    var y = first ? mid(first) + 0.009 : mid(found[0]) - 0.0095;
    var x1 = Math.min(0.42, Math.min.apply(null, found.map(function (l) { return l.x; })) - 0.012);
    return x1 < 0.25 ? null : onScreen([0.075, y - 0.016, x1, y + 0.016]);
  }

  // A region [x0, y0, x1, y1] for the app to sample: cut to the screen, and null when nothing of it is left or a number is
  // not one (a region found from text at the edge of the screen must never reach outside the picture).
  function onScreen(region) {
    if (!region.every(isFinite)) return null;
    var r = region.map(function (v) { return Math.min(1, Math.max(0, v)); });
    return r[2] > r[0] && r[3] > r[1] ? r : null;
  }

  // px: RGB of a 200 x 24 grid over the region, row by row. Columns of one circle's colour make a run as wide as a circle.
  // -> {level, total} as seen, or null when it is not a row of at least two evenly spaced circles.
  function megaCircles(px, region) {
    var cols = 200, rows = 24, runs = [], run = null;
    for (var x = 0; x <= cols; x++) {
      var ink = 0, tint = 0, pink = 0;   // ink: anything darker than the pale page and the white sign
      for (var y = 0; x < cols && y < rows; y++) {
        var i = (y * cols + x) * 3, hi = Math.max(px[i], px[i + 1], px[i + 2]), lo = Math.min(px[i], px[i + 1], px[i + 2]);
        if (lo >= 232 || px[i + 2] - px[i] > 30) continue;   // blue or teal is a floating button, not a circle
        ink++; tint += hi - lo;
        if (px[i] >= px[i + 2]) pink += px[i] - px[i + 1];
      }
      if (ink >= rows * 0.2) { run = run || { from: x, to: x, ink: 0, tint: 0, pink: 0 }; run.to = x; run.ink += ink; run.tint += tint; run.pink += pink; }
      else if (run && (x - run.to > 3 || x === cols)) { runs.push(run); run = null; }   // the white sign may thin a column or two
    }
    if (run) runs.push(run);
    var width = (region[2] - region[0]) / cols;
    // For the log: where it looked, each blob's place, red and tint, and the strongest colour anywhere in the region.
    var strong = 0, colour = '';
    for (var p = 0; p + 2 < px.length; p += 3) {
      var spread = Math.max(px[p], px[p + 1], px[p + 2]) - Math.min(px[p], px[p + 1], px[p + 2]);
      if (spread > strong) { strong = spread; colour = px[p] + ',' + px[p + 1] + ',' + px[p + 2]; }
    }
    var measured = runs.map(function (r) { return r.from + '-' + r.to + ':' + Math.round(r.pink / r.ink) + '/' + Math.round(r.tint / r.ink); }).join(' ') +
      '; most colour ' + colour + '; region ' + region.map(function (v) { return v.toFixed(3); }).join(',');
    var circles = runs.filter(function (r) { var w = (r.to - r.from + 1) * width; return w >= 0.035 && w <= 0.07; });
    if (circles.length < 2 || circles.length !== runs.filter(function (r) { return r.to - r.from > 3; }).length) return null;
    var steps = circles.slice(1).map(function (c, i) { return (c.from + c.to - circles[i].from - circles[i].to) / 2; });
    if (Math.max.apply(null, steps) - Math.min.apply(null, steps) > 4) return null;
    // Each circle is clearly red or clearly grey (also when drawn faded); anything in between and the level is not known.
    var level = 0;
    if (circles.some(function (c) { var pink = c.pink / c.ink; if (pink > 25) { level++; return false; } return c.tint / c.ink > 14; })) return null;
    return { level: level, total: circles.length, measured: measured };
  }

  // Candy, candy XL and mega energy: the number written just above its label ("SWABLU CANDY", "... CANDY XL", "... MEGA ENERGY").
  // A species with two Mega forms has two mega labels side by side, each with its own name and number.
  function readCounts(seen, out) {
    var below = function (l, re) {   // the second line of a label that wraps
      return seen.some(function (o) { var gap = mid(o) - mid(l); return gap > 0 && gap < 0.03 && Math.abs(o.x + o.w / 2 - l.x - l.w / 2) < 0.12 && re.test(o.t.trim()); });
    };
    var number = function (l) {
      var best = null;
      seen.forEach(function (o) {
        var gap = mid(l) - mid(o), dx = Math.abs(o.x + o.w / 2 - l.x - l.w / 2), m = o.t.trim().match(/^\D{0,2}?(\d[\d,]*)$/);
        if (!m || gap < 0.008 || gap > 0.06 || dx > 0.13) return;
        if (!best || gap + dx < best.d) best = { d: gap + dx, n: m[1].replace(/,/g, '') };
      });
      return best ? best.n : '';
    };
    var mega = [];
    seen.forEach(function (l) {
      var t = l.t.trim(), field = '';
      if (/\bcandy\b/i.test(t) && !/\bbonus\b|boosted/i.test(t)) field = /(^|\s)[X\u0425]L(\s|$)/i.test(t) || below(l, /^[X\u0425]L$/i) ? 'candyXL' : 'candy';
      else if (/mega\s*energy|^energy$/i.test(t)) field = 'mega';
      if (!field) return;
      var n = number(l);
      if (field === 'mega') {
        var name = t.replace(/\s*(mega\s*)?energy.*$/i, '').replace(/\s*mega$/i, '').trim().toUpperCase();
        if (!name) {   // a wrapped label: "GLALIE MEGA" above "ENERGY"
          var up = seen.filter(function (o) { var gap = mid(l) - mid(o); return gap > 0 && gap < 0.03 && Math.abs(o.x + o.w / 2 - l.x - l.w / 2) < 0.12 && upper(o.t.trim()) && !/\d/.test(o.t); })[0];
          if (up) { name = up.t.replace(/\s*mega\s*$/i, '').trim().toUpperCase(); n = number(up) || n; }
        }
        // Every mega label names its species: without the name the number cannot be told apart, so it is left unknown.
        if (name && name !== 'MEGA') mega.push({ name: name, n: n });
      } else if (n && out[field] === undefined) out[field] = n;
    });
    if (mega.length) out.mega = mega.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
  }

  // The stardust cost on the POWER UP button (it bounds the level): the first number on the button's row, right of its words.
  function readDust(seen) {
    var b = seen.filter(function (l) { return /^\W*power\s*up\b/i.test(l.t.trim()); })[0];
    if (!b) return '';
    var num = /(?:^|\s)(\d{1,2}[,.]\d{3}|\d{3,5})(?!\S)/;
    var row = seen.filter(function (l) { return l !== b && Math.abs(mid(l) - mid(b)) < 0.015 && l.x >= b.x + b.w - 0.03; }).sort(function (x, y) { return x.x - y.x; });
    var m = [{ t: b.t.replace(/^\W*power\s*up/i, '') }].concat(row).map(function (l) { return l.t.match(num); }).filter(Boolean)[0];
    var n = m ? Number(m[1].replace(/[,.]/, '')) : 0;
    return n >= 100 && n <= 20000 ? String(n) : '';
  }

  // "FROSLASS 30; GLALIE 50"; a label without a number is left with "?", one label without a name is its number alone.
  function megaText(list) {
    return (list || []).map(function (e) { return e.name ? e.name + ' ' + (e.n || '?') : e.n; }).filter(Boolean).join('; ');
  }
  function fillMega(to, from) {
    (from.mega || []).forEach(function (e) {
      to.mega = to.mega || [];
      // A label cut off at an edge ("LALIE") is part of the whole one, not a third form: the longer name stands.
      var had = to.mega.filter(function (o) { return o.name.indexOf(e.name) >= 0 || e.name.indexOf(o.name) >= 0; })[0];
      if (!had) to.mega.push({ name: e.name, n: e.n });
      else if (e.name.length > had.name.length) { had.name = e.name; had.n = e.n || had.n; }
      else if (e.name === had.name && e.n.length > had.n.length) had.n = e.n;
    });
    if (to.mega) to.mega.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    if (to.mega) to.megaEnergy = megaText(to.mega);
  }

  // One frame -> the fields that are visible: name, cp, hp, weight, height, candyName, candy, candyXL, megaEnergy, fast, charged,
  // attackEnd, caught, place, date.
  function parse(lines, width, height, screen) {
    var out = {}, hpLine = null, m, rects = [];
    masked = rects;
    lines = lines.map(function (l) { return { t: latin(l.t), x: l.x, y: l.y, w: l.w, h: l.h }; });
    var seen = mask(lines, screen && screen.panel, rects).filter(function (l) { return mid(l) >= TOP; });
    seen.forEach(function (l) {
      var t = String(l.t).trim();
      // A hurt Pokemon shows "158 / 183 HP": it is told by its max HP.
      if (!out.hp && (m = t.match(/(\d{1,3})\s*\/\s*(\d{1,3})\s*HP\b/i))) { out.hp = m[2] + ' / ' + m[2]; hpLine = l; }
      if (!out.weight && (m = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i))) out.weight = m[1].replace(',', '.') + 'kg';
      if (!out.height && (m = t.match(/(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*m\b/i))) out.height = m[1].replace(',', '.') + 'm';
      // The label under a candy count is in capitals and names a species. "bonus Candy and boosted CP" is not one.
      if (!out.candyName && (m = t.match(/([A-Za-z][A-Za-z.'♀♂-]+)\s+CANDY\b/i)) && !/^bonus$/i.test(m[1]) &&
        (!Object.keys(data.species).length || known(m[1]) || known(t.slice(0, m.index) + m[1]))) out.candyName = m[1].toUpperCase();
      if (/\bnew\s*attack\b/i.test(t)) out.attackEnd = true;
    });
    if (hpLine) {   // the name is the centred line just above the HP bar; without HP there is no name
      var best = null;
      seen.forEach(function (l) {
        var gap = mid(hpLine) - mid(l);
        if (gap < 0.012 || gap > 0.1 || Math.abs(l.x + l.w / 2 - 0.5) > 0.2 || /^\W*lucky\s+pok[eé]mon\W*$/i.test(l.t) || !cleanName(l.t)) return;
        if (!best || gap < best.gap) best = { gap: gap, name: cleanName(l.t) };
      });
      if (best) out.name = best.name;
    }
    readCounts(seen, out);
    var dust = readDust(seen);
    if (dust) out.dust = dust;
    var hidden = readCpParts(seen, rects);
    var cp = hidden ? 0 : readCp(seen, rects);
    if (hidden && out.name && out.hp) out.cpSeen = hidden;
    // An impossible CP (cut off by a window, misread) is not a CP.
    if (cp && out.name && possibleCp(out.name, Number(out.hp.split('/')[1]), cp) === false) out.badCp = cp;
    else if (cp) out.cp = cp;
    else if (!hidden && out.name && (cp = readCp(seen, rects, true)) && possibleCp(out.name, Number(out.hp.split('/')[1]), cp) === true) out.cp = cp;
    var moves = readMoves(seen.filter(function (l) { return !hpLine || mid(l) > mid(hpLine); }));
    if (moves.fast) out.fast = moves.fast;
    if (moves.charged.length) out.charged = moves.charged;
    var max = readMax(seen);
    Object.keys(max).forEach(function (f) { out[f] = max[f]; });
    readFlags(seen, out);
    readBody(seen, out, hpLine);
    // "EVENT" on its own line, the event's name below it (in the caught box).
    var label = seen.filter(function (l) { return /^\W*EVENT\W*$/.test(l.t.trim()); })[0];
    if (label) {
      var name = seen.filter(function (l) { var gap = mid(l) - mid(label); return gap > 0.008 && gap < 0.045 && /[A-Za-z]{3}/.test(l.t); }).sort(function (a, b) { return a.y - b.y; })[0];
      if (name) out.event = name.t.trim().replace(/(Community )Da[vu]\b/i, '$1Day');
    }
    var region = screen && screen.circles && megaRegion(lines);
    if (region && !rects.some(function (r) { return r.x0 < region[2] && r.x1 > region[0] && r.y0 < region[3] && r.y1 > region[1]; })) {
      var circles = megaCircles(screen.circles, region);
      if (circles) { out.megaLevel = circles.level + '/' + circles.total; megaSeen = 'mega circles ' + out.megaLevel + ' (red/tint ' + circles.measured + ')'; }
    }
    // A location card is the only sign of a special background that is text: a guess for the owner to confirm, never a fact.
    if (has(seen, /^\W*LOCATION\W*$/)) out.locationCard = 'yes';
    var forms = out.name && out.types && data.forms[speciesKey(out.name)];
    var form = forms && forms[out.types.toLowerCase().split(' / ').sort().join('/')];
    if (form && form !== 'normal') out.form = form;
    // Same types, other stats (Armored Mewtwo): when the usual stats cannot give this CP and HP and exactly one form can.
    var alt = !form && out.cp && out.hp && (data.alt || {})[speciesKey(out.name || '')];
    if (alt && data.cpm.length) {
      var maxHp = Number(out.hp.split('/')[1]);
      var fit = canBe([alt.base], maxHp, out.cp) ? [] : Object.keys(alt.forms).filter(function (k) { return canBe([alt.forms[k]], maxHp, out.cp); });
      if (fit.length === 1) out.form = fit[0];
    }
    // A filled (gold) favourite star, measured by TextReader.swift: only on the top of the page, not under our window, and
    // only when the gold is a shape inside the rectangle, not a gold background. No gold says nothing.
    var starHidden = rects.some(function (r) { return r.x0 < STAR.x1 && r.x1 > STAR.x0 && r.y0 < STAR.y1 && r.y1 > STAR.y0; });
    if (screen && out.name && out.hp && !starHidden && screen.gold > 0.06 && screen.gold < 0.5 && screen.around < 0.03) out.favorite = 'yes';
    var badge = seen.filter(function (l) { return /^\W*(dynamax|gigantamax)\W*$/i.test(l.t); })[0];
    if (badge) out.dmax = badge.t.replace(/[^A-Za-z]/g, '').toLowerCase();
    else if (max.maxAttack) out.dmax = /^G-/i.test(max.maxAttack) ? 'gigantamax' : 'dynamax';
    // The badge sits between the weight and the candy counts and pushes them apart (0.18 of the screen; 0.12 without it):
    // both in one picture, close together and nothing over the space between, say there is none.
    var kgLine = seen.filter(function (l) { return /\d\s*kg\b/i.test(l.t); })[0], candyLine = seen.filter(function (l) { return /[A-Za-z]\s+CANDY\b/.test(l.t) && !/bonus/i.test(l.t); })[0];
    if (!out.dmax && kgLine && candyLine) {
      var apart = mid(candyLine) - mid(kgLine);
      if (apart > 0.09 && apart < 0.145 && !rects.some(function (r) { return r.y0 < mid(candyLine) && r.y1 > mid(kgLine) && r.x0 < 0.65 && r.x1 > 0.35; })) out.noDmax = 'yes';
    }
    if (max.maxAttack || max.guardLevel || max.spiritLevel) out.attackEnd = true;   // the tiles are below the moves
    var caught = readCaught(seen);
    if (!caught) {
      // The end of a box whose heading is hidden: its place with its date right under it. Kept for the box with that place.
      var placeLine = seen.filter(function (l) { return /[A-Za-z]{2},/.test(l.t) && !DATE.test(l.t); })[0];
      var dateLine = placeLine && seen.filter(function (l) { var gap = mid(l) - mid(placeLine); return gap > 0 && gap < 0.04 && DATE.test(l.t); })[0];
      if (dateLine) out.tail = { place: placeLine.t, date: dateLine.t.match(DATE)[1] };
    } else {
      out.attackEnd = true;   // the box is below the moves
      Object.keys(caught).forEach(function (f) { if (caught[f]) out[f] = caught[f]; });
    }
    return out;
  }

  // The appraisal: three bars (Attack, Defense, HP) below their names at the left, each 15 steps in three segments of 5.
  // Where their pixels are, found from those names; TextReader.swift sends them back as screen.bars. null when not on screen.
  function barRegions(lines) {
    var at = {};
    lines.forEach(function (l) {
      var m = latin(l.t).match(/^\W{0,2}(attack|defense|hp)\W{0,2}$/i);
      if (m && l.x < 0.25) (at[m[1].toLowerCase()] = at[m[1].toLowerCase()] || []).push(l);
    });
    var near = function (from, list) { return (list || []).filter(function (l) { var gap = mid(l) - mid(from); return gap > 0.03 && gap < 0.055; })[0]; };
    var found = null;
    (at.attack || []).forEach(function (a) { var d = near(a, at.defense), h = d && near(d, at.hp); if (h) found = [a, d, h]; });
    var regions = found && found.map(function (l) { return onScreen([0.09, mid(l) + 0.0095, 0.5, mid(l) + 0.0277]); });
    return regions && regions.every(Boolean) ? regions : null;
  }

  // px: RGB of a 200 x 24 grid over one bar's region. -> {iv, sure}, or null when three segments are not there. The fill is
  // warm (orange, or red for a full bar), the empty groove grey, the card around them white.
  function measureBar(px) {
    var cols = 200, rows = 24, runs = [], run = null, gb = 0, warm = 0;
    for (var x = 0; x <= cols; x++) {
      var fill = 0, track = 0;
      for (var y = 0; x < cols && y < rows; y++) {
        var i = (y * cols + x) * 3, r = px[i], g = px[i + 1], b = px[i + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
        if (r > g + 60 && b > g + 60) continue;   // our window's magenta border
        if (hi - lo > 45 && r === hi) { fill++; warm++; gb += g - b; }
        else if (hi - lo <= 14 && hi >= 195 && hi <= 238) track++;
      }
      if (fill + track >= 5) { run = run || { width: 0, filled: 0 }; run.width++; if (fill > track) run.filled++; }
      else if (run) { runs.push(run); run = null; }
    }
    runs = runs.filter(function (r) { return r.width > 12; });
    var widths = runs.map(function (r) { return r.width; });
    if (runs.length !== 3 || Math.max.apply(null, widths) - Math.min.apply(null, widths) > 7) return null;
    var steps = runs.reduce(function (n, r) { return n + 5 * r.filled / r.width; }, 0), iv = Math.round(steps);
    // A full bar is red and only a full bar: the colour and the length must agree.
    var red = warm > 0 && gb / warm < 28;
    return { iv: iv, sure: Math.abs(steps - iv) <= 0.3 && red === (iv === 15) };
  }

  // Do these IVs give this CP and HP at some level? null when the species is not known (a nickname): the app checks its row.
  function fits(name, maxHp, cp, iv) {
    var forms = data.species[speciesKey(name)];
    if (!forms || !data.cpm.length) return null;
    return forms.some(function (f) {
      return data.cpm.some(function (m) {
        return Math.max(10, Math.floor((f[2] + iv[2]) * m)) === maxHp &&
          Math.max(10, Math.floor((f[0] + iv[0]) * Math.sqrt(f[1] + iv[1]) * Math.sqrt(f[2] + iv[2]) * m * m / 10)) === cp;
      });
    });
  }

  // One frame of the appraisal screen. An appraisal is taken once two frames in a row agree (the bars fill up first) and
  // the formulas allow it.
  function feedIv(lines, width, height, screen) {
    var r = parse(lines, width, height, screen), rects = masked;
    var isPage = keepMode && !lines.some(function (l) { return /^\W*(attack|defense)\W*$/i.test(l.t); });
    if (keepMode) { var was = onPage; onPage = null; if (isPage) { ownPage(r, screen, rects); if (!onPage && was) scrolled(was, r); } }
    var regions = screen && screen.bars && barRegions(lines);
    var bars = regions && regions.map(function (g, i) {
      // Only what covers the bar itself: the region reaches below it, and the mask around our window is generous (the
      // owner's window at the bottom hid all three by 0.004 of the screen).
      var cy = (g[1] + g[3]) / 2, hidden = rects.some(function (o) { return o.x0 < g[2] && o.x1 > g[0] && o.y0 < cy + 0.004 && o.y1 > cy - 0.004; });
      return hidden ? null : measureBar(screen.bars[i]);
    });
    var now = { name: r.name || '', cp: r.cp || 0, hp: r.hp ? Number(r.hp.split('/')[1]) : 0 };
    if (!now.name && !now.cp && !now.hp) return;   // a transition: keep what is shown
    // The badge covers the start of a weight that stands further right than usual: only a whole one is taken.
    var kg = lines.filter(function (l) { return l.x < 0.215 && /^\s*\d+[.,]\d+\s*kg\b/i.test(l.t); })[0];
    var weight = kg ? kg.t.replace(',', '.').match(/\d+\.\d+/)[0] + 'kg' : '';
    // CP, name or HP under our window after they were read: kept, but only while the weight says it is the same Pokemon.
    if (weight && weight === seenIv.weight && ['name', 'cp', 'hp'].every(function (f) { return !now[f] || now[f] === seenIv[f]; })) {
      now = { name: now.name || seenIv.name, cp: now.cp || seenIv.cp, hp: now.hp || seenIv.hp };
    }
    var same = now.name === seenIv.name && now.cp === seenIv.cp && now.hp === seenIv.hp;
    if (!same) {
      // Left without its IVs after it was on screen for a while: the "missed" sound.
      if (seenIv.name && seenIv.hp && seenIv.frames > 2 && !seenIv.id && (now.name !== seenIv.name || now.hp !== seenIv.hp)) missed = true;
      seenIv = { name: now.name, cp: now.cp, hp: now.hp, count: 0 };
    }
    if (r.cpSeen && digits(r.cpSeen).length >= digits(seenIv.cpSeen).length) seenIv.cpSeen = r.cpSeen;
    seenIv.frames = (seenIv.frames || 0) + 1;
    if (weight) seenIv.weight = weight;
    // The speech bubble: "This X was caught on 12/23/2026 around West Haven, CT, United States. It is ..."
    var talk = lines.filter(function (l) { return mid(l) > 0.6 && !/^\W*(attack|defense|hp)\W*$/i.test(l.t); }).sort(function (a, b) { return a.y - b.y; })
      .map(function (l) { return latin(l.t).trim(); }).join(' ');
    var when = talk.match(/\bon (\d{1,2}\/\d{1,2}\/\d{4})/), where = talk.match(/\baround (.+?)\.(\s|$)/);
    if (when) seenIv.date = when[1];
    if (where) seenIv.place = where[1];
    var iv = bars && bars.every(Boolean) ? bars.map(function (b) { return b.iv; }) : null;
    seenIv.iv = iv;
    if (!iv || !now.name || !(now.cp || seenIv.cpSeen) || !now.hp) { seenIv.count = 0; return; }
    // A hidden CP: the IVs narrow it further. One CP left is used; several stay open for the app to settle.
    var choices = null, cpFrom = '';
    if (!now.cp) {
      var page = signs[pageKey(now.name, 0, now.hp)] || {};
      var list = cpList({ name: now.name, hp: now.hp, cpSeen: seenIv.cpSeen, dust: page.dust, lucky: page.lucky, shadow: page.shadow, purified: page.purified, form: page.form }, iv) || [];
      if (list.length === 1) { now = { name: now.name, cp: list[0], hp: now.hp }; cpFrom = 'solved'; }
      else choices = list.length > 24 ? [] : list;
    }
    var sure = bars.every(function (b) { return b.sure; }), sig = iv.join('/') + (sure ? '' : '?');
    seenIv.count = sig === seenIv.sig ? seenIv.count + 1 : 1;
    seenIv.sig = sig;
    seenIv.fits = choices ? null : fits(now.name, now.hp, now.cp, iv);
    var had = (keepMode ? keeps : ivs).filter(function (o) {
      return o.name === now.name && o.cp === now.cp && o.hp === now.hp && compatible(o.weight, seenIv.weight) && compatible(o.date, seenIv.date);
    })[0];
    if (had) { had.weight = had.weight || seenIv.weight || ''; had.date = had.date || seenIv.date || ''; had.place = had.place || seenIv.place || ''; seenIv.id = had.id; }
    if (seenIv.count < 2) return;
    // Two steps: no verdict until the Pokemon's own page has been read.
    seenIv.noPage = keepMode && data.keep.twoStep && !signs[pageKey(now.name, now.cp, now.hp)] && !signs[pageKey(now.name, 0, now.hp)];
    if (seenIv.noPage) return;
    // Impossible IVs are never applied; bars in doubt go to the app's pick list.
    if (seenIv.fits === false && sure && !keepMode) { debug.push('appraisal does not fit: ' + now.name + ' CP ' + now.cp + ' HP ' + now.hp + ' ' + iv.join('/')); return; }
    if (had && had.sure && (!sure || had.iv.join() === iv.join())) { if (keepMode) judge(had); return; }
    var list = keepMode ? keeps : ivs;
    if (!had) { had = { id: 'iv-' + Date.now().toString(36) + '-' + list.length, name: now.name, cp: now.cp, hp: now.hp, weight: seenIv.weight || '', date: seenIv.date || '', place: seenIv.place || '' }; list.push(had); }
    had.iv = iv; had.sure = sure; seenIv.id = had.id;
    if (choices) had.cpChoices = choices;
    if (cpFrom) had.cpFrom = cpFrom;
    if (keepMode) judge(had);
    if (!had.weight) note('no weight for ' + now.name + ' ' + now.cp, lines, 0.5, 0.66);
    debug.push('iv: ' + [now.name, now.cp, now.hp, had.weight, had.date, iv.join('/'), sure ? 'sure' : 'unsure'].join(','));
  }
  // ---- Keep or transfer ----
  // The verdict is made here, while the app is in the background. The IV bar, the species that can be reached and the
  // roster's best copies come from the web app (setData); the ranks come from the app's own pokemon-mechanics.js.
  // The app's own Clean up answers, "name|cp|hp|a/d/s" -> [word, why], under the reader's spelling of the name.
  function bySpecies(o) {
    var out = {};
    Object.keys(o || {}).forEach(function (n) { var at = n.indexOf('|'); out[speciesKey(n.slice(0, at)) + n.slice(at)] = o[n]; });
    return out;
  }
  function keepData(k) {
    k = k || {};
    var keyed = function (o) { var out = {}; Object.keys(o || {}).forEach(function (n) { out[speciesKey(n)] = o[n]; }); return out; };
    return { shiny: k.shiny || [], line: k.line || 43, raid: keyed(k.raid), masterShadow: keyed(k.masterShadow), sizes: k.sizes || 'extreme', twoStep: !!k.twoStep, verdicts: bySpecies(k.verdicts), evolves: keyed(k.evolves), best: keyed(k.best), unrated: keyed(k.unrated), special: keyed(k.special),
      little: keyed(k.little), master: keyed(k.master), elite: keyed(k.elite), holds: keyed(k.holds), mega: keyed(k.mega), mine: keyed(k.mine), final: !!k.final, cps: keyed(k.cps), formOf: k.formOf || {} };
  }
  // What the Pokemon's own page shows that its appraisal does not: flags, sparkles, size, moves. Kept by name, CP and HP;
  // another weight under the same three is another Pokemon.
  function pageKey(name, cp, hp) { return [name, cp, hp].join('|'); }
  // The same page scrolled down to its moves: the name, CP and HP are off the screen, so what shows belongs to it.
  function scrolled(k, r) {
    if (r.name && r.name !== k.split('|')[0]) return;
    var s = signs[k] = signs[k] || {};
    onPage = k;
    if (r.fast) s.fast = r.fast;
    if (r.attackEnd) s.attackEnd = r.attackEnd;
    (r.charged || []).forEach(function (m) { s.charged = s.charged || []; if (s.charged.indexOf(m) < 0 && s.charged.length < 2) s.charged.push(m); });
  }
  function ownPage(r, screen, rects) {
    if (!r.name || !(r.cp || r.cpSeen) || !r.hp || (screen && screen.bars)) return;
    var k = pageKey(r.name, r.cp || 0, Number(String(r.hp).split('/').pop())), s = signs[k] || {};
    if (r.weight && s.weight && r.weight !== s.weight) s = {};
    signs[k] = s;
    onPage = k;
    ['lucky', 'shadow', 'locationCard', 'event', 'favorite', 'purified', 'dmax', 'weight', 'height', 'size', 'form', 'fast', 'attackEnd', 'dust'].forEach(function (f) { if (r[f]) s[f] = r[f]; });
    (r.charged || []).forEach(function (m) { s.charged = s.charged || []; if (s.charged.indexOf(m) < 0 && s.charged.length < 2) s.charged.push(m); });
    if (screen && screen.sky) twinkle(s, sparkles(screen.sky, rects), r.name + ' ' + r.cp);
  }
  // XXS, XS, XL, XXL or 'M' from the height as the app reads it, the badge on the page otherwise; '' when not known.
  function sizeClass(name, s) {
    var M = mechanics, z = s.height && M && M.sizeInfoFor && M.sizeInfoFor(M.resolveDexByName(name), s.form || '', parseFloat(s.height));
    if (z && z.valid) return /^(XXS|XXL)$/.test(z.alt || '') ? z.alt : z.cls !== 'M' ? z.cls : s.size || 'M';
    return s.size || '';
  }
  // The stats and level that give exactly this CP and HP with these IVs.
  function levelsFor(o) {
    var out = [];
    (data.species[speciesKey(o.name)] || []).forEach(function (f) {
      data.cpm.forEach(function (m) {
        if (Math.max(10, Math.floor((f[2] + o.iv[2]) * m)) === o.hp && cpWith(f, o.iv, m) === o.cp) out.push({ base: f, cpm: m });
      });
    });
    return out;
  }
  function cpWith(f, iv, m) { return Math.max(10, Math.floor((f[0] + iv[0]) * Math.sqrt(f[1] + iv[1]) * Math.sqrt(f[2] + iv[2]) * m * m / 10)); }
  // The keep tests the app uses too (pokemon-mechanics.js, ScoutKeep), with what this reader knows about the species.
  // How many of the owner's copies, saved or appraised earlier today, rank as well as this one as that species in that league.
  // Ranks already worked out: one Community Day species is ranked hundreds of times over.
  var ranks = {};
  function rankIn(base, iv, lk, shadow) {
    var key = base.join('/') + '|' + iv.join('/') + '|' + lk + (shadow ? '|s' : '');
    if (ranks[key] === undefined) { var st = lk === 'master' ? null : mechanics.spreadStanding(base, iv, lk, shadow); ranks[key] = lk === 'master' ? iv[0] + iv[1] + iv[2] : st ? st.rank : -1; }
    return ranks[key];
  }
  // later: copies appraised after this one count too, and only when strictly better, so two equal catches do not both go.
  function asGood(o, lk, name, base, rank, shadow, later) {
    var rows = ((data.keep.mine || {})[speciesKey(name)] || {})[base.join('/') + '|' + (shadow ? 1 : 0)] || [];
    var M = mechanics, own = speciesKey(o.name), ivs = o.iv.join('/'), same = function (r, cp, iv) { return r[0] === cp && r[1] === iv && speciesKey(r[2]) === own; };
    var rates = function (iv) {
      if (lk === 'master') return iv[0] + iv[1] + iv[2] >= rank;
      var st = M.spreadStanding(base, iv, lk, shadow);
      return !!st && st.rank >= rank - 0.001;
    };
    var n = 0, saved = false;
    rows.forEach(function (r) {
      var iv = r[1].split('/').map(Number);
      if (lk !== 'master' && cpWith(base, iv, r[3]) > M.LEAGUE_CAPS[lk]) return;   // powered past this league
      if (!rates(iv)) return;
      if (!saved && same(r, o.cp, ivs)) saved = true; else n++;   // it is saved already: not its own rival
    });
    var at = keeps.indexOf(o);
    (later ? keeps : keeps.slice(0, at)).forEach(function (e, i) {
      if (i === at || speciesKey(e.name) !== own || !e.sure || rows.some(function (r) { return same(r, e.cp, e.iv.join('/')); })) return;
      if (i > at ? rankIn(base, e.iv, lk, shadow) > rank + 0.001 : rates(e.iv)) n++;
    });
    return n;
  }
  function keepTests(o, fit, shadow, mineOk) {
    var own = speciesKey(o.name);
    return shared.tests({ name: o.name, iv: o.iv, shadow: shadow, fits: fit, evolves: data.keep.evolves[own] || [], little: !!data.keep.little[own], line: data.keep.line, own: mineOk,
      bases: function (name) { return data.species[speciesKey(name)] || []; },
      plays: function (name, sh) { var t = mechanics.pvpTierFor(name, sh, 'master'); return !!(sh ? data.keep.masterShadow : data.keep.master)[speciesKey(name)] || !!t && mechanics.TIER_RANK[t.tier] <= 2; } });
  }
  // A league rank of 96% or better (the app keeps those), in a league its CP is still under.
  function rank96(o, fit, shadow, mineOk) {
    var M = mechanics, own = speciesKey(o.name), evo = data.keep.evolves[own] || [], found = '';
    [o.name].concat(evo).forEach(function (name, at) {
      fit.forEach(function (x) {
        (at ? data.species[speciesKey(name)] || [] : [x.base]).forEach(function (base) {
          (!at && data.keep.little[own] ? ['little', 'great', 'ultra'] : ['great', 'ultra']).forEach(function (lk) {
            if (found || cpWith(base, o.iv, x.cpm) > M.LEAGUE_CAPS[lk]) return;
            var st = M.spreadStanding(base, o.iv, lk, shadow);
            if (st && st.rank >= 96 && mineOk(lk, name, base, st.rank)) found = M.leagueOf(lk).label + ' as ' + name;
          });
        });
      });
    });
    return found;
  }
  // The stats a copy at these stats can evolve into under a name, with the region they are of. A regional form its own
  // species does not have (Alolan Raichu from Pikachu) is reachable only in events; a region it does have, but not this
  // copy's, is not reachable at all.
  function evolvedBases(o, name, from) {
    var of = data.keep.formOf || {}, region = function (b) { return of[b.join('/')] || ''; };
    var mine = region(from), bases = data.species[speciesKey(name)] || [];
    var has = function (n, r) { return (data.species[speciesKey(n)] || []).some(function (b) { return region(b) === r; }); };
    return bases.filter(function (b) {
      var r = region(b);
      if (mine && r !== mine) return !has(name, mine);
      return !r || r === mine || !has(o.name, r);
    }).map(function (b) { var r = region(b); return { base: b, region: r, event: !!r && r !== mine }; });
  }
  // Little for the Pokemon itself, Great and Ultra the best of it and everything it evolves into: only species worth
  // battling with, and only where the CP at this level fits. -> [{ lk, name, pct, place }], pct null when nothing fits.
  function leaguesFor(o) {
    var fit = levelsFor(o), k = data.keep, M = mechanics, own = speciesKey(o.name), s = signs[pageKey(o.name, o.cp, o.hp)], shadow = !!(s && s.shadow);
    if (!fit.length || !M || !M.spreadStanding) return null;
    return ['little', 'great', 'ultra'].map(function (lk) {
      var best = { lk: lk, name: '', pct: null, place: null };
      (lk === 'little' ? (k.little[own] ? [o.name] : []) : [o.name].concat(k.evolves[own] || [])).forEach(function (name, at) {
        var tier = M.pvpTierFor(name, shadow, lk);
        if (!tier || M.TIER_RANK[tier.tier] > 2) return;
        fit.forEach(function (x) {
          (at ? evolvedBases(o, name, x.base) : [{ base: x.base, region: (k.formOf || {})[x.base.join('/')] || '' }]).forEach(function (f) {
            if (cpWith(f.base, o.iv, x.cpm) > M.LEAGUE_CAPS[lk]) return;
            var st = M.spreadStanding(f.base, o.iv, lk, shadow);
            if (st && (best.pct === null || st.rank > best.pct)) {
              best.pct = st.rank; best.place = Math.round(st.topPct * 40.96);
              best.name = name + (f.region ? ' (' + f.region.charAt(0).toUpperCase() + f.region.slice(1) + (f.event ? ', event only' : '') + ')' : '');
            }
          });
        });
      });
      return best;
    });
  }
  var LEAGUE = { little: 'LL', great: 'GL', ultra: 'UL' };
  function leagueText(l) { return l.pct === null ? '\u2013' : l.pct.toFixed(1) + '% #' + l.place; }
  // The owner's rules from the appraisal alone. One best copy per species per league; the last word can change when a
  // better one is appraised. Whatever the page was seen to show still counts; a page never read is not asked for.
  function finalVerdict(o, s, shadow, fit) {
    var k = data.keep, M = mechanics, own = speciesKey(o.name), sum = o.iv[0] + o.iv[1] + o.iv[2], at = keeps.indexOf(o);
    var pct = Math.round(sum * 100 / 45) + '% IV';
    if (sum >= 43 || !sum) return ['KEEP', sum ? pct : 'all IVs zero'];
    var moves = s ? [s.fast].concat(s.charged || []).filter(Boolean) : [], elite = k.elite[own] || [];
    var old = moves.filter(function (m) { return !/^frustration$/i.test(m) && elite.indexOf(String(m).toLowerCase()) >= 0; })[0];
    if (old) return ['KEEP', 'Elite TM move: ' + old];
    if (s && s.charged && s.charged.length > 1) return ['KEEP', 'second charged move'];
    var size = s ? sizeClass(o.name, s) : '';
    if (k.sizes !== 'off' && (k.sizes === 'all' ? /^X/ : /^XX/).test(size)) return ['KEEP', size + ' size'];
    var beaten = null, found = '';
    [o.name].concat(k.evolves[own] || []).forEach(function (name, to) {
      fit.forEach(function (x) {
        (to ? evolvedBases(o, name, x.base).filter(function (f) { return !f.event; }).map(function (f) { return f.base; }) : [x.base]).forEach(function (base) {
          (!to && k.little[own] ? ['great', 'ultra', 'master', 'little'] : ['great', 'ultra', 'master']).forEach(function (lk) {
            var tier = !found && M.pvpTierFor(name, shadow, lk);
            var plays = tier && M.TIER_RANK[tier.tier] <= 2 || lk === 'master' && !!(shadow ? k.masterShadow : k.master)[speciesKey(name)];
            if (!plays || lk !== 'master' && cpWith(base, o.iv, x.cpm) > M.LEAGUE_CAPS[lk]) return;
            var rank = rankIn(base, o.iv, lk, shadow), n = asGood(o, lk, name, base, rank, shadow, true);
            if (!n) found = M.leagueOf(lk).label + ' ' + name;
            else if (!beaten || n < beaten.n) beaten = { n: n, name: name };
          });
        });
      });
    });
    if (found) return ['KEEP', 'your best ' + found];
    // Better than every other copy by IVs, saved or appraised today.
    var top = k.best[own] === undefined || sum > k.best[own];
    keeps.forEach(function (e, i) {
      var other = i !== at && speciesKey(e.name) === own && e.sure ? e.iv[0] + e.iv[1] + e.iv[2] : -1;
      if (other > sum || other === sum && i < at) top = false;
    });
    var hold = k.holds[own];
    if (top && hold === 'event evolve coming') return ['KEEP', 'your best for the event move'];
    if (top && hold === 'could be a raid attacker for you' && o.iv[0] >= 14) return ['KEEP', 'your best raid attacker'];
    if (top && k.mega[own] && sum >= 36) return ['KEEP', 'your best for Mega Evolution'];
    if (top && k.best[own] === undefined && !k.unrated[own]) return ['KEEP', 'only copy of its species'];
    if (shadow) {
      var pure = keepTests(o, fit, shadow, function () { return true; });
      if (pure.pure) return ['CHECK', 'purified it would be ' + pure.pure + '% IV'];
      if (pure.purePvp) return ['CHECK', 'purified: PvP ' + pure.purePvp];
    }
    if (s && (s.locationCard || s.event)) return ['CHECK', s.event ? 'event Pokemon' : 'maybe special background'];
    if (s && s.dmax) return ['CHECK', 'Dynamax or Gigantamax'];
    if (hold === 'form collector species') return ['CHECK', hold];
    if (sum >= 41) return ['CHECK', pct + ': your call'];
    return ['TRANSFER', beaten ? beaten.n + ' as good or better ' + beaten.name : pct];
  }
  // Game search text for the TRANSFER ones: one species a string, so a CP cannot select another. A CP that something kept
  // also has (saved, or appraised today) is left out, and the game itself is told to skip what the appraisal cannot see.
  var SKIP = '&!shiny&!lucky&!shadow&!costume';
  function transferStrings() {
    var out = [], hand = [], groups = {}, low = function (n) { return String(n).toLowerCase(); };
    var clash = function (name, cp) {
      return Object.keys(data.keep.cps || {}).some(function (k) { return k.indexOf(speciesKey(name)) === 0 && data.keep.cps[k].indexOf(cp) >= 0; })
        || keeps.some(function (e) { return e.word !== 'TRANSFER' && speciesKey(e.name).indexOf(speciesKey(name)) === 0 && e.cp === cp; });
    };
    keeps.filter(function (e) { return e.word === 'TRANSFER'; }).forEach(function (e) {
      if (!/^[a-z]+$/.test(low(e.name)) || !e.cp || clash(e.name, e.cp)) return hand.push(e.name + ' CP ' + (e.cp || '?'));
      (groups[low(e.name)] = groups[low(e.name)] || []).push(e.cp);
    });
    Object.keys(groups).forEach(function (name) {
      var cps = [], count = 0, textOf = function (list) { return name + '&' + list.map(function (c) { return 'cp' + c; }).join(',') + SKIP; };
      var push = function () { if (cps.length) out.push({ text: textOf(cps), n: count }); cps = []; count = 0; };
      groups[name].sort(function (a, b) { return a - b; }).forEach(function (cp) {
        if (cps.indexOf(cp) < 0) { if (cps.length && textOf(cps.concat(cp)).length > 90) push(); cps.push(cp); }
        count++;
      });
      push();
    });
    return { list: out, hand: hand };
  }
  // -> [word, why]. KEEP on any reason to keep; CHECK on any doubt, and wherever the app's own keep check could hold it for
  // something not seen; TRANSFER only when every test was made and failed.
  function verdictOf(o) {
    var k = data.keep, own = speciesKey(o.name), s = signs[pageKey(o.name, o.cp, o.hp)];
    if (s && s.weight && o.weight && s.weight !== o.weight) s = undefined;
    var sum = o.iv[0] + o.iv[1] + o.iv[2];
    var shadow = !!(s && s.shadow);   // not kept for being a shadow: it has to pass a test below
    var flag = s && (s.lucky === 'yes' ? 'lucky' : s.purified === 'yes' ? 'purified' : s.favorite === 'yes' ? 'favourite' : '');
    if (flag) return ['KEEP', flag];
    // A Pokemon the list already has gets exactly what Clean up says about it.
    var app = o.sure && o.cp && k.verdicts[own + '|' + o.cp + '|' + o.hp + '|' + o.iv.join('/')];
    if (app) return app.slice();
    // Legendary, Mythical: the best two of each, as Clean up keeps them.
    if (k.special[own] && k.final && /legendary|mythical|ultra beast/i.test(k.special[own])) {
      var better = copiesAsGood(o, shadow);
      return better >= 2 ? ['TRANSFER', better + ' as good or better ' + o.name] : ['KEEP', k.special[own] + ', one of your best two'];
    }
    if (k.special[own]) return ['KEEP', k.special[own]];
    if (shadow && k.raid[own]) return ['KEEP', 'shadow raid attacker'];
    if (!o.sure) return ['CHECK', 'the bars were not clear'];
    if (!o.cp) return ['CHECK', 'the CP is hidden'];
    var fit = levelsFor(o);
    if (!fit.length) return ['CHECK', 'name, CP, HP and IVs do not match'];
    if (!shared || !mechanics || !mechanics.spreadStanding) return ['CHECK', 'PvP ranks are not available'];
    if (k.final) return finalVerdict(o, s, shadow, fit);
    if (sum >= k.line) return ['KEEP', Math.round(sum * 100 / 45) + '% IV'];
    if (!sum) return ['KEEP', 'all IVs zero'];
    var moves = s ? [s.fast].concat(s.charged || []).filter(Boolean) : [], elite = k.elite[own] || [];
    var old = moves.filter(function (m) { return !/^frustration$/i.test(m) && elite.indexOf(String(m).toLowerCase()) >= 0; })[0];   // every shadow has Frustration
    if (old) return ['KEEP', 'Elite TM move: ' + old];
    if (s && s.charged && s.charged.length > 1) return ['KEEP', 'second charged move'];
    var size = s ? sizeClass(o.name, s) : '';
    if (k.sizes !== 'off' && (k.sizes === 'all' ? /^X/ : /^XX/).test(size)) return ['KEEP', size + ' size'];
    // The best copy of this species: in the roster, or appraised earlier today.
    var best = k.best[own];
    keeps.slice(0, keeps.indexOf(o)).forEach(function (e) {
      if (speciesKey(e.name) === own && e.sure) best = Math.max(best === undefined ? -1 : best, e.iv[0] + e.iv[1] + e.iv[2]);
    });
    if (best === undefined && !k.unrated[own]) return ['KEEP', 'first of its species'];
    if (best !== undefined && !k.unrated[own] && sum > best) return ['KEEP', 'your best ' + o.name];
    // A PvP rank keeps a copy only among the best two of its species the owner has for that league.
    var beaten = null, mineOk = function (lk, name, base, rank) {
      var n = asGood(o, lk, name, base, rank, shadow);
      if (n >= 2 && (!beaten || n < beaten.n)) beaten = { n: n, name: name };
      return n < 2;
    };
    var found = keepTests(o, fit, shadow, mineOk);
    if (found.pvp) return ['KEEP', 'PvP ' + found.pvp];
    var near = rank96(o, fit, shadow, mineOk);
    var had = beaten ? beaten.n + ' as good or better ' + beaten.name + ' in bag' : '';
    if (near) return ['KEEP', 'PvP rank 96%+ ' + near];
    if (found.pure) return ['CHECK', 'purified it would be ' + found.pure + '% IV'];
    if (found.purePvp) return ['CHECK', 'purified: PvP ' + found.purePvp];
    if (s && (s.locationCard || s.event)) return ['CHECK', s.event ? 'event Pokemon' : 'maybe special background'];
    if (k.unrated[own]) return ['CHECK', 'a copy in your roster has no IVs'];
    if (!s) return ['CHECK', (had ? had + ': ' : '') + 'open its page first: shiny, size, moves'];
    if (s.dmax) return ['CHECK', 'Dynamax or Gigantamax: the app keeps the best ones'];
    if (k.holds[own]) return ['CHECK', k.holds[own]];
    if (k.sizes !== 'off' && !size) return ['CHECK', 'size not read'];
    var allMoves = !!s.fast && !!s.charged && (s.charged.length > 1 || !!s.attackEnd);
    if (elite.length && !allMoves) return ['CHECK', 'moves not read: scroll down (Elite TM moves)'];
    if (fit.every(function (x) { return x.cpm >= 0.7317 - 1e-9; })) return ['CHECK', 'level 30 or higher'];
    if (k.mega[own] && sum * 100 / 45 >= 80) return ['CHECK', 'can Mega Evolve, good IVs'];
    // Two better ones for PvP and a saved copy with at least this IV total: that other copy does its job.
    if (sum * 100 / 45 >= 80 && !(had && best >= sum)) return ['CHECK', 'good IVs: the app keeps one unless a better copy does its job'];
    return ['TRANSFER', had || Math.round(sum * 100 / 45) + '% IV'];
  }
  // Other copies, saved or appraised earlier, with at least this IV total.
  function copiesAsGood(o, shadow) {
    var own = speciesKey(o.name), sum = o.iv[0] + o.iv[1] + o.iv[2], ivs = o.iv.join('/'), found = {}, saved = false;
    var total = function (iv) { return iv[0] + iv[1] + iv[2]; };
    var rows = (data.keep.mine || {})[own] || {};
    Object.keys(rows).forEach(function (key) {
      if (key.slice(-2) !== '|' + (shadow ? 1 : 0)) return;
      rows[key].forEach(function (r) { if (speciesKey(r[2]) === own) found[r[0] + '|' + r[1]] = total(r[1].split('/').map(Number)); });
    });
    if (found[o.cp + '|' + ivs] !== undefined) { delete found[o.cp + '|' + ivs]; saved = true; }
    keeps.slice(0, keeps.indexOf(o)).forEach(function (e) { if (speciesKey(e.name) === own && e.sure) found[e.cp + '|' + e.iv.join('/')] = total(e.iv); });
    if (saved) delete found[o.cp + '|' + ivs];
    return Object.keys(found).filter(function (x) { return found[x] >= sum; }).length;
  }
  function judge(o) {
    var v = verdictOf(o);
    o.word = v[0]; o.why = v[1];
    if (data.keep.final) o.leagues = leaguesFor(o);
    // A better catch can take another's place. Only a KEEP can change that way, and it changes without a sound.
    if (data.keep.final) keeps.forEach(function (e) {
      if (e !== o && e.word === 'KEEP' && speciesKey(e.name) === speciesKey(o.name)) { var now = verdictOf(e); e.word = now[0]; e.why = now[1]; }
    });
    if (told[o.id] !== o.word) {
      told[o.id] = say = o.word;
      debug.push('verdict: ' + [o.word, o.name, o.cp, o.iv.join('/'), o.why].join(','));
    }
  }

  // The appraisal on screen is taken: nothing is left to read for it.
  function ivDone() {
    var had = (keepMode ? keeps : ivs).filter(function (o) { return o.id === seenIv.id; })[0];
    return !!had && !!seenIv.iv && seenIv.iv.join() === had.iv.join();
  }
  function ivCells() {
    var mark = function (ok) { return ok ? '✔ ' : '☐ '; }, iv = seenIv.iv;
    var ok = !!iv && seenIv.fits !== false;
    return [!seenIv.cp && seenIv.cpSeen ? '? CP|hidden' : mark(!!seenIv.cp) + 'CP', mark(!!seenIv.hp) + 'HP'].concat(['ATK', 'DEF', 'STA'].map(function (l, i) { return mark(ok) + l + (iv ? '|' + iv[i] : ''); }));
  }

  function compatible(a, b) { return !a || !b || a === b; }
  function movesDone(x) { return !!x.fast && !!x.charged && (x.charged.length === 2 || !!x.attackEnd); }
  // All three: a covered date must show as missing, so the owner can scroll to it again.
  function caughtDone(x) { return !!x.caught && !!x.date && (!!x.place || x.placeless >= 2); }
  // Eternatus has the Max Moves banner and no tiles under it.
  function maxDone(x) { return !x.dmax || x.name === 'Eternatus' || (!!x.maxAttackLevel && !!x.guardLevel && !!x.spiritLevel); }

  // A CP with digits lost ("180" for 1802, "44" for 448).
  function cutOff(a, b) {
    a = String(a); b = String(b);
    if (a.length > b.length) { var t = a; a = b; b = t; }
    for (var i = 0, j = 0; j < b.length && i < a.length; j++) if (a[i] === b[j]) i++;
    return i === a.length;
  }

  // Is this frame another Pokemon than the one shown? A scrolled view is told by HP, weight and height, not by the name:
  // the name slides under the clock and is read as anything ("naaus"). Only a name read together with the CP counts.
  // 'cp': the same body with another CP, seen a second time. 'wait': the first time, which may be a misread.
  // HP, weight and height say which Pokemon it is. The candy label, the move and the Max badge are each one line that can be
  // misread: one of them alone starts a new Pokemon only when two frames in a row say the same ('skip': read nothing from the first).
  // In the middle of a swipe one frame holds parts of two pages: a name with a CP it cannot have, or with another species' types.
  function mixed(x) {
    var own = data.types && data.types[speciesKey(x.name || '')];
    if (own && x.types && !x.types.toLowerCase().split(' / ').some(function (t) { return own.indexOf(t) >= 0; })) return true;
    return !!x.cp && possibleCp(x.name, Number(String(x.hp).split('/').pop()), x.cp) === false;
  }

  function differs(r) {
    if (r.name && r.cp && shown.name && r.name !== shown.name && mixed(shown)) return true;
    var not = function (f) { return r[f] && shown[f] && r[f] !== shown[f]; };
    if (['hp', 'weight', 'height'].some(not)) return true;
    var atTop = r.cp || r.badCp || r.cpSeen;
    if (atTop && r.name && shown.topName && r.name !== shown.name) return true;
    var other = false;
    if (r.cp && shown.cp && r.cp !== shown.cp && !cutOff(r.cp, shown.cp)) {
      var body = ['hp', 'weight', 'height'].every(function (f) { return r[f] && r[f] === shown[f]; });
      if (!body) return true;
      if (confirmed()) { if (shown.pending === r.cp) return 'cp'; shown.pending = r.cp; other = 'wait'; }
    }
    var weak = ['candyName', 'fast', 'dmax'].filter(not);
    if (weak.length > 1) return true;
    if (weak.length) {
      var sign = weak[0] + '=' + r[weak[0]];
      if (shown.odd === sign) return true;
      shown.odd = sign;
      return 'skip';
    }
    delete shown.odd;
    if (r.date && shown.date && r.date !== shown.date && !cutDate(r.date, shown.date) && !cutDate(shown.date, r.date) && r.rank === shown.rank && sameBox(shown, r)) return true;
    var all = (shown.charged || []).slice();
    (r.charged || []).forEach(function (m) { if (all.indexOf(m) < 0) all.push(m); });
    return all.length > 2 ? true : other;
  }

  // The CP of the Pokemon shown, from all the frames that had one: a longer reading beats one that lost digits, then the
  // most often seen. Wings and animations cover digits, so it counts as read once the same value was seen twice.
  function bestCp(seenCps) {
    var all = Object.keys(seenCps);
    var whole = all.filter(function (a) { return !all.some(function (b) { return b.length > a.length && cutOff(a, b); }); });
    return Number(whole.sort(function (a, b) { return seenCps[b] - seenCps[a] || b.length - a.length; })[0] || 0);
  }
  function confirmed() { return !!shown.cp && (shown.cps || {})[shown.cp] > 1; }
  function known(name) { return !!data.species[speciesKey(name || '')]; }

  // "1/4" -> 1; a circle seen red is never taken back by a frame that missed it.
  function levelOf(v) { return v ? Number(String(v).split('/')[0]) : -1; }

  // A shiny Pokemon's page has white four-pointed sparkles around the model, turned every which way. The sky grid
  // (TextReader.swift) is the whiteness (the smallest of r, g, b) of the area above the white card. A sparkle is a bright
  // point whose circle of neighbours has exactly four peaks: snowflakes have six, embers, lines and the CP arc two, the
  // favourite star five. Not seeing one says nothing: the answer stays unknown, never "not shiny".
  var SKY = { y0: 0.07, y1: 0.33 };   // fractions of the frame the grid covers
  var RING = 32, COS = [], SIN = [];
  for (var a = 0; a < RING; a++) { COS.push(Math.cos(2 * Math.PI * a / RING)); SIN.push(Math.sin(2 * Math.PI * a / RING)); }
  // Parts that are not sky: the CP, the favourite star and camera, the model (its highlights sparkle on any Pokemon).
  var NOT_SKY = [{ x0: 0.3, x1: 0.7, y0: 0, y1: 0.11 }, { x0: 0.82, x1: 1, y0: 0, y1: 0.17 }, { x0: 0.38, x1: 0.62, y0: 0.17, y1: 1 }];
  function sparkles(sky, hidden) {
    var w = sky && sky.w, h = sky && sky.h, v = sky && sky.v, out = [], ring = [];
    if (!v || v.length !== w * h) return out;
    var off = NOT_SKY.concat(hidden || []).map(function (r) {
      return [r.x0 * w, r.x1 * w, (r.y0 - SKY.y0) / (SKY.y1 - SKY.y0) * h, (r.y1 - SKY.y0) / (SKY.y1 - SKY.y0) * h];
    });
    var at = function (x, y) {
      var x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, p = y0 * w + x0;
      return (v[p] * (1 - fx) + v[p + 1] * fx) * (1 - fy) + (v[p + w] * (1 - fx) + v[p + w + 1] * fx) * fy;
    };
    var radii = [4, 5, 7, 10, 14];
    for (var y = 6; y < h - 7; y++) for (var x = 6; x < w - 7; x++) {
      var p = y * w + x, c = v[p];
      if (c < 145 || c < v[p - 1] || c < v[p + 1] || c < v[p - w] || c < v[p + w] ||
        c < v[p - w - 1] || c < v[p + w + 1] || c < v[p - w + 1] || c < v[p + w - 1]) continue;
      if (off.some(function (r) { return x >= r[0] && x <= r[1] && y >= r[2] && y <= r[3]; })) continue;
      // A flat white patch has no background around it: skip it before the costly part.
      if (c - Math.min(v[p - 4], v[p + 4], v[p - 4 * w], v[p + 4 * w], v[p - 3 * w - 3], v[p + 3 * w + 3]) < 50) continue;
      for (var k = 0; k < radii.length; k++) {
        var r = radii[k];
        if (x - r < 1 || y - r < 1 || x + r > w - 3 || y + r > h - 3) continue;
        var i, m;
        for (i = 0; i < RING; i++) ring[i] = at(x + r * COS[i], y + r * SIN[i]);
        var bg = ring.slice().sort(function (a, b) { return a - b; })[RING >> 2];
        if (c - bg < 50) continue;
        var amp = [], phase = 0;
        for (m = 1; m <= 6; m++) {
          var re = 0, im = 0;
          for (i = 0; i < RING; i++) { var j = (i * m) % RING; re += ring[i] * COS[j]; im += ring[i] * SIN[j]; }
          amp[m] = 2 * Math.sqrt(re * re + im * im) / RING;
          if (m === 4) phase = Math.atan2(im, re) / 4;
        }
        if (amp[4] < 15 || amp[4] < 1.5 * Math.max(amp[1], amp[2], amp[3], amp[5], amp[6])) continue;
        // All four arms, unbroken from the centre, with background between each pair.
        var low = 1e9, high = -1e9;
        for (m = 0; m < 4; m++) {
          var t = phase + m * Math.PI / 2, u = t + Math.PI / 4;
          low = Math.min(low, at(x + r * Math.cos(t), y + r * Math.sin(t)), at(x + r / 2 * Math.cos(t), y + r / 2 * Math.sin(t)));
          high = Math.max(high, at(x + r * Math.cos(u), y + r * Math.sin(u)));
        }
        if (low - bg < 22 || high - bg > (low - bg) * 0.4) continue;
        var here = [x / w, SKY.y0 + y / h * (SKY.y1 - SKY.y0)];
        if (out.every(function (q) { return Math.abs(q[0] - here[0]) + Math.abs(q[1] - here[1]) > 0.02; })) out.push(here);
        break;
      }
    }
    return out;
  }
  // Sparkles twinkle and move. Seen in three reads at two places or more: a "maybe". Seen in four or more, over 1.5 s, with
  // new places turning up in three of them: shiny. A still picture read again and again, or bright shapes that stay put,
  // never get past "maybe"; snow has six arms and is not found at all.
  function twinkle(x, found, who) {
    if (!found.length) return;
    var now = Date.now(), s = x.spark = x.spark || { n: 0, fresh: 0, at: [], first: now }, added = false;
    s.n++;
    found.forEach(function (p) {
      if (s.at.length < 8 && s.at.every(function (q) { return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.05; })) { s.at.push(p); added = true; }
    });
    if (added) s.fresh++;
    var was = x.sureSparkle ? 'shiny' : x.sparkle ? 'maybe' : '';
    if (s.n >= 3 && s.at.length >= 2) x.sparkle = 'yes';
    if (s.n >= 4 && s.fresh >= 3 && s.at.length >= 3 && now - s.first >= 1500) x.sureSparkle = 'yes';
    var is = x.sureSparkle ? 'shiny' : x.sparkle ? 'maybe' : '';
    // For the event log: a wrong tick can then be traced to what was seen.
    if (s.n <= 12 || is !== was) {
      debug.push('sparkle: ' + who + ', sighting ' + s.n + ' at ' + (now - s.first) + ' ms, stars ' + found.map(function (p) { return p[0].toFixed(2) + ',' + p[1].toFixed(3); }).join(' ') +
        (is !== was ? ' -> ' + is + ' (' + s.fresh + ' reads with a new place, ' + s.at.length + ' places)' : ''));
    }
  }
  // Not where the background itself may sparkle (a location card, lucky): then nothing is said.
  function judgeShiny(x) {
    var open = x.sparkle && !x.locationCard && x.background !== 'yes' && x.lucky !== 'yes';
    if (open && x.sureSparkle && !x.shiny) { x.shiny = 'yes'; x.bySparkle = true; }
    else if (x.bySparkle && !open) { delete x.shiny; delete x.bySparkle; }
    if (open && !x.shiny) x.maybeShiny = 'yes';
    else delete x.maybeShiny;
  }
  // The top of a page, where the card is at its place.
  function atTop(lines) { return lines.some(function (l) { return /\d\s*\/\s*\d+\s*HP\b/i.test(latin(l.t)) && mid(l) > 0.43 && mid(l) < 0.54; }); }
  // Whether TextReader.swift should send the sky grid: it is large, so only for the top of a page. A Pokemon already
  // ticked keeps its tick, so nothing more is needed for it (the next page has another HP, weight or name).
  function wantsSky(lines) { return !ivMode && !keepMode && !gridMode && !tagPass && atTop(lines); }

  // The count read most often on this page, the latest one on a tie. A count that is part of a longer one was cut off.
  function voted(x, f, v) {
    var tally = (x.tally = x.tally || {})[f] = x.tally[f] || {};
    tally[v] = (tally[v] || 0) + 1;
    var all = Object.keys(tally), whole = all.filter(function (k) { return !all.some(function (o) { return o !== k && o.indexOf(k) >= 0; }); });
    return whole.reduce(function (best, k) { return tally[k] > tally[best] || (tally[k] === tally[best] && k === v) ? k : best; }, whole[0]);
  }
  // Copies what `from` knows and `to` does not.
  function fill(to, from) {
    ['cpSeen', 'weight', 'height', 'candyName', 'fast', 'attackEnd', 'event', 'megaLevel', 'dmax', 'maxAttack', 'maxAttackLevel', 'guardLevel', 'spiritLevel', 'maxLevelText', 'lucky', 'sparkle', 'sureSparkle', 'noDmax', 'shadow', 'powerUp', 'purified', 'types', 'form', 'size', 'record', 'favorite', 'locationCard'].forEach(function (f) { if (!to[f] && from[f]) to[f] = from[f]; });
    if (levelOf(from.megaLevel) > levelOf(to.megaLevel)) to.megaLevel = from.megaLevel;
    ['candy', 'candyXL', 'dust'].forEach(function (f) { if (from[f] && String(from[f]).length > String(to[f] || '').length) to[f] = from[f]; });
    if (from.maxAttack && from.maxAttack.length > String(to.maxAttack || '').length) to.maxAttack = from.maxAttack;
    if (from.placeless > (to.placeless || 0)) to.placeless = from.placeless;
    fillBox(to, from);
    fillMega(to, from);
    if (from.canEvolve && to.canEvolve !== 'yes') to.canEvolve = from.canEvolve;
    (from.charged || []).forEach(function (m) {
      to.charged = to.charged || [];
      if (to.charged.indexOf(m) < 0 && to.charged.length < 2) to.charged.push(m);
    });
  }

  function csvRow(x) {
    var c = x.charged || [];
    return [x.name, x.cp || '', x.hp, x.weight, x.height, x.fast, c[0], c[1], x.caught, x.place, x.date, x.candy, x.candyXL, x.megaEnergy,
      x.dmax || 'none', x.maxAttack, x.maxAttackLevel, x.guardLevel, x.spiritLevel, x.maxLevelText,
      x.canEvolve, x.lucky, x.shadow, x.purified, x.shiny || (x.maybeShiny ? 'maybe' : ''), x.background || (x.locationCard ? 'maybe' : ''), x.costume,
      x.types, x.form, x.size, x.record, x.favorite, x.traded, x.megaLevel, x.event].map(function (v) { return csvCell(v || ''); }).join(',');
  }
  function csvCell(v) {
    v = v === undefined || v === null ? '' : String(v);
    return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  // "Airstream 1 · guard 0 · spirit 0" (without the word Max, so the window's own text is never read as a tile).
  function maxText(x) {
    var level = function (v) { return v === undefined ? '?' : v; };
    if (!x.dmax) return '';
    return String(x.maxAttack || '').replace(/^(G-)?Max\s+/i, '') + ' ' + level(x.maxAttackLevel) + ' · guard ' + level(x.guardLevel) + ' · spirit ' + level(x.spiritLevel);
  }

  // What else is known about the Pokemon shown, in a few words. Shiny is never among them: the text does not say it.
  function tags(x) {
    return [x.shadow && 'shadow', x.purified === 'yes' && 'purified', x.lucky === 'yes' && 'lucky', x.traded && 'traded',
      x.background === 'yes' ? 'background' : x.locationCard && x.background !== 'no' ? 'background maybe' : '',
      x.maybeShiny && 'shiny maybe', x.costume === 'yes' && 'costume', x.favorite && 'favorite', x.event && 'event'].filter(Boolean).join(', ');
  }

  function view() {
    if (gridMode) { var tiles = gridRead(); return { tiles: tiles, head: grid.head || null, count: tiles.length, done: false, reads: reads, ivs: ivs }; }
    var x = visit || shown, c = shown.charged || [];
    return {
      name: shown.name || '', cp: shown.cp || (visit && visit.cp) || 0, hp: shown.hp || '', weight: shown.weight || '', height: shown.height || '',
      moves: [shown.fast].concat(c).filter(Boolean).join(' / '), movesDone: movesDone(shown),
      caught: shown.caught || '', place: shown.place || '', date: shown.date || '', caughtDone: caughtDone(shown),
      dmax: shown.dmax || '', maxMoves: maxText(shown), maxDone: maxDone(shown),
      candy: shown.candy || '', candyXL: shown.candyXL || '', mega: megaText(shown.mega), megaLevel: shown.megaLevel || '', tags: tags(shown),
      done: ivMode ? ivDone() : complete(), count: keepMode ? keeps.length : ivMode ? ivs.length : reads.length, reads: reads, ivs: ivs, keeps: keeps, strings: keepMode && data.keep && data.keep.final ? transferStrings() : null,
      // Listed but never complete (swiped or stopped early): the app saves these as "maybe".
      partial: reads.filter(function (o) { return !dinged[o.id]; }).map(function (o) { return o.id; })
    };
  }

  // Raw text of a part of the screen, for the event log: it shows why something was not read.
  function note(tag, lines, from, to) {
    if (seenDebug[tag]) return;
    seenDebug[tag] = true;
    debug.push(tag + ': ' + lines.filter(function (l) { return mid(l) >= from && mid(l) < to; })
      .map(function (l) { return '"' + l.t + '"@' + [l.x, l.y, l.w].map(function (n) { return n.toFixed(2); }).join(','); }).join(' | '));
  }

  // Same HP, nothing else that differs, and something that agrees: the page of the Pokemon shown.
  function samePage(r) {
    var same = ['cp', 'weight', 'height'];
    return r.hp === shown.hp && !same.some(function (f) { return r[f] && shown[f] && r[f] !== shown[f]; }) &&
      (!shown.cp || same.some(function (f) { return r[f] && r[f] === shown[f]; }));
  }
  // A row with no CP that holds another row's weight, or the CP that row has, is two pages caught mid-swipe: no row.
  function dropBlends(spare) {
    reads = reads.filter(function (o) { return o === spare || dinged[o.id] || (!borrowed(o) && !halfCopy(o)); });
    reads = reads.filter(function (o) {
      return o === spare || o.cp || o.cpSeen || dinged[o.id] || !reads.some(function (p) { return p.cp && p.name !== o.name && ((o.weight && p.weight === o.weight) || (o.badCp && p.cp === o.badCp)); });
    });
  }

  // A half read (no move, no caught box) holding a part of the neighbouring page: two pages caught mid-swipe.
  // With a CP: the same Pokemon is also in the list in full, and only the weight differs, being another species' weight.
  // Without one: its weight is this species' with another HP, and its HP and height are another species'.
  function borrowed(o) {
    if (o.fast || (o.charged && o.charged.length) || o.caught) return false;
    var any = function (test) { return reads.some(function (p) { return p !== o && test(p); }); };
    // "8.32kg" beside the same Pokemon's "28.32kg": its first digit was covered.
    if (o.cp && o.weight && any(function (p) { return p.name === o.name && p.cp === o.cp && p.hp === o.hp && p.height === o.height && p.weight && cutDate(o.weight, p.weight) && (p.fast || p.caught); })) return true;
    if (o.cp) return !!o.weight && any(function (p) { return p.name === o.name && p.cp === o.cp && p.hp === o.hp && p.height === o.height && p.weight && p.weight !== o.weight && (p.fast || p.caught); }) &&
      any(function (p) { return (p.name !== o.name || p.hp !== o.hp) && p.weight === o.weight; });
    return !o.cpSeen && !!o.weight && !!o.height && any(function (p) { return p.name === o.name && p.weight === o.weight && p.hp !== o.hp; }) &&
      any(function (p) { return p.name !== o.name && p.hp === o.hp && p.height === o.height; });
  }

  // A half read (no move) of a Pokemon also in the list in full, with one value misread or borrowed from the next page.
  function halfCopy(o) {
    if (o.fast || (o.charged && o.charged.length) || o.cpSeen) return false;
    return reads.some(function (p) {
      if (p === o || !p.fast || !p.cp || p.name !== o.name || p.hp !== o.hp) return false;
      var weight = !!o.weight && p.weight === o.weight, height = !!o.height && p.height === o.height;
      if (!o.cp) return height && (!o.caught || cutDate(o.weight, p.weight));   // "86kg" for "45.86kg"
      if (o.caught || !weight) return false;
      if (o.cp === p.cp) return true;
      var a = String(o.cp), b = String(p.cp);
      return height && a.length === b.length && a.split('').filter(function (c, i) { return c !== b[i]; }).length === 1;
    });
  }

  // Puts the Pokemon shown into the list, or finds it there.
  function commit() {
    var x = shown;
    visit = reads.filter(function (o) {
      if (o.hp !== x.hp || !compatible(o.weight, x.weight) || !compatible(o.height, x.height)) return false;
      var body = !!(o.weight && o.weight === x.weight && o.height && o.height === x.height);
      if (!o.cp || !x.cp || o.cpFrom) return body || (!!o.cpFrom && o.cp === x.cp && o.name === x.name);   // one of them never showed its top: HP, weight and height say which it is
      return o.name === x.name && (o.cp === x.cp || (body && cutOff(o.cp, x.cp)));
    })[0];
    var before = visit && csvRow(visit);
    if (visit) {
      if (visit.cp && !visit.cpFrom && String(x.cp || '').length < String(visit.cp).length) x.cp = visit.cp;
      if (visit.cp && !x.topName) { x.name = visit.name; x.topName = true; }
      fill(x, visit);
    } else {
      visit = { id: Date.now().toString(36) + '-' + reads.length, name: x.name, cp: x.cp || 0, hp: x.hp };
      if (x.cp && !confirmed()) visit.cpDoubt = true;
      // A half read with this CP, HP and weight under another name or height was this page, seen while it slid in.
      reads = reads.filter(function (o) { return dinged[o.id] || !x.topName || o.cp !== x.cp || o.hp !== x.hp || !o.weight || o.weight !== x.weight; });
      reads.push(visit);
      note('top of ' + x.name + ' ' + x.cp, lastLines, 0, 0.22);
    }
    keep(before);
  }

  function keep(before) {
    if (shown.cp) { visit.cp = shown.cp; delete visit.cpFrom; delete visit.cpChoices; delete visit.cpSeen; }
    if (shown.topName) visit.name = shown.name;
    if (confirmed()) delete visit.cpDoubt;
    fill(visit, shown);
    ['candy', 'candyXL'].forEach(function (f) { if (shown.tally && shown.tally[f] && shown.tally[f][shown[f]] > 1) visit[f] = shown[f]; });
    mendPlaces();
    mendMaxNames();
    if (!visit.cp && shown.badCp) visit.badCp = shown.badCp;
    if (shown.cp) delete visit.cpSeen;
    else if (!visit.cp || visit.cpFrom) { if (visit.cpSeen || visit.badCp) solve(visit); }
    dropBlends(visit);
    judgeShiny(visit);
    if (visit.dmax) delete visit.noDmax;
    // The mega level belongs to the species: what one of them showed holds for all of them.
    var same = reads.filter(function (o) { return o.name === visit.name; });
    same.forEach(function (o) { same.forEach(function (p) { if (levelOf(p.megaLevel) > levelOf(o.megaLevel)) o.megaLevel = p.megaLevel; }); });
    if (csvRow(visit) !== before) debug.push('read: ' + csvRow(visit));
  }

  // A Pokemon left before STABLE full reads agreed (or a stopped stream) is still kept when it holds anything real. One whose
  // top was never seen is kept without a CP.
  function leave(min) {
    if (visit || !shown.name || !shown.hp) return;
    if (mixed(shown)) { debug.push('not kept, two pages in one: ' + shown.name + ' ' + (shown.cp || 'no CP') + ' ' + shown.hp); return; }
    var body = shown.fast || shown.caught || shown.candy;
    if (shown.cp ? hits >= min || body : body || shown.badCp || (shown.cpSeen && hits >= min)) commit();
    else debug.push('not kept: ' + shown.name + ' ' + (shown.cp || 'no CP') + ' ' + shown.hp + ' (' + hits + ' full reads)');
  }

  function flush() {
    debug = [];
    cropFor = null;
    leave(1);
    dropBlends();
    return result();
  }

  var lastLines = [];
  function feed(lines, width, height, screen) {
    if (!(screen && screen.panel && screen.panel.length === 4)) {
      var own = ownWindow(lines, width, height);
      if (own) { var seenScreen = {}; Object.keys(screen || {}).forEach(function (f) { seenScreen[f] = screen[f]; }); seenScreen.panel = own; screen = seenScreen; }
    }
    if (gridMode) { debug = []; cropFor = null; feedGrid(lines, screen); return result(); }
    if (ivMode) { debug = []; cropFor = null; feedIv(lines, width, height, screen); return result(); }
    megaSeen = '';
    var r = parse(lines, width, height, screen);
    lastLines = lines;
    debug = [];
    // What each circle measured, for the event log: the only way to see why a level was read wrong.
    if (megaSeen && !seenDebug[megaSeen]) { seenDebug[megaSeen] = true; debug.push(megaSeen); }
    cropFor = null;
    if (r.name && r.hp && !r.cp) note('no CP for ' + r.name + ' ' + r.hp + (r.badCp ? ' (read ' + r.badCp + ', impossible)' : ''), lines, 0, 0.22);
    if (r.caught && shown.name) note('caught box of ' + shown.name + ' ' + shown.cp, lines, 0, 1);
    if (!Object.keys(r).length) return result();   // a transition or another screen: keep what is shown
    // A name that is no species (the name read upside down) does not replace the species on the same page; a species read later takes over.
    if (r.name && r.hp && shown.name && r.name !== shown.name && samePage(r)) {
      if (known(shown.name) && !known(r.name)) r.name = shown.name;
      else if (known(r.name) && !known(shown.name)) { shown.name = r.name; if (visit) visit.name = r.name; }
    }
    var other = differs(r);
    if (other === true && !tagPass && shown.name && hits >= STABLE - 1 && !(visit && dinged[visit.id])) missed = true;
    if (other === 'skip') return result();
    if (other === 'wait') delete r.cp;
    else if (other) {   // never carry anything over to another Pokemon
      leave(2);
      shown = {}; key = ''; hits = 0; visit = null;
      if (other === 'cp' && r.name) { shown.cps = {}; shown.cps[r.cp] = 1; key = r.name + '|' + r.hp; hits = 1; }
    }
    // Moves and the caught box belong to the Pokemon whose HP (with its name, from whatever view) has been seen.
    if (!shown.hp && !(r.hp && (r.name || r.candyName))) return result();
    var before = visit && csvRow(visit);
    if (r.hp) shown.hp = r.hp;
    // Once a gap was seen, a number that does not hold the visible digits is that gap read over.
    if (r.cpSeen && digits(r.cpSeen).length > digits(shown.cpSeen).length) shown.cpSeen = r.cpSeen;
    if (r.cp && shown.cpSeen && !cutOff(r.cp, digits(shown.cpSeen))) delete r.cp;
    if (r.name && (r.cp || r.badCp || r.cpSeen)) { shown.name = r.name; shown.topName = true; }
    else if (!shown.topName && r.name && (!shown.name || (known(r.name) && !known(shown.name)))) shown.name = r.name;
    if (r.badCp) shown.badCp = r.badCp;
    if (r.cp) {
      shown.cps = shown.cps || {};
      shown.cps[r.cp] = (shown.cps[r.cp] || 0) + 1;
      shown.cp = bestCp(shown.cps);
    }
    // "No level yet" must be seen twice: a circle still filling in looks grey.
    if (r.megaLevel && levelOf(r.megaLevel) === 0 && shown.zero !== r.megaLevel) { shown.zero = r.megaLevel; delete r.megaLevel; }
    // Traded only once two boxes in a row said RECEIVED: one misread must not stick.
    if (r.got) { shown.received = (shown.received || 0) + 1; if (shown.received < 2) { delete r.got; delete r.traded; } }
    else if (r.caught && shown.received < 2) shown.received = 0;
    // A Shadow the same way: a frame in the middle of a swipe holds parts of two cards.
    if (r.shadow) { shown.shadowSeen = (shown.shadowSeen || 0) + 1; if (shown.shadowSeen < 2) delete r.shadow; }
    else if (r.powerUp && r.fast && shown.shadowSeen < 2) shown.shadowSeen = 0;
    // Counted by frame: one frame may simply have missed the place line.
    if (r.placeless) { shown.placeless = (shown.placeless || 0) + 1; delete r.placeless; }
    fill(shown, r);
    ['candy', 'candyXL'].forEach(function (f) { if (r[f]) shown[f] = voted(shown, f, r[f]); });
    if (screen && screen.sky && r.name && r.cp && r.hp && !shown.sureSparkle && atTop(lines)) twinkle(shown, sparkles(screen.sky, masked), r.name + ' ' + r.cp);
    // A topless view under a name that is no species: the candy label says which it is.
    if (!shown.topName && !known(shown.name) && known(shown.candyName)) shown.name = shown.candyName.charAt(0) + shown.candyName.slice(1).toLowerCase();
    if (r.name && (r.cp || r.cpSeen) && r.hp) {
      var k = r.name + '|' + r.hp;
      if (k !== key) { key = k; hits = 0; }
      hits++;
      if (hits >= STABLE && !visit && !mixed(shown)) { commit(); before = csvRow(visit); }
    }
    // Nothing missing already: it goes into the list without waiting for more reads.
    if (!visit && !tagPass && shown.name && confirmed() && whole(shown) && !mixed(shown)) { commit(); before = csvRow(visit); }
    if (visit) {
      keep(before);
      // A picture of the CP, model and background, from a top view that our window does not cover.
      var id = visit.id;
      if (!tagPass && r.name && r.hp && (r.cp || r.cpSeen) && cropped[id] !== 'clean') {
        var covered = masked.some(function (m) { return m.x0 < MODEL.x1 && m.x1 > MODEL.x0 && m.y0 < MODEL.y1 && m.y1 > MODEL.y0; });
        if (!covered) { cropped[id] = 'clean'; cropFor = id; }
      }
    }
    return result();
  }

  function result() {
    var v = view();
    v.debug = debug;
    if (cropFor !== null) v.cropFor = cropFor;
    // True once per Pokemon, when its strip first shows nothing missing: the app plays a sound then.
    var id = v.done && (ivMode ? seenIv.id : visit.id);
    if (id && !dinged[id]) v.ding = dinged[id] = true;
    if (missed) { v.miss = true; missed = false; }
    if (say) { v.verdict = say; say = ''; delete v.ding; }
    return v;
  }

  // The owner's answer for one read of the list: value 'yes', 'no' or '' (unknown again).
  function setFlag(id, flag, value) {
    var x = reads.filter(function (o) { return o.id === id; })[0];
    if (!x || OWNER_FLAGS.indexOf(flag) < 0) return false;
    if (value === 'yes' || value === 'no') x[flag] = value;
    else delete x[flag];
    // The owner's word on shiny is final: the sparkles are not asked again.
    if (flag === 'shiny') { delete x.sparkle; delete x.sureSparkle; delete x.bySparkle; delete x.maybeShiny; delete x.spark; if (x === visit) { delete shown.sparkle; delete shown.sureSparkle; delete shown.spark; } }
    else judgeShiny(x);
    if (flag === 'lucky' || flag === 'purified') { if (x === visit) { if (x[flag]) shown[flag] = x[flag]; else delete shown[flag]; } }
    return true;
  }

  // The game's Pokemon list, three tiles to a row: "CP2883" above a picture, the name below it. -> [{name, cp}] of one frame.
  function gridTiles(lines, panel) {
    var seen = mask(lines.map(function (l) { return { t: latin(l.t).trim(), x: l.x, y: l.y, w: l.w, h: l.h }; }), panel, []).filter(function (l) { return mid(l) >= TOP; });
    var cx = function (l) { return l.x + l.w / 2; }, out = [];
    seen.forEach(function (l) {
      var m = l.t.match(/^\W*cp\s*(\d{2,5})\W*$/i), mx = cx(l);
      if (!m && /^\W*cp\W*$/i.test(l.t)) seen.forEach(function (o) {   // "CP" and its digits in two boxes
        var gap = o.x - l.x - l.w, d = o.t.match(/^(\d{2,5})\W*$/);
        if (d && gap > -0.01 && gap < 0.04 && Math.abs(mid(o) - mid(l)) < 0.012) { m = d; mx = (l.x + o.x + o.w) / 2; }
      });
      if (!m) return;
      var name = seen.filter(function (o) { var down = mid(o) - mid(l); return down > 0.06 && down < 0.14 && Math.abs(cx(o) - mx) < 0.11 && /[A-Za-z]{2}/.test(o.t) && !/^\W*cp\b|\d{3}/i.test(o.t); })
        .sort(function (a, b) { return a.y - b.y; })[0];
      if (name) out.push({ name: name.t.replace(/^[^A-Za-z]+|[^A-Za-z.'\u2640\u2642)]+$/g, ''), cp: Number(m[1]) });
    });
    return out;
  }
  // A tile counts once two frames showed it (a frame in mid-scroll can misread). Two tiles alike in one frame are two Pokemon.
  function feedGrid(lines, screen) {
    var here = {};
    // The header "POKEMON 1462 / 1475": how many the list check has to account for.
    lines.forEach(function (l) {
      var m = l.y < 0.25 && /(\d[\d,]*)\s*\/\s*(\d[\d,]*)/.exec(l.t);
      if (!m) return;
      var n = Number(m[1].replace(/,/g, '')), max = Number(m[2].replace(/,/g, ''));
      if (max >= 100 && n <= max + 100) grid.head = { n: n, max: max };
    });
    gridTiles(lines, screen && screen.panel).forEach(function (t) {
      var k = speciesKey(t.name) + '|' + t.cp;
      (here[k] = here[k] || { name: t.name, cp: t.cp, n: 0 }).n++;
    });
    Object.keys(here).forEach(function (k) {
      var g = grid[k] || (grid[k] = { name: here[k].name, cp: here[k].cp, n: 0, frames: 0 });
      g.frames++; g.n = Math.max(g.n, here[k].n);
    });
  }
  function gridRead() { return Object.keys(grid).filter(function (k) { return grid[k].frames > 1; }).map(function (k) { return grid[k]; }); }

  // 'tag:shiny' and so on: a tag pass only needs name, CP and HP.
  function setMode(mode) { tagPass = /^tag/.test(String(mode)); ivMode = mode === 'ivs' || mode === 'keep'; keepMode = mode === 'keep'; gridMode = mode === 'grid'; if (gridMode) grid = {}; seenIv = {}; }

  // The reads as text, to keep them over an app restart.
  // The Pokemon on screen that is not in the list yet is kept too: the app can be killed at any time.
  function save() { return JSON.stringify({ reads: reads, cropped: cropped, dinged: dinged, ivs: ivs, grid: grid, keeps: keeps, signs: signs, told: told, pending: !visit && shown.name && shown.hp ? { shown: shown, hits: hits } : undefined }); }
  function load(json) {
    var d;
    try { d = JSON.parse(json); } catch (e) { return false; }
    if (!d || !Array.isArray(d.reads)) return false;
    reads = d.reads; cropped = d.cropped || {}; dinged = d.dinged || {}; ivs = d.ivs || []; grid = d.grid || {}; keeps = d.keeps || []; signs = d.signs || {}; told = d.told || {}; seenIv = {}; shown = {}; key = ''; hits = 0; visit = null;
    if (d.pending) { shown = d.pending.shown; hits = d.pending.hits; leave(1); shown = {}; hits = 0; visit = null; }
    return true;
  }

  // The floating window: two thin lines of marks ('✔' read, '☐' still missing, '–' the Pokemon has none, '?' cannot be
  // read), cells apart by a tab, "|value" where the value is shown; one big "NEXT" when nothing is missing. Full details
  // are in the app and in the copied list. No line matches what parse() looks for, in case the mask misses.
  function cells(x) {
    var mark = function (ok) { return ok === null ? '– ' : ok ? '✔ ' : '☐ '; };
    var doubt = x === shown ? !confirmed() : x.cpDoubt;
    // No CP and no top view yet: only scrolling up can give it.
    var cpCell = x.cpFrom ? '✔ CP|worked out' : x.cpChoices ? '? CP|hidden' : mark(!!x.cp && !doubt) + 'CP' + (!x.cp && x.hp && !x.topName ? '|scroll to top' : '');
    // A name that does not fit the types, CP or HP on screen is not saved (two pages at once), so it is not ticked either.
    var top = [mark(!!x.name && (!!visit || !mixed(x))) + 'NAME' + (x.name ? '|' + x.name : ''), cpCell, mark(!!x.hp) + 'HP'];
    if (tagPass) return [top];
    // Not a Shadow only once its page was passed from POWER UP down to the moves: PURIFY sits between them.
    var shadow = x.shadow ? 'YES' : x.shadowSeen === 1 ? '' : x.powerUp && x.fast ? 'NO' : '';
    var n = (x.charged || []).length;
    top.push((visit && visit.shiny === 'yes' ? '✔ ' : '? ') + 'SHINY' + (visit && visit.maybeShiny ? '|MAYBE' : ''), mark(!!shadow) + 'SHADOW' + (shadow ? '|' + shadow : ''));
    var low = [mark(!!x.fast) + 'M1', mark(n > 0) + 'M2', mark(n > 1 ? true : movesDone(x) ? null : false) + 'M3',
      mark(caughtDone(x)) + 'CATCH', mark(!!x.candy) + 'CANDY'];
    if (x.dmax) low.push(mark(maxDone(x)) + 'MAX');
    return [top, low];
  }
  function whole(x) { return cells(x).every(function (row) { return row.every(function (c) { return c.charAt(0) !== '☐'; }); }); }
  function complete() { return !!visit && whole(visit); }

  // Pokemon read this session, to compare with the game: the rows Save to roster (IVs: Apply) would keep. A revisit is one row.
  function count(mode) {
    return (mode === 'ivs' ? ivs : mode === 'keep' ? keeps : reads).filter(function (x) { return x.name && (x.cp || x.cpChoices) && x.hp; }).length;
  }

  // What the Pokemon's page showed, while its appraisal is still to come.
  function stepOne(k) {
    var at = k.split('|'), s = signs[k] || {};
    var flags = [s.favorite === 'yes' && 'favourite', s.lucky === 'yes' && 'lucky', s.shadow && 'shadow', s.purified === 'yes' && 'purified', s.dmax && 'Dynamax',
      (s.locationCard || s.event) && 'special'].filter(Boolean);
    var moves = [s.fast].concat(s.charged || []).filter(Boolean);
    return ['1/2 \u2713 DETAILS', at[0] + ' \u00b7 CP ' + (+at[1] || '?') + ' \u00b7 HP ' + at[2], [s.weight, s.height].filter(Boolean).concat(flags).join(' \u00b7 ') || 'weight not read',
      moves.length ? moves.join(' / ') : 'scroll down for moves', 'Now open Appraise'];
  }
  // The card of the floating window in Keep or transfer: the Pokemon's page once read (no IVs), then the verdict.
  // '' when neither is what the window has to say.
  function dexOf(name) { return (mechanics && mechanics.resolveDexByName && mechanics.resolveDexByName(String(name).replace(/ \(.*$/, ''))) || 0; }
  function detailsCard() {
    if (!data.keep.twoStep || !onPage) return '';
    var at = onPage.split('|'), s = signs[onPage] || {};
    var flags = [s.favorite === 'yes' && 'favourite', s.lucky === 'yes' && 'lucky', s.shadow && 'shadow', s.purified === 'yes' && 'purified', s.dmax && 'Dynamax', (s.locationCard || s.event) && 'special'].filter(Boolean);
    return JSON.stringify({ word: '', title: 'Details read', pill: 'Now open Appraise', name: at[0], dex: dexOf(at[0]), cp: +at[1] || 0, hp: +at[2] || 0, weight: s.weight || '', height: s.height || '',
      flags: flags, moves: [s.fast].concat(s.charged || []).filter(Boolean).slice(0, 3) });
  }
  // Screen details and IV read have cards too: what is read so far, what is still missing, and the sign to swipe.
  function readingCard(title, x, missing, pill, more) {
    var out = { word: '', title: title, name: x.name, dex: dexOf(x.name), cp: x.cp || 0, hp: Number(String(x.hp || '').split('/').pop()) || 0, missing: missing, pill: pill };
    Object.keys(more).forEach(function (f) { out[f] = more[f]; });
    return JSON.stringify(out);
  }
  function card(mode) {
    if (mode === 'ivs') {
      if (!seenIv.name) return '';
      var done = ivDone(), iv = seenIv.iv;
      return readingCard(done ? 'IVs read' : 'Reading IVs', seenIv, done ? [] : ivCells().filter(function (c) { return c.indexOf('\u2610') === 0; }).map(function (c) { return c.slice(2).split('|')[0]; }),
        done ? '\u2713 NEXT' : '', iv ? { iv: iv.join(' / '), pct: Math.round((iv[0] + iv[1] + iv[2]) * 100 / 45) } : {});
    }
    if (mode === 'details') {
      var x = visit || shown;
      if (!x.name) return '';
      var whole = complete(), rows = whole ? [] : cells(x);
      var missing = [].concat.apply([], rows).filter(function (c) { return c.indexOf('\u2610') === 0; }).map(function (c) { return c.slice(2).split('|')[0]; });
      return readingCard(whole ? 'Details read' : 'Reading', x, missing, whole ? '\u2713 NEXT' : '',
        { weight: x.weight || '', height: x.height || '', moves: [x.fast].concat(x.charged || []).filter(Boolean).slice(0, 3), flags: [x.cpChoices && !x.cp ? 'CP hidden: pick it in the app' : ''].filter(Boolean) });
    }
    if (mode !== 'keep') return '';
    var had = keeps.filter(function (o) { return o.id === seenIv.id; })[0];
    if (!ivDone() || !had || !had.word) return detailsCard();
    // Another Pokemon's page is open: the last verdict must not stand for it.
    if (onPage) { var at = onPage.split('|'); if (speciesKey(at[0]) !== speciesKey(had.name) || (+at[1] && had.cp && +at[1] !== +had.cp)) return detailsCard(); }
    var s = signs[pageKey(had.name, had.cp, had.hp)] || {}, sum = had.iv[0] + had.iv[1] + had.iv[2], ivs = had.iv.join('/');
    var shiny = ((data.keep && data.keep.shiny) || []).some(function (k) { var x = k.split('|'); return speciesKey(x[0]) === speciesKey(had.name) && +x[1] === +had.cp && +x[2] === +had.hp && x[3] === ivs; });
    var saved = !!(data.keep.verdicts && data.keep.verdicts[speciesKey(had.name) + '|' + had.cp + '|' + had.hp + '|' + ivs]);
    var best = (had.leagues || []).filter(function (l) { return l.pct !== null; }).sort(function (a, b) { return b.pct - a.pct; })[0];
    var as = best && speciesKey(best.name.replace(/ \(.*$/, '')) !== speciesKey(had.name) ? best.name : '';
    return JSON.stringify({ word: had.word, why: had.why || '', name: had.name, dex: dexOf(had.name), art: dexOf(as || had.name), as: as,
      cp: had.cp || 0, iv: had.iv.join(' / '), pct: Math.round(sum * 100 / 45), shiny: shiny, saved: saved,
      moves: [s.fast].concat(s.charged || []).filter(Boolean).slice(0, 3),
      best: best ? { league: LEAGUE[best.lk], text: best.pct.toFixed(1) + '%', place: '#' + best.place } : null });
  }
  function panel(mode) {
    if (mode === 'grid') return ['\u2714 ' + gridRead().length + ' tiles read'];
    if (mode === 'ivs') return ivDone() ? ['✓ NEXT'] : [ivCells().join('\t')];
    if (mode === 'keep') {
      var had = keeps.filter(function (o) { return o.id === seenIv.id; })[0];
      if (!ivDone() || !had) {
        if (data.keep.twoStep && onPage) return stepOne(onPage);
        return seenIv.noPage ? ['Open details first'] : [ivCells().join('\t')];
      }
      // With league ranks the window reads "KEEP: why", then Little and Great, then Ultra.
      if (!had.leagues) return [had.word, had.name + ' \u00b7 ' + had.why];
      var ranks = had.leagues.map(function (l) { return LEAGUE[l.lk] + ' ' + (l.pct === null ? '\u2013' : l.name.replace('event only', 'event') + ' ' + leagueText(l)); });
      var lines = [had.word, had.why, ranks[0] + ' \u00b7 ' + ranks[1], ranks[2]];
      return lines;
    }
    if (!complete()) return cells(visit || shown).map(function (row) { return row.join('\t'); });
    return visit.cpFrom ? ['✓ NEXT', 'CP was hidden: worked out'] : visit.cpChoices ? ['✓ NEXT', 'CP was hidden: pick it in the app'] : ['✓ NEXT'];
  }

  function text() {
    var ranked = !!(data.keep && data.keep.final);
    if (keepMode) return ['verdict,why,name,cp,hp,atk,def,sta,sure' + (ranked ? ',ll,gl,ul' : '')].concat(keeps.map(function (x) {
      var places = ranked ? [0, 1, 2].map(function (i) { var l = (x.leagues || [])[i]; return l && l.pct !== null ? l.name + ' ' + leagueText(l) : ''; }) : [];
      return [x.word, x.why, x.name, x.cp || '', x.hp, x.iv[0], x.iv[1], x.iv[2], x.sure ? 'yes' : 'no'].concat(places).map(csvCell).join(',');
    })).join('\n');
    return ['name,cp,hp,weight,height,move1,move2,move3,caught,place,date,candy,candyXL,megaEnergy,dmax,maxAttack,maxAttackLevel,guardLevel,spiritLevel,maxLevelText,canEvolve,lucky,shadow,purified,shiny,background,costume,types,form,size,record,favorite,traded,megaLevel,event'].concat(reads.map(csvRow)).concat(ivs.length ? ['', 'name,cp,hp,weight,date,place,atk,def,sta,sure'].concat(ivs.map(function (x) {
      return [x.name, x.cp || '', x.hp, x.weight, x.date, x.place, x.iv[0], x.iv[1], x.iv[2], x.sure ? 'yes' : 'no'].map(csvCell).join(',');
    })) : []).join('\n');
  }

  return { useMechanics: function (m, k) { mechanics = m; shared = k; }, sparkles: sparkles, wantsSky: wantsSky, onScreen: onScreen, barRegions: barRegions, measureBar: measureBar, megaRegion: megaRegion, flush: flush, setData: setData, setFlag: setFlag, setMode: setMode, save: save, load: load, possibleCp: possibleCp, parse: parse, feed: feed, view: view, panel: panel, card: card, ownWindow: ownWindow, count: count, text: text };
}
if (typeof module !== 'undefined') module.exports = createReader;
