#!/usr/bin/env node
/**
 * build_meta_list.js - the app's own meta list per league / cup, written to data/meta_signals.json.
 *
 * For each open league (Great, Ultra, Little, Master) and each live cup in data/feed.json that has a PvPoke ranking, it takes the
 * PvPoke ranking (score, tier), narrows it to the cup's eligible species by PvPoke's own cup rules (gamemaster.json `cups`: an
 * `include` type filter means "has AT LEAST ONE of these types"; `exclude` lists tags / ids / types), fights every pair in the pool with
 * the app's 1v1 simulator (pokemon-mechanics.js: pvpSimFighter + pvpSimulate) and ranks the 150 best of them by a meta-weighted rating
 * (see roundRobin: four shield cases, the 250 best PvPoke species as opponents, weight 1/sqrt(PvPoke rank)). The result is a SECONDARY
 * hint next to PvPoke's tier, never a replacement: the simulator ignores switching, team synergy, form changes and IV spreads (about 91%
 * 1v1 agreement with PvPoke; rank correlation 0.3 to 0.9 per list). PvPoke's own six score parts explain its top-150 order only to
 * about 0.5 (Great) and 0.7 (Ultra), so a much higher correlation is not reachable with a 1v1 model.
 *
 * The 1v1 rating is then blended with a bounded team / switching approximation (see switchingScores): a 3v3-style estimate in which the
 * ranked fighter joins two random meta partners against random meta teams (shield-aware, the loser spends a shield, the next fighter is
 * the best 1v1 matchup, hit points carry over), plus a "safe swap" part (few bad losses at 1v1 shields) and a closer part (0v0 wins). It
 * is lazy (only the fights a team asks for are simulated) and costs about the same again as the 1v1 pass. On the 2026-12-18 PvPoke
 * rankings it moved rank correlation by about +0.01 (Great, Ultra) to +0.03 (Little); it is a small step, not a different model.
 *
 * A fourth part, the matchup edge (edgeScores), reads PvPoke's own "counters" lists of the other ranked species: a species they list as a counter
 * beats what PvPoke ranks high. Measured on held-out species (5 folds, weight 1): Great 0.46 -> 0.53, Ultra 0.51 -> 0.60, Little 0.73 -> 0.76,
 * Master 0.89 -> 0.90, Holiday 0.67 -> 0.69. The ceiling is well below 1: the gain is agreement with PvPoke, partly because PvPoke's results go in.
 *
 * "PvPoke moved up / down" is the change of PvPoke's own score / tier since the last committed list (or TIER_TRENDS on the first run).
 * It is NOT player usage: no verified usage source exists.
 *
 * Usage (a PvPoke checkout layout under --src: gamemaster.json and rankings/<cup>/overall/rankings-<cp>.json):
 *   node scripts/build_meta_list.js --src <dir> [--feed data/feed.json] [--prev data/meta_signals.json] [--out data/meta_signals.json]
 *                                   [--asof YYYY-MM-DD] [--report body.md]
 *   node scripts/build_meta_list.js --urls [--feed data/feed.json]     (prints the PvPoke files to download, one "path url" per line)
 */
const fs = require('fs');
const path = require('path');
const { loadMechanicsContext } = require('./lib/testkit');

const RAW = 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/';
const CAVEAT = 'Sim = our own simulation (1v1 blended with a rough team and switching estimate): a hint only, ignores real team synergy, form changes and IV spreads. PvPoke moved = PvPoke’s own score or tier changed, not player usage. The sim also blends in PvPoke’s published counter lists (the matchup edge), so it agrees with PvPoke partly by construction: it is not an independent check.';
const OPEN = [['great', 'all', 1500], ['ultra', 'all', 2500], ['little', 'little', 500], ['master', 'all', 10000]];
const POOL_MAX = 150;        // species ranked per list (the app's own sim pools are 150 too)
const OPP_MAX = 250;         // opponents fought: the 250 best PvPoke species (a wider meta than the ranked 150; 400 gave no gain)
const OPP_EXP = 0.5;         // an opponent counts 1 / (PvPoke rank) ^ OPP_EXP: PvPoke scores against the meta, not 150 equal species
const TOP_PV = 40, TOP_SIM = 15;   // rows kept: the 40 best by PvPoke rank plus the 15 best by sim rank
const DISAGREE = 15;         // |sim rank - PvPoke rank| at or above this, with the species in the top DISAGREE_TOP of either ranking, is a candidate
const DISAGREE_TOP = 25;     // a real meta pick: top 25 by PvPoke or by sim
const DISAGREE_SHARE = 0.1;  // at most this share of a list's rows is flagged (the biggest gaps first): the sim is only a hint (rank correlation 0.3 to 0.9)
const TREND_MIN = 2;         // PvPoke score points that count as "moved"
const TREND_DAYS = 28;       // TIER_TRENDS fallback: only changes this recent
// Shield cases, from the ranked Pokemon's side (mine, theirs): PvPoke's own score parts are closers 0v0, leads 1v1, attackers 0v1 and
// chargers/switches 2v1 (each matched its part best in the simulator, 0.5 to 0.9); the plain 0v0/1v1/2v2 mix ranked Great at 0.27.
const CASES = [[0, 0], [1, 1], [0, 1], [2, 1]];
// Species whose battle form changes mid-fight; the simulator does not model most of them, so they never raise a disagreement.
const FORM_BASES = ['morpeko', 'aegislash', 'mimikyu', 'minior', 'cramorant', 'darmanitan', 'wishiwashi', 'eiscue', 'palafin', 'meloetta', 'zacian', 'zamazenta', 'terapagos', 'ogerpon', 'dudunsparce', 'castform', 'cherrim', 'shaymin', 'giratina', 'greninja'];
// Team / switching blend (z-scored parts added to the z-scored 1v1 rating). Measured on 9 PvPoke lists, see switchingScores.
const SW = { team: 0.3, bad: 0.2, close: 0.2, edge: 1, teams: 1500, partnerExp: 1, oppExp: 0.75, seed: 11, badBelow: 300, shields: [[2, 2], [1, 1], [0, 0]] };
const TIER_SHARES = [0.04, 0.11, 0.20];
const TIER_ORDER = { S: 0, A: 1, B: 2, C: 3 };

const baseOf = id => String(id).replace(/_shadow$/, '');
const r1 = x => Math.round(x * 10) / 10;

// Score cut-offs (S, A, B) of a whole ranking: the lowest score inside each top share of its species (as import_pvp_tier_data.tier_cuts).
function tierCuts(rows) {
  const best = new Map();
  rows.forEach(r => { if (r.score == null) return; const b = baseOf(r.speciesId); best.set(b, Math.max(best.get(b) || 0, r.score)); });
  const scores = [...best.values()].sort((a, b) => b - a), n = scores.length, cuts = [];
  if (!n) return [Infinity, Infinity, Infinity];
  let acc = 0;
  TIER_SHARES.forEach(sh => { acc += sh; cuts.push(scores[Math.max(1, Math.floor(n * acc + 0.5)) - 1]); });
  return cuts;
}
const tierFor = (score, cuts) => (score >= cuts[0] ? 'S' : score >= cuts[1] ? 'A' : score >= cuts[2] ? 'B' : 'C');

// PvPoke cup rule check. A rule is { filterType, values, leagues? }; `type` matches when the species has AT LEAST ONE listed type.
// Returns { ok, unknown } where unknown lists filter types this code does not know (treated as "does not match").
function ruleHit(rule, gmEntry, speciesId, cp) {
  if (rule.leagues && !rule.leagues.includes(cp)) return false;
  const v = rule.values || [];
  switch (rule.filterType) {
    case 'type': return (gmEntry.types || []).some(t => t !== 'none' && v.includes(t));
    case 'tag': return (gmEntry.tags || []).some(t => v.includes(t));
    case 'id': return v.includes(speciesId) || v.includes(gmEntry.speciesId);
    case 'dex': return v.includes(gmEntry.dex);
    default: return null;
  }
}
function eligible(cupRule, gmEntry, speciesId, cp) {
  if (!cupRule || !gmEntry) return { ok: !!gmEntry, unknown: [] };
  const unknown = [];
  const hit = r => { const h = ruleHit(r, gmEntry, speciesId, cp); if (h === null) { unknown.push(r.filterType); return false; } return h; };
  const inc = cupRule.include || [], exc = cupRule.exclude || [];
  const included = !inc.length || inc.some(hit);
  const excluded = exc.some(hit);
  return { ok: included && !excluded, unknown };
}

function formSpecies(gmBy, id) {
  const b = baseOf(id), e = gmBy[b];
  if (e && e.formChange) return true;
  return FORM_BASES.some(f => b === f || b.indexOf(f + '_') === 0);
}

// The pool of one list: ranking rows that pass the cup rules, best PvPoke score first, at most POOL_MAX.
function poolRows(rows, gmBy, cupRule, cp, max) {
  const out = [];
  rows.forEach(r => {
    if (r.score == null || !r.moveset || r.moveset.length < 2 || !r.stats) return;
    const e = gmBy[baseOf(r.speciesId)];
    if (!e) return;
    if (cupRule && !eligible(cupRule, e, baseOf(r.speciesId), cp).ok) return;
    out.push(r);
  });
  out.sort((a, b) => b.score - a.score || (a.speciesId < b.speciesId ? -1 : a.speciesId > b.speciesId ? 1 : 0));
  return out.slice(0, max || POOL_MAX);
}

// Fighters through the app's own pvpSimFighter (plain stats from the ranking, Shadow bonus applied there); types from the gamemaster so
// forms and cup-only species that SPECIES_META lacks still get theirs.
function fighterOf(m, row, gmBy) {
  const e = gmBy[baseOf(row.speciesId)];
  const key = x => String(x).toLowerCase();
  const f = m.pvpSimFighter([row.speciesId, row.stats.atk, row.stats.def, row.stats.hp, key(row.moveset[0]), key(row.moveset[1]), row.moveset[2] ? key(row.moveset[2]) : null]);
  if (!f) return null;
  if (f.atk !== row.stats.atk) f.cmp = f.atk;   // PvPoke breaks a Charged Move tie by the effective Attack, Shadow bonus included
  f.types = (e.types || []).filter(t => t !== 'none').map(t => t.charAt(0).toUpperCase() + t.slice(1));
  return f;
}

// Meta-weighted rating (0..1000, 500 even) of the first `ranked` fighters (the PvPoke order): each is fought against every other fighter
// in the opponent pool at the CASES shield cases, and the results are averaged with weight 1 / (PvPoke rank) ^ OPP_EXP per opponent.
// A pair costs 6 fights when both are ranked (the other side's 0v1 and 2v1 are the fights with the shields swapped), else 4.
function roundRobin(m, fighters, ranked) {
  const n = fighters.length, R = Math.min(ranked || n, n), sum = new Float64Array(R), wsum = new Float64Array(R);
  const w = j => 1 / Math.pow(j + 1, OPP_EXP), sim = (a, b, sa, sb) => m.pvpSimulate(fighters[a], fighters[b], sa, sb).rating;
  for (let i = 0; i < R; i++) for (let j = i + 1; j < n; j++) {
    let ri = 0, rj = 0;
    for (const [sa, sb] of CASES) {
      const r = sim(i, j, sa, sb); ri += r;
      if (j < R) rj += sa === sb ? 1000 - r : 1000 - sim(i, j, sb, sa);
    }
    sum[i] += w(j) * ri / CASES.length; wsum[i] += w(j);
    if (j < R) { sum[j] += w(i) * rj / CASES.length; wsum[j] += w(i); }
  }
  return Array.from(sum, (s, i) => s / (wsum[i] || 1));
}

// ---- team / switching approximation ----
// A lazy table of 1v1 fights between the ranked fighters (rows 0..R-1) and every opponent (columns 0..n-1) at one shield pair: the
// fraction of hit points each side keeps. Only the fights that are asked for are simulated.
function fightTable(m, fighters, R) {
  const n = fighters.length, memo = new Map();
  return (i, j, sa, sb) => {
    sa = Math.min(sa, 2); sb = Math.min(sb, 2);
    const key = sa * 3 + sb;
    let t = memo.get(key);
    if (!t) { t = { a: new Float32Array(R * n).fill(-1), b: new Float32Array(R * n) }; memo.set(key, t); }
    const at = i * n + j;
    if (t.a[at] < 0) { const r = m.pvpSimulate(fighters[i], fighters[j], sa, sb); t.a[at] = r.hpA; t.b[at] = r.hpB; }
    return [t.a[at], t.b[at]];
  };
}
function seededRandom(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
function cumulative(count, exp) { const c = []; let a = 0; for (let j = 0; j < count; j++) { a += 1 / Math.pow(j + 1, exp); c.push(a); } return c; }
function pickFrom(rand, cum) { const t = rand() * cum[cum.length - 1]; let lo = 0, hi = cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < t) lo = mid + 1; else hi = mid; } return lo; }

// One 1v1 inside a team fight, from the stored full-health fight: the damage race is linear, so with ratio rho = (time to beat them) /
// (time they need to beat me) = (1 - my kept share) / (1 - their kept share), a fighter at health ha against one at hb wins if hb * rho < ha.
// Returns the two health values after the fight (the loser is at 0).
function fightLeft(hpA, hpB, ha, hb) {
  const rho = Math.min(100, Math.max(0.01, (1 - hpA) / Math.max(1 - hpB, 0.02)));
  return hb * rho < ha ? [ha - hb * rho, 0] : [0, hb - ha / rho];
}

// A 3v3 between mine[0..2] and theirs[0..2] (indices into the fight table). Fighters fight in turn; the side that lost a fighter sends the
// teammate with the best full-health 1v1 against the opponent's current fighter; the loser of a fight spends a shield (if any). Returns
// 0..1000, 500 even: 500 * (my health left + their health lost), as the 1v1 rating, averaged over the team.
function teamFight(get, mine, theirs, shields) {
  const mh = [1, 1, 1], oh = [1, 1, 1];
  let sa = shields[0], sb = shields[1], a = 0, b = 0;
  for (let it = 0; it < 12; it++) {
    const [hpA, hpB] = get(mine[a], theirs[b], sa, sb), [na, nb] = fightLeft(hpA, hpB, mh[a], oh[b]);
    mh[a] = na; oh[b] = nb;
    if (na <= 1e-9) { if (sa > 0) sa--; } else if (sb > 0) sb--;
    const am = [0, 1, 2].filter(x => mh[x] > 1e-9), ao = [0, 1, 2].filter(x => oh[x] > 1e-9);
    if (!am.length || !ao.length) break;
    if (mh[a] <= 1e-9) { let bv = -Infinity; am.forEach(x => { const [p, q] = get(mine[x], theirs[b], sa, sb); if (p - q > bv) { bv = p - q; a = x; } }); }
    if (oh[b] <= 1e-9) { let bv = -Infinity; ao.forEach(x => { const [p, q] = get(mine[a], theirs[x], sa, sb); if (q - p > bv) { bv = q - p; b = x; } }); }
  }
  return 500 * ((mh[0] + mh[1] + mh[2]) / 3 + 1 - (oh[0] + oh[1] + oh[2]) / 3);
}

// The three parts of the team / switching blend for the first `ranked` fighters (all fighters are opponents):
//   team  - mean 3v3 rating of a team made of the fighter (in each of the three slots) and two random meta partners against random meta
//           teams, at 2v2, 1v1 and 0v0 team shields (the same random teams for every fighter, so the scores are comparable);
//   bad   - minus the (meta-weighted) share of opponents it loses to badly at 1v1 shields (rating below SW.badBelow): a safe swap;
//   close - the (meta-weighted) share of opponents it beats at 0v0: a closer.
function switchingScores(m, fighters, ranked) {
  const n = fighters.length, R = Math.min(ranked || n, n), get = fightTable(m, fighters, R);
  const team = new Float64Array(R), bad = new Float64Array(R), close = new Float64Array(R);
  const w = j => 1 / Math.sqrt(j + 1);
  for (let i = 0; i < R; i++) {
    let wsum = 0, b = 0, c = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const [a1, b1] = get(i, j, 1, 1), [a0, b0] = get(i, j, 0, 0);
      if (500 * (a1 + 1 - b1) < SW.badBelow) b += w(j);
      if (500 * (a0 + 1 - b0) > 500) c += w(j);
      wsum += w(j);
    }
    bad[i] = -b / wsum; close[i] = c / wsum;
  }
  if (n >= 6 && R >= 3) {
    const rand = seededRandom(SW.seed), cp = cumulative(R, SW.partnerExp), co = cumulative(n, SW.oppExp), teams = [];
    for (let k = 0; k < SW.teams; k++) {
      const P = [], O = [];
      while (P.length < 2) { const x = pickFrom(rand, cp); if (!P.includes(x)) P.push(x); }
      while (O.length < 3) { const x = pickFrom(rand, co); if (!O.includes(x)) O.push(x); }
      teams.push([P, O]);
    }
    for (let i = 0; i < R; i++) {
      let tot = 0, cnt = 0;
      teams.forEach(([P, O]) => {
        if (P.includes(i)) return;
        for (let slot = 0; slot < 3; slot++) {
          const mine = [P[0], P[1]]; mine.splice(slot, 0, i);
          SW.shields.forEach(sh => { tot += teamFight(get, mine, O, sh); cnt++; });
        }
      });
      team[i] = cnt ? tot / cnt : 500;
    }
  }
  return { team, bad, close };
}

const zscores = v => { const n = v.length, mean = v.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n) || 1; return Array.from(v, x => (x - mean) / sd); };
// 1v1 rating (roundRobin) plus the team / switching parts, each z-scored; higher is better, the scale is arbitrary (the list rescales it).
function blendScores(base, sw, edge) {
  const zb = zscores(base), zt = zscores(sw.team), zd = zscores(sw.bad), zc = zscores(sw.close), ze = edge ? zscores(edge) : null;
  return zb.map((x, i) => x + SW.team * zt[i] + SW.bad * zd[i] + SW.close * zc[i] + (ze ? SW.edge * ze[i] : 0));
}

// PvPoke's own matchup lists as a fourth part: each ranked row lists its five worst matchups ("counters": the species that beat it
// hardest). A species that shows up in other rows' counter lists beats the species PvPoke ranks highest, and it counts 1 / (that row's
// place in the pool) per mention. The row's OWN lists are never used for it, so this is a prediction from other species' data.
// Measured against PvPoke's rank on 5 lists (see scripts/test_meta_edge_part.js): held-out species (5 folds) 0.46 to 0.89 -> 0.53 to 0.90.
// It also makes the list agree with PvPoke more by feeding it PvPoke's own results: the sim column is less of an independent opinion.
function edgeScores(rows) {
  const pos = new Map(rows.map((r, i) => [r.speciesId, i])), out = new Float64Array(rows.length);
  rows.forEach((r, y) => (r.counters || []).forEach(c => { const x = pos.get(c.opponent); if (x != null && x !== y) out[x] += 1 / (y + 1); }));
  return out;
}

function spearman(a, b) {   // a, b: rank arrays (1..n, no ties)
  const n = a.length; if (n < 3) return null;
  let d2 = 0; for (let i = 0; i < n; i++) d2 += (a[i] - b[i]) * (a[i] - b[i]);
  return 1 - 6 * d2 / (n * (n * n - 1));
}

// Trend of one row: tr = score points since the previous list (0 if none), plus a direction from tr or a tier step.
function trendOf(prev, pv, tier, fallback) {
  if (prev) {
    const tr = r1(pv - prev.pv);
    const step = (TIER_ORDER[prev.t] != null ? TIER_ORDER[prev.t] : 3) - (TIER_ORDER[tier] != null ? TIER_ORDER[tier] : 3);
    return { tr, dir: step > 0 || tr >= TREND_MIN ? 'up' : step < 0 || tr <= -TREND_MIN ? 'down' : '' };
  }
  if (fallback) return { tr: 0, dir: fallback };
  return { tr: 0, dir: '' };
}

// One flag per row: a form-change species is only ever 'form' (the simulator cannot judge it), then a disagreement, then PvPoke's own movement.
function flagOf(form, d, dir, simRank, pvRank) {
  if (form) return 'form';
  const top = simRank == null || pvRank == null || Math.min(simRank, pvRank) <= DISAGREE_TOP;
  if (Math.abs(d) >= DISAGREE && top) return d < 0 ? 'sim-high' : 'sim-low';
  return dir || '';
}

// One list. opts: { m, key, rows (the whole PvPoke ranking), gmBy, cupRule, cp, prev (previous rows by id), fallback (id -> 'up'|'down') }
function buildList(opts) {
  const { m, rows, gmBy, cupRule, cp } = opts;
  const cuts = tierCuts(rows);
  const pool = poolRows(rows, gmBy, cupRule, cp, OPP_MAX);
  const fighters = [], all0 = [];
  pool.forEach(r => { const f = fighterOf(m, r, gmBy); if (f) { fighters.push(f); all0.push(r); } });
  const used = all0.slice(0, POOL_MAX), avg = blendScores(roundRobin(m, fighters, POOL_MAX), switchingScores(m, fighters, POOL_MAX), edgeScores(used)), n = used.length;
  const lo = Math.min(...avg), hi = Math.max(...avg), span = hi - lo || 1;
  const order = avg.map((v, i) => i).sort((a, b) => avg[b] - avg[a] || (used[a].speciesId < used[b].speciesId ? -1 : 1));
  const simRank = new Array(n); order.forEach((i, k) => { simRank[i] = k + 1; });
  const pvRank = used.map((_, i) => i + 1);
  const rho = spearman(pvRank, simRank);
  const all = used.map((r, i) => {
    const t = tierFor(r.score, cuts), d = simRank[i] - pvRank[i], form = formSpecies(gmBy, r.speciesId);
    const prev = opts.prev && opts.prev.get(r.speciesId);
    const tr = trendOf(prev, r.score, t, !opts.prev && opts.fallback && opts.fallback(r.speciesId));
    return { s: r.speciesId, pv: r1(r.score), t, sim: simRank[i], ss: r1(100 * (avg[i] - lo) / span), d, tr: tr.tr, f: flagOf(form, d, tr.dir, simRank[i], pvRank[i]), _dir: tr.dir, _pv: pvRank[i] };
  });
  const keep = all.filter((x, i) => x._pv <= TOP_PV || x.sim <= TOP_SIM);
  // Only the biggest gaps stay flagged, at most DISAGREE_SHARE of the listed rows; the rest fall back to the PvPoke-moved flag.
  const cap = Math.floor(keep.length * DISAGREE_SHARE);
  keep.filter(x => x.f === 'sim-high' || x.f === 'sim-low').sort((a, b) => Math.abs(b.d) - Math.abs(a.d) || a._pv - b._pv).slice(cap).forEach(x => { x.f = x._dir || ''; });
  return { n, rho: rho == null ? null : Math.round(rho * 1000) / 1000, rows: keep.map(x => { const o = Object.assign({}, x); delete o._pv; delete o._dir; return o; }) };
}

// ---- inputs ----
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));

// The lists to build: the four open leagues, then each distinct PvPoke cup a feed week that has not ended names (league.pvpoke "id@cp").
function planLists(feed, asof) {
  const plan = OPEN.map(([key, cup, cp]) => ({ key, cup, cp, rule: null }));
  const seen = new Set();
  ((feed && feed.gbl) || []).forEach(w => {
    if (!w || !w.end || String(w.end).slice(0, 10) < asof) return;
    (w.leagues || []).forEach(l => {
      const m = /^([a-z0-9_]+)@(\d+)$/.exec(l.pvpoke || '');
      if (!m || seen.has(l.pvpoke)) return;
      seen.add(l.pvpoke);
      plan.push({ key: 'cup:' + l.pvpoke, cup: m[1], cp: Number(m[2]), rule: m[1], name: l.name });
    });
  });
  return plan;
}
const rankingPath = p => 'rankings/' + p.cup + '/overall/rankings-' + p.cp + '.json';

// Everything in one go. src = { gamemaster, rankings: { path -> rows } }, prev = previous output (or null), asof = 'YYYY-MM-DD'.
function build({ m, src, feed, prev, asof, trends }) {
  const gm = src.gamemaster, gmBy = {};
  gm.pokemon.forEach(p => { gmBy[p.speciesId] = p; });
  const cups = {}; (gm.cups || []).forEach(c => { cups[c.name] = c; });
  const out = { asof, pvpokeAsOf: String(gm.timestamp || '').slice(0, 10), sources: [], caveat: CAVEAT, leagues: {} };
  const skipped = [];
  planLists(feed, asof).forEach(p => {
    const rows = src.rankings[rankingPath(p)];
    if (!rows) { skipped.push(p.key + ': no ranking file'); return; }
    const cupRule = p.rule ? cups[p.rule] : null;
    if (p.rule && !cupRule) { skipped.push(p.key + ': no cup rule in the gamemaster'); return; }
    const pl = prev && prev.leagues && prev.leagues[p.key];
    const prevMap = pl ? new Map(pl.rows.map(r => [r.s, r])) : null;
    const lk = p.key.indexOf('cup:') === 0 ? null : p.key;
    const fallback = lk && trends ? (id => {
      const cutoff = Date.parse(asof) - TREND_DAYS * 864e5;
      const ch = trends.filter(c => c.l === lk && (c.s === id || c.s + '_shadow' === id) && Date.parse(c.on) >= cutoff).sort((a, b) => (a.on < b.on ? -1 : 1)).pop();
      if (!ch) return '';
      const a = TIER_ORDER[ch.t], b = TIER_ORDER[ch.f];
      return a == null || b == null || a === b ? '' : (a < b ? 'up' : 'down');
    }) : null;
    out.leagues[p.key] = buildList({ m, rows, gmBy, cupRule, cp: p.cp, prev: prevMap, fallback });
  });
  out.sources = [
    { id: 'pvpoke-rankings', url: RAW + 'rankings/', fetched: asof },
    { id: 'pvpoke-gamemaster', url: RAW + 'gamemaster.json', fetched: asof },
    { id: 'gbl-feed', url: 'data/feed.json', fetched: String((feed && feed.fetchedAt) || '').slice(0, 10) || asof }
  ];
  return { out, skipped };
}

// One row per line keeps the file small and its diffs readable.
function serialize(o) {
  const L = Object.keys(o.leagues).sort((a, b) => (a.indexOf('cup:') === 0) - (b.indexOf('cup:') === 0) || (a < b ? -1 : 1));
  const lines = ['{', '"asof":' + JSON.stringify(o.asof) + ',"pvpokeAsOf":' + JSON.stringify(o.pvpokeAsOf) + ',', '"sources":' + JSON.stringify(o.sources) + ',', '"caveat":' + JSON.stringify(o.caveat) + ',', '"leagues":{'];
  L.forEach((k, i) => {
    const l = o.leagues[k];
    lines.push(JSON.stringify(k) + ':{"n":' + l.n + ',"rho":' + l.rho + ',"rows":[');
    l.rows.forEach((r, j) => lines.push(JSON.stringify(r) + (j < l.rows.length - 1 ? ',' : '')));
    lines.push(']}' + (i < L.length - 1 ? ',' : ''));
  });
  lines.push('}', '}');
  return lines.join('\n') + '\n';
}

// ---- PR body: what changed since the previous list ----
function report(cur, prev) {
  const out = ['Weekly refresh of `data/meta_signals.json`: the app’s own meta list. **Review only; nothing is applied until you merge.**', '',
    '> ' + cur.caveat, '', 'PvPoke data of ' + cur.pvpokeAsOf + ', list built ' + cur.asof + (prev ? ', compared with the list of ' + prev.asof + '.' : '. First list: nothing to compare with.'), ''];
  Object.keys(cur.leagues).sort().forEach(k => {
    const c = cur.leagues[k], p = prev && prev.leagues && prev.leagues[k], pm = new Map(p ? p.rows.map(r => [r.s, r]) : []);
    const tier = [], sim = [], flags = [], dis = [];
    c.rows.forEach(r => {
      const o = pm.get(r.s);
      if (o && o.t !== r.t) tier.push(r.s + ' ' + o.t + '→' + r.t);
      if (o && Math.abs(o.sim - r.sim) >= 10) sim.push(r.s + ' sim #' + o.sim + '→#' + r.sim);
      if ((r.f === 'up' || r.f === 'down') && (!o || o.f !== r.f)) flags.push(r.s + ' PvPoke moved ' + r.f + (r.tr ? ' (' + (r.tr > 0 ? '+' : '') + r.tr + ')' : ''));
      if (r.f === 'sim-high' || r.f === 'sim-low') dis.push(r.s + ' PvPoke #' + (r.sim - r.d) + ', sim #' + r.sim);
    });
    out.push('### ' + k + ' (' + c.n + ' species fought, rank correlation ' + c.rho + ')');
    const line = (t, a) => out.push('- ' + t + ': ' + (a.length ? a.join(', ') : 'none'));
    line('PvPoke tier moved', tier); line('Sim rank moved by 10 or more', sim); line('New "PvPoke moved" flags', flags); line('Sim and PvPoke disagree by ' + DISAGREE + '+ places', dis);
    out.push('');
  });
  return out.join('\n');
}

function main() {
  const a = process.argv.slice(2), arg = n => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : null; };
  const root = path.join(__dirname, '..');
  const feedPath = arg('feed') || path.join(root, 'data', 'feed.json');
  const feed = fs.existsSync(feedPath) ? readJson(feedPath) : { gbl: [] };
  const asof = arg('asof') || new Date().toISOString().slice(0, 10);
  if (a.includes('--urls')) {
    planLists(feed, asof).forEach(p => console.log(rankingPath(p) + ' ' + RAW + rankingPath(p)));
    console.log('gamemaster.json ' + RAW + 'gamemaster.json');
    return;
  }
  const dir = arg('src'); if (!dir) { console.error('--src <dir> is required'); process.exit(2); }
  const { m } = loadMechanicsContext();
  const src = { gamemaster: readJson(path.join(dir, 'gamemaster.json')), rankings: {} };
  planLists(feed, asof).forEach(p => { const f = path.join(dir, rankingPath(p)); if (fs.existsSync(f)) src.rankings[rankingPath(p)] = readJson(f); });
  const outPath = arg('out') || path.join(root, 'data', 'meta_signals.json');
  const prevPath = arg('prev') || outPath;
  let prev = null; try { prev = readJson(prevPath); } catch (e) { prev = null; }
  const { out, skipped } = build({ m, src, feed, prev, asof, trends: (m.TIER_TRENDS && m.TIER_TRENDS.changes) || [] });
  if (!out.leagues.great || !out.leagues.great.rows.length) { console.error('Great League list is empty: not writing ' + outPath); process.exit(1); }
  fs.writeFileSync(outPath, serialize(out));
  if (arg('report')) fs.writeFileSync(arg('report'), report(out, prev));
  console.log('wrote ' + outPath + ' (' + fs.statSync(outPath).size + ' bytes): ' + Object.keys(out.leagues).map(k => k + ' ' + out.leagues[k].rows.length + ' rows rho ' + out.leagues[k].rho).join('; '));
  skipped.forEach(s => console.log('skipped ' + s));
}

module.exports = { SW, switchingScores, blendScores, edgeScores, teamFight, fightLeft, fightTable, OPP_MAX, OPP_EXP, POOL_MAX, CASES, roundRobin, fighterOf, DISAGREE_TOP, DISAGREE_SHARE, flagOf, trendOf, tierCuts, tierFor, eligible, poolRows, buildList, build, planLists, serialize, report, spearman, formSpecies, CAVEAT, DISAGREE, TREND_MIN, rankingPath };
if (require.main === module) main();
