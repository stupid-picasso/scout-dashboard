// Turns the text Apple Vision sees on a Pokemon GO detail screen into reads. Runs natively in JavaScriptCore (it must work while the app
// is in the background) and in Node (scripts/test_ios_reader.js).
// A line is {t, x, y, w, h}: text and box as fractions of the frame, origin top-left.
function createReader() {
  var TOP = 0.06;          // status bar and Dynamic Island: everything above this is ignored
  var STABLE = 3;          // full reads (name, CP, HP) that must agree
  var PIP_ASPECT = 0.8;    // height / width of our floating window (600 x 480, see ReaderPanel.swift)
  var shown = {}, key = '', hits = 0, visit = null, reads = [];
  var data = { species: {}, cpm: [], fast: {}, charged: {}, forms: {} };
  // Where the favourite star is looked for (top right). TextReader.swift samples the same rectangle. Position not yet checked on a phone.
  var STAR = { x0: 0.84, x1: 0.96, y0: 0.065, y1: 0.135 };
  var debug = [], seenDebug = {}, cropped = [], cropFor = null, masked = [];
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
    data = { species: species, cpm: d.cpm || [], fast: set(d.fast), charged: set(d.charged), forms: forms };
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

  // Our own floating window is in the captured frames. Its first and last line ("PROFESSOR READER", "PROFESSOR FOOTER") span 90%
  // of its width, so either one gives the whole rectangle; every line inside it is dropped.
  function mask(lines, width, height, rects) {
    rects = rects || [];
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
  var DATE = new RegExp('(\\d{1,2}[\\/.\\-]\\d{1,2}[\\/.\\-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2} ' + MONTH + ' \\d{4}|' + MONTH + ' \\d{1,2},? \\d{4})', 'i');
  var upper = function (t) { return /[A-Z]{3}/.test(t) && t === t.toUpperCase(); };

  // The caught box: a heading in capitals ("CAUGHT IN THE ...", hatched, raid ...), a place and a date.
  function readCaught(seen) {
    var sorted = seen.slice().sort(function (a, b) { return a.y - b.y; });
    var head = sorted.filter(function (l) { return upper(l.t) && /\b(CAUGHT|HATCHED|TRADED|RAID|RESEARCH|EGG)\b/.test(l.t); })[0];
    if (!head) return null;
    var out = { caught: head.t.trim(), place: '', date: '' }, last = head;
    var location = sorted.filter(function (l) { return /^LOCATION\b/.test(l.t.trim()) && mid(l) > mid(head); })[0];
    sorted.forEach(function (l) {
      var gap = mid(l) - mid(head), t = l.t.trim(), m;
      if (l === head || gap < -0.1 || gap > 0.2 || (location && mid(l) >= mid(location))) return;
      if ((m = t.match(DATE))) { if (!out.date) out.date = m[1]; t = t.replace(m[1], '').trim(); }
      if (gap <= 0) return;
      if (upper(t) && !out.place && mid(l) - mid(last) < 0.035) { out.caught += ' ' + t; last = l; }
      else if (/[A-Za-z]{2},/.test(t) || (out.place.slice(-1) === ',' && /[A-Za-z]{3}/.test(t))) out.place = (out.place + ' ' + t).trim();
    });
    return out;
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
    if (has(seen, /^\W*purify\b/i) || moves.indexOf('Frustration') >= 0) out.shadow = 'yes';
    if (moves.indexOf('Return') >= 0) out.purified = 'yes';
  }

  // Candy, candy XL and mega energy: the number written just above its label ("SWABLU CANDY", "... CANDY XL", "... MEGA ENERGY").
  function readCounts(seen, out) {
    var below = function (l, re) {   // the second line of a label that wraps
      return seen.some(function (o) { var gap = mid(o) - mid(l); return gap > 0 && gap < 0.03 && Math.abs(o.x + o.w / 2 - l.x - l.w / 2) < 0.12 && re.test(o.t.trim()); });
    };
    seen.forEach(function (l) {
      var t = l.t.trim(), field = '';
      if (/\bcandy\b/i.test(t)) field = /\bXL\b/i.test(t) || below(l, /^XL$/i) ? 'candyXL' : 'candy';
      else if (/mega\s*energy|^energy$/i.test(t)) field = 'megaEnergy';
      if (!field || out[field] !== undefined) return;
      var best = null;
      seen.forEach(function (o) {
        var gap = mid(l) - mid(o), m = o.t.trim().match(/^\D{0,2}?(\d[\d,]*)$/);
        if (!m || gap < 0.008 || gap > 0.06 || Math.abs(o.x + o.w / 2 - l.x - l.w / 2) > 0.13) return;
        if (!best || gap < best.gap) best = { gap: gap, n: m[1].replace(/,/g, '') };
      });
      if (best) out[field] = best.n;
    });
  }

  // One frame -> the fields that are visible: name, cp, hp, weight, height, candyName, candy, candyXL, megaEnergy, fast, charged,
  // attackEnd, caught, place, date.
  function parse(lines, width, height, star) {
    var out = {}, hpLine = null, m, rects = [];
    masked = rects;
    var seen = mask(lines, width || 1206, height || 2622, rects).filter(function (l) { return mid(l) >= TOP; });
    seen.forEach(function (l) {
      var t = String(l.t).trim();
      if (!out.hp && (m = t.match(/(\d{1,3})\s*\/\s*(\d{1,3})\s*HP\b/i))) { out.hp = m[1] + ' / ' + m[2]; hpLine = l; }
      if (!out.weight && (m = t.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i))) out.weight = m[1].replace(',', '.') + 'kg';
      if (!out.height && (m = t.match(/(?:^|[^\d.,])(\d+[.,]\d+)\s*m\b/i))) out.height = m[1].replace(',', '.') + 'm';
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
    // A location card is the only sign of a special background that is text: a guess for the owner to confirm, never a fact.
    if (has(seen, /^LOCATION$/)) out.locationCard = 'yes';
    var forms = out.name && out.types && data.forms[speciesKey(out.name)];
    var form = forms && forms[out.types.toLowerCase().split(' / ').sort().join('/')];
    if (form && form !== 'normal') out.form = form;
    // A filled (gold) favourite star, measured by TextReader.swift: only on the top of the page, not under our window, and
    // only when the gold is a shape inside the rectangle, not a gold background. No gold says nothing.
    var starHidden = rects.some(function (r) { return r.x0 < STAR.x1 && r.x1 > STAR.x0 && r.y0 < STAR.y1 && r.y1 > STAR.y0; });
    if (star && out.name && out.hp && !starHidden && star.gold > 0.06 && star.gold < 0.5 && star.around < 0.03) out.favorite = 'yes';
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

  // Is this frame another Pokemon than the one shown?
  function differs(r) {
    if (['name', 'cp', 'hp', 'weight', 'height', 'candyName', 'date', 'fast', 'dmax'].some(function (f) { return r[f] && shown[f] && r[f] !== shown[f]; })) return true;
    var all = (shown.charged || []).slice();
    (r.charged || []).forEach(function (m) { if (all.indexOf(m) < 0) all.push(m); });
    return all.length > 2;
  }

  // Copies what `from` knows and `to` does not.
  function fill(to, from) {
    ['weight', 'height', 'candyName', 'candy', 'candyXL', 'megaEnergy', 'fast', 'caught', 'place', 'date', 'attackEnd', 'dmax', 'maxAttack', 'maxAttackLevel', 'guardLevel', 'spiritLevel', 'maxLevelText', 'lucky', 'shadow', 'purified', 'types', 'form', 'size', 'record', 'favorite', 'locationCard'].forEach(function (f) { if (!to[f] && from[f]) to[f] = from[f]; });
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
      x.canEvolve, x.lucky, x.shadow, x.purified, x.shiny, x.background, x.costume,
      x.types, x.form, x.size, x.record, x.favorite].map(function (v) {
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

  function view() {
    var x = visit || shown, c = shown.charged || [];
    return {
      name: shown.name || '', cp: shown.cp || 0, hp: shown.hp || '', weight: shown.weight || '', height: shown.height || '',
      moves: [shown.fast].concat(c).filter(Boolean).join(' / '), movesDone: movesDone(shown),
      caught: shown.caught || '', place: shown.place || '', date: shown.date || '', caughtDone: caughtDone(shown),
      dmax: shown.dmax || '', maxMoves: maxText(shown), maxDone: maxDone(shown),
      done: !!visit && movesDone(x) && caughtDone(x) && maxDone(x), count: reads.length, reads: reads
    };
  }

  // Raw text of a part of the screen, for the event log: it shows why something was not read.
  function note(tag, lines, from, to) {
    if (seenDebug[tag]) return;
    seenDebug[tag] = true;
    debug.push(tag + ': ' + lines.filter(function (l) { return mid(l) >= from && mid(l) < to; })
      .map(function (l) { return '"' + l.t + '"@' + [l.x, l.y, l.w].map(function (n) { return n.toFixed(2); }).join(','); }).join(' | '));
  }

  function feed(lines, width, height, star) {
    var r = parse(lines, width, height, star);
    debug = [];
    cropFor = null;
    if (r.name && r.hp && !r.cp) note('no CP for ' + r.name + ' ' + r.hp + (r.badCp ? ' (read ' + r.badCp + ', impossible)' : ''), lines, 0, 0.22);
    if (r.caught && shown.name) note('caught box of ' + shown.name + ' ' + shown.cp, lines, 0, 1);
    if (!Object.keys(r).length) return result();   // a transition or another screen: keep what is shown
    if (differs(r)) {   // never carry anything over to another Pokemon
      shown = {}; key = ''; hits = 0; visit = null;
    }
    // Moves and the caught box are only kept once the top of this Pokemon (name, HP) has been seen.
    if (!shown.name && !(r.name && r.hp)) return result();
    var before = visit && csvRow(visit);
    ['name', 'cp', 'hp'].forEach(function (f) { if (r[f]) shown[f] = r[f]; });
    fill(shown, r);
    if (r.name && r.cp && r.hp) {
      var k = r.name + '|' + r.cp + '|' + r.hp;
      if (k !== key) { key = k; hits = 0; visit = null; before = null; }
      hits++;
      if (hits === STABLE) {
        visit = reads.filter(function (x) {
          return x.name === r.name && x.cp === r.cp && x.hp === r.hp && compatible(x.weight, shown.weight) && compatible(x.height, shown.height);
        })[0];
        if (visit) { before = csvRow(visit); fill(shown, visit); }
        else { visit = { name: r.name, cp: r.cp, hp: r.hp }; reads.push(visit); note('top of ' + k, lines, 0, 0.22); }
      }
    }
    if (visit) {
      fill(visit, shown);
      if (csvRow(visit) !== before) debug.push('read: ' + csvRow(visit));
      // A picture of the model, from a top view; taken again while our window covers it.
      var index = reads.indexOf(visit);
      if (r.name && r.hp && r.cp && cropped[index] !== 'clean') {
        var covered = masked.some(function (m) { return m.x0 < MODEL.x1 && m.x1 > MODEL.x0 && m.y0 < MODEL.y1 && m.y1 > MODEL.y0; });
        if (!covered || !cropped[index]) { cropped[index] = covered ? 'covered' : 'clean'; cropFor = index; }
      }
    }
    return result();
  }

  function result() {
    var v = view();
    v.debug = debug;
    if (cropFor !== null) v.cropFor = cropFor;
    return v;
  }

  // The owner's answer for one read of the list: value 'yes', 'no' or '' (unknown again).
  function setFlag(index, flag, value) {
    var x = reads[index];
    if (!x || OWNER_FLAGS.indexOf(flag) < 0) return false;
    if (value === 'yes' || value === 'no') x[flag] = value;
    else delete x[flag];
    if (flag === 'lucky' || flag === 'purified') { if (x === visit) { if (x[flag]) shown[flag] = x[flag]; else delete shown[flag]; } }
    return true;
  }

  // The floating window between its header and footer: a checklist. No line matches what parse() looks for, in case the mask misses.
  function panel(mode) {
    if (mode === 'ivs') return ['IV reading is not built yet'];
    var v = view();
    var row = function (label, value, done) { return (done ? '✔ ' : '☐ ') + label + (value ? '  ' + value : ''); };
    var max = v.dmax ? [row(v.dmax === 'gigantamax' ? 'Gigantamax' : 'Dynamax', v.maxMoves, v.maxDone)] : [];
    return [
      row('Name', v.name, v.name), row('Combat power', v.cp || '', v.cp), row('Health', v.hp.replace(' / ', ' of '), v.hp),
      row('Moves', v.moves, v.movesDone), row('Caught', v.date || v.place || v.caught.toLowerCase(), v.caughtDone)
    ].concat(max, [
      v.done ? 'DONE - swipe to next' : 'Reading...', 'Pokemon read: ' + v.count
    ]);
  }

  function text() {
    return ['name,cp,hp,weight,height,move1,move2,move3,caught,place,date,candy,candyXL,megaEnergy,dmax,maxAttack,maxAttackLevel,guardLevel,spiritLevel,maxLevelText,canEvolve,lucky,shadow,purified,shiny,background,costume,types,form,size,record,favorite'].concat(reads.map(csvRow)).join('\n');
  }

  return { setData: setData, setFlag: setFlag, possibleCp: possibleCp, parse: parse, feed: feed, view: view, panel: panel, text: text };
}
if (typeof module !== 'undefined') module.exports = createReader;
