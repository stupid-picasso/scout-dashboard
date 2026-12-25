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
  var debug = [], seenDebug = {}, cropped = {}, cropFor = null, masked = [], tagPass = false;
  var dinged = {};   // reads already announced as complete
  // Flags the owner confirms or sets by hand after reading. "no" and "yes" are answers; blank is unknown.
  var OWNER_FLAGS = ['shiny', 'purified', 'background', 'costume', 'lucky'];
  // The part of a top view that shows the model. TextReader.swift saves it. Position not yet checked on a phone.
  var MODEL = { x0: 0.12, x1: 0.88, y0: 0.12, y1: 0.36 };

  // {species: {name: [[atk, def, sta], ...]}, cpm: [..], fast: [move names], charged: [move names],
  //  forms: {name: {"ground/poison": "paldea", ...}}}, sent by the web app.
  function setData(json) {
    var d = typeof json === 'string' ? JSON.parse(json) : json;
    var species = {}, set = function (list) { var o = {}; (list || []).forEach(function (m) { o[String(m).toLowerCase()] = true; }); return o; };
    Object.keys(d.species || {}).forEach(function (n) { species[speciesKey(n)] = d.species[n]; });
    var forms = {};
    Object.keys(d.forms || {}).forEach(function (n) { forms[speciesKey(n)] = d.forms[n]; });
    var charged = set(d.charged);
    Object.keys(charged).forEach(function (m) { var base = m.match(/^(weather ball|techno blast) /); if (base) charged[base[1]] = true; });
    data = { species: species, cpm: d.cpm || [], fast: set(d.fast), charged: charged, forms: forms };
  }

  function speciesKey(n) { return String(n).toLowerCase().replace(/♀/g, 'f').replace(/♂/g, 'm').replace(/[^a-z0-9]/g, ''); }

  // Can a Pokemon of this species with this max HP have this CP? null when the species is not known (a nickname).
  function possibleCp(name, maxHp, cp) {
    var forms = data.species[speciesKey(name)];
    if (!forms || !data.cpm.length) return null;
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
  function latin(t) { return String(t).replace(/[\u0370-\u04FF]/g, function (c) { return LOOKALIKE[c] || c; }); }

  // What our window writes. Dropped even when the window itself was not found.
  var OWN = /^\s*[✔☐✓✗]|^\s*(NEXT|NAME|SHINY|SHADOW|M[123]|CATCH)\s*\??\s*$|^\s*(DONE - swipe|Reading\.\.\.|Pokemon read|Shiny: check|Tags:|Candy \d|Mega: )/i;

  // Our own floating window is in the captured frames: TextReader.swift finds its coloured border (screen.panel = [x0, y0, x1, y1]).
  // A line inside it is ours, and a line that runs into it is cut off ("West Haven, States"): both are dropped.
  function mask(lines, panel, rects) {
    if (panel && panel.length === 4) rects.push({ x0: panel[0] - 0.012, x1: panel[2] + 0.012, y0: panel[1] - 0.004, y1: panel[3] + 0.004 });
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
  function readCp(seen, rects) {
    var top = seen.filter(function (l) { return mid(l) < 0.3; }), best = 0;
    top.forEach(function (l) {
      var row = top.filter(function (o) { return Math.abs(mid(o) - mid(l)) < 0.015; }).sort(function (a, b) { return a.x - b.x; });
      var m = row.map(function (o) { return o.t; }).join('').replace(/\s+/g, '').match(/^\W*cp(\d{2,5})\W*$/i);
      if (!m) return;
      var x0 = row[0].x, x1 = Math.max.apply(null, row.map(function (o) { return o.x + o.w; }));
      if (rects.some(function (r) { return mid(l) >= r.y0 && mid(l) <= r.y1 && x1 > r.x0 - 0.02 && x0 < r.x1 + 0.02; })) return;
      if (m && String(m[1]).length > String(best || '').length) best = Number(m[1]);
    });
    return best;
  }

  var MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?';
  // Four-digit years only: "12/21/20" is a date with its end covered.
  var DATE = new RegExp('(\\d{1,2}[\\/.\\-]\\d{1,2}[\\/.\\-]\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2} ' + MONTH + ' \\d{4}|' + MONTH + ' \\d{1,2},? \\d{4})', 'i');
  var upper = function (t) { return /[A-Z]{3}/.test(t) && t === t.toUpperCase(); };
  var HEAD = /\b(CAUGHT|HATCHED|TRADED|RECEIVED|RAID|RESEARCH|EGG)\b/;

  // The caught boxes: a heading in capitals ("CAUGHT IN THE ...", hatched, received ...), a place and a date. A traded Pokemon
  // has two ("RECEIVED" and where it first came from); the first origin box is reported, and RECEIVED or TRADED marks it traded.
  function readCaught(seen) {
    var sorted = seen.slice().sort(function (a, b) { return a.y - b.y; });
    var location = sorted.filter(function (l) { return /^\W*LOCATION\W*$/.test(l.t.trim()); })[0];
    var heads = [];
    sorted.forEach(function (l) {
      if (!upper(l.t) || !HEAD.test(l.t) || /GYMS/.test(l.t)) return;   // "GYMS & RAIDS" is a tab, not a box
      var last = heads[heads.length - 1];
      if (!last || mid(l) - mid(last) >= 0.035) heads.push(l);
    });
    if (!heads.length) return null;
    var boxes = heads.map(function (head, i) {
      var next = heads[i + 1], out = { caught: head.t.trim(), place: '', date: '' }, last = head, above = '', above2 = null;
      sorted.forEach(function (l) {
        var gap = mid(l) - mid(head), t = l.t.trim(), m;
        if (l === head || gap < -0.1 || gap > 0.2 || (location && mid(l) >= mid(location)) || (next && mid(l) >= mid(next))) return;
        if (gap <= 0) { if (i === 0 && (m = t.match(DATE))) above = m[1]; return; }
        if ((m = t.match(DATE))) { if (!out.date) out.date = m[1]; t = t.replace(m[1], '').trim(); }
        if (upper(t) && !out.place && mid(l) - mid(last) < 0.035) { out.caught += ' ' + t; last = l; }
        else if (/[A-Za-z]{2},/.test(t) || (out.place.slice(-1) === ',' && /[A-Za-z]{3}/.test(t))) { out.place = (out.place + ' ' + t).trim(); above2 = l; }
        else if (above2 && !out.date && mid(l) - mid(above2) < 0.03 && /^[A-Z][A-Za-z .'-]+$/.test(t) && !upper(t)) { out.place += ' ' + t; above2 = l; }   // "…, United" / "States"
      });
      if (!out.date && heads.length === 1) out.date = above;
      return out;
    });
    var traded = function (b) { return /\b(RECEIVED|TRADED)\b/.test(b.caught); };
    var box = boxes.filter(function (b) { return !traded(b); })[0] || boxes[0];
    box.rank = traded(box) ? 1 : 2;
    if (boxes.some(traded)) box.traded = 'yes';
    return box;
  }

  // One box replaces another as a whole: an origin box beats a RECEIVED box, then the longer (less cut off) one.
  function weight(x) { return (x.rank || 0) * 1000 + String(x.caught || '').length + String(x.place || '').length + (x.date ? 40 : 0); }
  function sameBox(a, b) { var x = String(a.caught || ''), y = String(b.caught || ''); return x.indexOf(y.slice(-12)) >= 0 || y.indexOf(x.slice(-12)) >= 0; }
  function fillBox(to, from) {
    if (from.traded) to.traded = from.traded;
    if (!from.caught) return;
    var take = !to.caught || (from.rank || 0) > (to.rank || 0) || ((from.rank || 0) === (to.rank || 0) && sameBox(to, from) && weight(from) > weight(to));
    if (take) { to.caught = from.caught; to.place = from.place || ''; to.date = from.date || ''; to.rank = from.rank; return; }
    if ((from.rank || 0) === (to.rank || 0) && sameBox(to, from)) {   // the same box again: keep the fuller place, fill a missing date
      if (String(from.place || '').length > String(to.place || '').length) to.place = from.place;
      if (!to.date && from.date) to.date = from.date;
    }
  }

  // Move rows are written "Peck", "Hydro Pump" (a type label such as PSYCHIC is in capitals). Top to bottom.
  function readMoves(seen) {
    var out = { fast: '', charged: [] };
    seen.slice().sort(function (a, b) { return a.y - b.y; }).forEach(function (l) {
      if (l.x > 0.6 || !/[a-z]/.test(l.t) || /\b(G-)?Max\b/i.test(l.t)) return;   // "Max ..." names are Max Moves
      var words = l.t.replace(/weather\s*bonus/i, '').replace(/[\s\d+.]+$/, '').replace(/^[^A-Za-z]+/, '').split(/\s+/);
      for (var i = 0; i < Math.min(2, words.length); i++) {   // the type icon may be read as a short first "word"
        if (i && words[0].length > 2) break;
        var name = words.slice(i).join(' '), k = name.toLowerCase();
        if (data.fast[k] && !out.fast) { out.fast = name; break; }
        if (data.charged[k]) { if (out.charged.indexOf(name) < 0 && out.charged.length < 2) out.charged.push(name); break; }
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
        if (dx < 0.14 && dy < 0.13 && (!best || dx + dy < best.d)) best = { v: v.t, d: dx + dy };
      });
      var field = end === 'Guard' ? 'guardLevel' : end === 'Spirit' ? 'spiritLevel' : 'maxAttackLevel';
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
    if (has(seen, /^\W*purify\b|\bshadow\s*bonus\b/i) || moves.indexOf('Frustration') >= 0) out.shadow = 'yes';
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
    return x1 < 0.25 ? null : [0.075, y - 0.016, x1, y + 0.016];
  }

  // px: RGB of a 200 x 24 grid over the region, row by row. Columns of one circle's colour make a run as wide as a circle.
  // -> {level, total} as seen, or null when it is not a row of at least two evenly spaced circles.
  function megaCircles(px, region) {
    var cols = 200, rows = 24, runs = [], run = null;
    for (var x = 0; x <= cols; x++) {
      var grey = 0, red = 0;
      for (var y = 0; x < cols && y < rows; y++) {
        var i = (y * cols + x) * 3, hi = Math.max(px[i], px[i + 1], px[i + 2]), lo = Math.min(px[i], px[i + 1], px[i + 2]);
        if (hi - lo > 70) red++;
        else if (hi - lo <= 12 && lo >= 190 && hi <= 228) grey++;
      }
      if (grey + red >= rows * 0.2) { run = run || { from: x, to: x, grey: 0, red: 0 }; run.to = x; run.grey += grey; run.red += red; }
      else if (run && (x - run.to > 3 || x === cols)) { runs.push(run); run = null; }   // the white sign may thin a column or two
    }
    if (run) runs.push(run);
    var width = (region[2] - region[0]) / cols;
    var circles = runs.filter(function (r) { var w = (r.to - r.from + 1) * width; return w >= 0.035 && w <= 0.07; });
    if (circles.length < 2 || circles.length !== runs.filter(function (r) { return r.to - r.from > 3; }).length) return null;
    var steps = circles.slice(1).map(function (c, i) { return (c.from + c.to - circles[i].from - circles[i].to) / 2; });
    if (Math.max.apply(null, steps) - Math.min.apply(null, steps) > 4) return null;
    return { level: circles.filter(function (c) { return c.red > c.grey; }).length, total: circles.length };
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
      if (/\bcandy\b/i.test(t)) field = /\bXL\b/i.test(t) || below(l, /^XL$/i) ? 'candyXL' : 'candy';
      else if (/mega\s*energy|^energy$/i.test(t)) field = 'mega';
      if (!field) return;
      var n = number(l);
      if (field === 'mega') {
        var name = t.replace(/\s*(mega\s*)?energy.*$/i, '').replace(/\s*mega$/i, '').trim().toUpperCase();
        mega.push({ name: name, n: n });
      } else if (n && out[field] === undefined) out[field] = n;
    });
    if (mega.length) out.mega = mega.sort(function (a, b) { return a.name < b.name ? -1 : 1; });
  }

  // "FROSLASS 30; GLALIE 50"; a label without a number is left with "?", one label without a name is its number alone.
  function megaText(list) {
    return (list || []).map(function (e) { return e.name ? e.name + ' ' + (e.n || '?') : e.n; }).filter(Boolean).join('; ');
  }
  function fillMega(to, from) {
    (from.mega || []).forEach(function (e) {
      to.mega = to.mega || [];
      var had = to.mega.filter(function (o) { return o.name === e.name; })[0];
      if (!had) to.mega.push({ name: e.name, n: e.n });
      else if (e.n.length > had.n.length) had.n = e.n;
    });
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
      if (!out.hp && (m = t.match(/(\d{1,3})\s*\/\s*(\d{1,3})\s*HP\b/i))) { out.hp = m[1] + ' / ' + m[2]; hpLine = l; }
      if (!out.weight && (m = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i))) out.weight = m[1].replace(',', '.') + 'kg';
      if (!out.height && (m = t.match(/(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*m\b/i))) out.height = m[1].replace(',', '.') + 'm';
      if (!out.candyName && (m = t.match(/([A-Za-z][A-Za-z.'♀♂-]+)\s+CANDY\b/i))) out.candyName = m[1].toUpperCase();
      if (/\bnew\s*attack\b/i.test(t)) out.attackEnd = true;
    });
    if (hpLine) {   // the name is the centred line just above the HP bar; without HP there is no name
      var best = null;
      seen.forEach(function (l) {
        var gap = mid(hpLine) - mid(l);
        if (gap < 0.012 || gap > 0.1 || Math.abs(l.x + l.w / 2 - 0.5) > 0.2 || !cleanName(l.t)) return;
        if (!best || gap < best.gap) best = { gap: gap, name: cleanName(l.t) };
      });
      if (best) out.name = best.name;
    }
    readCounts(seen, out);
    var cp = readCp(seen, rects);
    // An impossible CP (cut off by a window, misread) is not a CP.
    if (cp && out.name && possibleCp(out.name, Number(out.hp.split('/')[1]), cp) === false) out.badCp = cp;
    else if (cp) out.cp = cp;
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
      if (name) out.event = name.t.trim();
    }
    var region = screen && screen.circles && megaRegion(lines);
    if (region && !rects.some(function (r) { return r.x0 < region[2] && r.x1 > region[0] && r.y0 < region[3] && r.y1 > region[1]; })) {
      var circles = megaCircles(screen.circles, region);
      if (circles) out.megaLevel = circles.level + '/' + circles.total;
    }
    // A location card is the only sign of a special background that is text: a guess for the owner to confirm, never a fact.
    if (has(seen, /^\W*LOCATION\W*$/)) out.locationCard = 'yes';
    var forms = out.name && out.types && data.forms[speciesKey(out.name)];
    var form = forms && forms[out.types.toLowerCase().split(' / ').sort().join('/')];
    if (form && form !== 'normal') out.form = form;
    // A filled (gold) favourite star, measured by TextReader.swift: only on the top of the page, not under our window, and
    // only when the gold is a shape inside the rectangle, not a gold background. No gold says nothing.
    var starHidden = rects.some(function (r) { return r.x0 < STAR.x1 && r.x1 > STAR.x0 && r.y0 < STAR.y1 && r.y1 > STAR.y0; });
    if (screen && out.name && out.hp && !starHidden && screen.gold > 0.06 && screen.gold < 0.5 && screen.around < 0.03) out.favorite = 'yes';
    var badge = seen.filter(function (l) { return /^\W*(dynamax|gigantamax)\W*$/i.test(l.t); })[0];
    if (badge) out.dmax = badge.t.replace(/[^A-Za-z]/g, '').toLowerCase();
    else if (max.maxAttack) out.dmax = /^G-/i.test(max.maxAttack) ? 'gigantamax' : 'dynamax';
    if (max.maxAttack || max.guardLevel || max.spiritLevel) out.attackEnd = true;   // the tiles are below the moves
    var caught = readCaught(seen);
    if (caught) {
      out.attackEnd = true;   // the box is below the moves
      Object.keys(caught).forEach(function (f) { if (caught[f]) out[f] = caught[f]; });
    }
    return out;
  }

  function compatible(a, b) { return !a || !b || a === b; }
  function movesDone(x) { return !!x.fast && !!x.charged && (x.charged.length === 2 || !!x.attackEnd); }
  function caughtDone(x) { return !!x.caught && !!(x.date || x.place); }
  function maxDone(x) { return !x.dmax || (!!x.maxAttackLevel && !!x.guardLevel && !!x.spiritLevel); }

  // A CP with digits lost ("180" for 1802, "44" for 448).
  function cutOff(a, b) {
    a = String(a); b = String(b);
    if (a.length > b.length) { var t = a; a = b; b = t; }
    for (var i = 0, j = 0; j < b.length && i < a.length; j++) if (a[i] === b[j]) i++;
    return i === a.length;
  }

  // Is this frame another Pokemon than the one shown?
  function differs(r) {
    if (['name', 'hp', 'weight', 'height', 'candyName', 'fast', 'dmax'].some(function (f) { return r[f] && shown[f] && r[f] !== shown[f]; })) return true;
    if (r.cp && shown.cp && r.cp !== shown.cp && !cutOff(r.cp, shown.cp)) return true;
    if (r.date && shown.date && r.date !== shown.date && r.rank === shown.rank && sameBox(shown, r)) return true;
    var all = (shown.charged || []).slice();
    (r.charged || []).forEach(function (m) { if (all.indexOf(m) < 0) all.push(m); });
    return all.length > 2;
  }

  // Copies what `from` knows and `to` does not.
  function fill(to, from) {
    ['weight', 'height', 'candyName', 'fast', 'attackEnd', 'event', 'megaLevel', 'dmax', 'maxAttack', 'maxAttackLevel', 'guardLevel', 'spiritLevel', 'maxLevelText', 'lucky', 'shadow', 'powerUp', 'purified', 'types', 'form', 'size', 'record', 'favorite', 'locationCard'].forEach(function (f) { if (!to[f] && from[f]) to[f] = from[f]; });
    ['candy', 'candyXL'].forEach(function (f) { if (from[f] && String(from[f]).length > String(to[f] || '').length) to[f] = from[f]; });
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
    return [x.name, x.cp, x.hp, x.weight, x.height, x.fast, c[0], c[1], x.caught, x.place, x.date, x.candy, x.candyXL, x.megaEnergy,
      x.dmax || 'none', x.maxAttack, x.maxAttackLevel, x.guardLevel, x.spiritLevel, x.maxLevelText,
      x.canEvolve, x.lucky, x.shadow, x.purified, x.shiny, x.background || (x.locationCard ? 'maybe' : ''), x.costume,
      x.types, x.form, x.size, x.record, x.favorite, x.traded, x.megaLevel, x.event].map(function (v) {
      v = String(v || '');
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }).join(',');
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
      x.costume === 'yes' && 'costume', x.favorite && 'favorite', x.event && 'event'].filter(Boolean).join(', ');
  }

  function view() {
    var x = visit || shown, c = shown.charged || [];
    return {
      name: shown.name || '', cp: shown.cp || 0, hp: shown.hp || '', weight: shown.weight || '', height: shown.height || '',
      moves: [shown.fast].concat(c).filter(Boolean).join(' / '), movesDone: movesDone(shown),
      caught: shown.caught || '', place: shown.place || '', date: shown.date || '', caughtDone: caughtDone(shown),
      dmax: shown.dmax || '', maxMoves: maxText(shown), maxDone: maxDone(shown),
      candy: shown.candy || '', candyXL: shown.candyXL || '', mega: megaText(shown.mega), megaLevel: shown.megaLevel || '', tags: tags(shown),
      done: complete(), count: reads.length, reads: reads
    };
  }

  // Raw text of a part of the screen, for the event log: it shows why something was not read.
  function note(tag, lines, from, to) {
    if (seenDebug[tag]) return;
    seenDebug[tag] = true;
    debug.push(tag + ': ' + lines.filter(function (l) { return mid(l) >= from && mid(l) < to; })
      .map(function (l) { return '"' + l.t + '"@' + [l.x, l.y, l.w].map(function (n) { return n.toFixed(2); }).join(','); }).join(' | '));
  }

  // Puts the Pokemon shown into the list, or finds it there.
  function commit() {
    var x = shown;
    visit = reads.filter(function (o) {
      return o.name === x.name && o.hp === x.hp && compatible(o.weight, x.weight) && compatible(o.height, x.height) &&
        (o.cp === x.cp || (o.weight && o.weight === x.weight && o.height && o.height === x.height && cutOff(o.cp, x.cp)));
    })[0];
    var before = visit && csvRow(visit);
    if (visit) { if (String(x.cp).length < String(visit.cp).length) x.cp = visit.cp; fill(x, visit); }
    else { visit = { id: Date.now().toString(36) + '-' + reads.length, name: x.name, cp: x.cp, hp: x.hp }; reads.push(visit); note('top of ' + x.name + ' ' + x.cp, lastLines, 0, 0.22); }
    keep(before);
  }

  function keep(before) {
    visit.cp = shown.cp;
    fill(visit, shown);
    if (csvRow(visit) !== before) debug.push('read: ' + csvRow(visit));
  }

  // A Pokemon left before STABLE full reads agreed (or a stopped stream) is still kept: `min` full reads, or its moves or caught box.
  function leave(min) {
    if (visit || !shown.name || !shown.hp) return;
    if (shown.cp && (hits >= min || shown.fast || shown.caught)) commit();
    else debug.push('not kept: ' + shown.name + ' ' + (shown.cp || 'no CP') + ' ' + shown.hp + ' (' + hits + ' full reads)');
  }

  function flush() {
    debug = [];
    cropFor = null;
    leave(1);
    return result();
  }

  var lastLines = [];
  function feed(lines, width, height, screen) {
    var r = parse(lines, width, height, screen);
    lastLines = lines;
    debug = [];
    cropFor = null;
    if (r.name && r.hp && !r.cp) note('no CP for ' + r.name + ' ' + r.hp + (r.badCp ? ' (read ' + r.badCp + ', impossible)' : ''), lines, 0, 0.22);
    if (r.caught && shown.name) note('caught box of ' + shown.name + ' ' + shown.cp, lines, 0, 1);
    if (!Object.keys(r).length) return result();   // a transition or another screen: keep what is shown
    if (differs(r)) {   // never carry anything over to another Pokemon
      leave(2);
      shown = {}; key = ''; hits = 0; visit = null;
    }
    // Moves and the caught box are only kept once the top of this Pokemon (name, HP) has been seen.
    if (!shown.name && !(r.name && r.hp)) return result();
    var before = visit && csvRow(visit);
    ['name', 'hp'].forEach(function (f) { if (r[f]) shown[f] = r[f]; });
    if (r.cp && String(r.cp).length >= String(shown.cp || '').length) shown.cp = r.cp;
    fill(shown, r);
    if (r.name && r.cp && r.hp) {
      var k = r.name + '|' + r.hp;
      if (k !== key) { key = k; hits = 0; }
      hits++;
      if (hits >= STABLE && !visit) { commit(); before = csvRow(visit); }
    }
    if (visit) {
      keep(before);
      // A picture of the model, from a top view; taken again while our window covers it.
      var id = visit.id;
      if (!tagPass && r.name && r.hp && r.cp && cropped[id] !== 'clean') {
        var covered = masked.some(function (m) { return m.x0 < MODEL.x1 && m.x1 > MODEL.x0 && m.y0 < MODEL.y1 && m.y1 > MODEL.y0; });
        if (!covered || !cropped[id]) { cropped[id] = covered ? 'covered' : 'clean'; cropFor = id; }
      }
    }
    return result();
  }

  function result() {
    var v = view();
    v.debug = debug;
    if (cropFor !== null) v.cropFor = cropFor;
    // True once per Pokemon, when its strip first shows nothing missing: the app plays a sound then.
    if (v.done && !dinged[visit.id]) v.ding = dinged[visit.id] = true;
    return v;
  }

  // The owner's answer for one read of the list: value 'yes', 'no' or '' (unknown again).
  function setFlag(id, flag, value) {
    var x = reads.filter(function (o) { return o.id === id; })[0];
    if (!x || OWNER_FLAGS.indexOf(flag) < 0) return false;
    if (value === 'yes' || value === 'no') x[flag] = value;
    else delete x[flag];
    if (flag === 'lucky' || flag === 'purified') { if (x === visit) { if (x[flag]) shown[flag] = x[flag]; else delete shown[flag]; } }
    return true;
  }

  // 'tag:shiny' and so on: a tag pass only needs name, CP and HP.
  function setMode(mode) { tagPass = /^tag/.test(String(mode)); }

  // The reads as text, to keep them over an app restart.
  function save() { return JSON.stringify({ reads: reads, cropped: cropped, dinged: dinged }); }
  function load(json) {
    var d;
    try { d = JSON.parse(json); } catch (e) { return false; }
    if (!d || !Array.isArray(d.reads)) return false;
    reads = d.reads; cropped = d.cropped || {}; dinged = d.dinged || {}; shown = {}; key = ''; hits = 0; visit = null;
    return true;
  }

  // The floating window: two thin lines of marks ('✔' read, '☐' still missing, '–' the Pokemon has none, '?' cannot be
  // read), cells apart by a tab, "|value" where the value is shown; one big "NEXT" when nothing is missing. Full details
  // are in the app and in the copied list. No line matches what parse() looks for, in case the mask misses.
  function cells(x) {
    var mark = function (ok) { return ok === null ? '– ' : ok ? '✔ ' : '☐ '; };
    var top = [mark(!!x.name) + 'NAME' + (x.name ? '|' + x.name : ''), mark(!!x.cp) + 'CP', mark(!!x.hp) + 'HP'];
    if (tagPass) return [top];
    // Not a Shadow only once its page was passed from POWER UP down to the moves: PURIFY sits between them.
    var shadow = x.shadow ? 'YES' : x.powerUp && x.fast ? 'NO' : '';
    var n = (x.charged || []).length;
    top.push('? SHINY', mark(!!shadow) + 'SHADOW' + (shadow ? '|' + shadow : ''));
    var low = [mark(!!x.fast) + 'M1', mark(n > 0) + 'M2', mark(n > 1 ? true : movesDone(x) ? null : false) + 'M3',
      mark(caughtDone(x)) + 'CATCH', mark(!!x.candy) + 'CANDY'];
    if (x.dmax) low.push(mark(maxDone(x)) + 'MAX');
    return [top, low];
  }
  function complete() {
    return !!visit && cells(visit).every(function (row) { return row.every(function (c) { return c.charAt(0) !== '☐'; }); });
  }

  function panel(mode) {
    if (mode === 'ivs') return ['IV reading is not built yet'];
    return complete() ? ['✓ NEXT'] : cells(visit || shown).map(function (row) { return row.join('\t'); });
  }

  function text() {
    return ['name,cp,hp,weight,height,move1,move2,move3,caught,place,date,candy,candyXL,megaEnergy,dmax,maxAttack,maxAttackLevel,guardLevel,spiritLevel,maxLevelText,canEvolve,lucky,shadow,purified,shiny,background,costume,types,form,size,record,favorite,traded,megaLevel,event'].concat(reads.map(csvRow)).join('\n');
  }

  return { megaRegion: megaRegion, flush: flush, setData: setData, setFlag: setFlag, setMode: setMode, save: save, load: load, possibleCp: possibleCp, parse: parse, feed: feed, view: view, panel: panel, text: text };
}
if (typeof module !== 'undefined') module.exports = createReader;
