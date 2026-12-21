#!/usr/bin/env node
/**
 * test_meta_edge_part.js - the meta list's matchup-edge part (scripts/build_meta_list.js edgeScores / blendScores): a species that other
 * ranked species list among their five worst matchups ("counters") beats what PvPoke ranks high, and that lifts its sim rating. The
 * species' own lists are never used for it. No network.   node scripts/test_meta_edge_part.js
 */
const fs = require('fs');
const path = require('path');
const { checker, loadMechanics } = require('./lib/testkit');
const B = require('./build_meta_list');
const t = checker();

t.ok('exports: edgeScores, and an edge weight in SW', typeof B.edgeScores === 'function' && typeof B.SW.edge === 'number' && B.SW.edge > 0);
if (typeof B.edgeScores === 'function') {
  const rows = [
    { speciesId: 'a', counters: [{ opponent: 'c', rating: 100 }, { opponent: 'b', rating: 300 }, { opponent: 'gone', rating: 50 }, { opponent: 'a', rating: 1 }] },
    { speciesId: 'b', counters: [{ opponent: 'c', rating: 200 }] },
    { speciesId: 'c', counters: [{ opponent: 'a', rating: 400 }] },
    { speciesId: 'd' }];
  const e = Array.from(B.edgeScores(rows));
  t.eq('edge: each mention counts 1 / (the mentioning row\'s place in the pool)', e, [1 / 3, 1, 1.5, 0]);
  t.ok('edge: a species\' own row, species outside the pool and rows with no list add nothing', e[3] === 0 && e[0] === 1 / 3);
  const own = Array.from(B.edgeScores([{ speciesId: 'x', counters: [{ opponent: 'x', rating: 1 }, { opponent: 'x', rating: 2 }] }, { speciesId: 'y' }]));
  t.eq('edge: listing yourself changes nothing', own, [0, 0]);

  // blendScores: unchanged without the edge, raised for the species with the edge
  const base = [3, 2, 1, 0], sw = { team: [3, 2, 1, 0], bad: [3, 2, 1, 0], close: [3, 2, 1, 0] };
  const plain = Array.from(B.blendScores(base, sw)), same = Array.from(B.blendScores(base, sw, null));
  t.eq('blend: no edge, the same scores as before', same, plain);
  const withEdge = Array.from(B.blendScores(base, sw, [0, 0, 5, 0]));
  t.ok('blend: the species with the edge gains, the others do not rise', withEdge[2] - plain[2] > 0.5 && withEdge[0] <= plain[0] + 1e-9 && withEdge[3] <= plain[3] + 1e-9, [plain, withEdge]);
}

// Wired into a whole list: mentions in other rows' counter lists move the mentioned species up the sim ranking.
{
  const m = loadMechanics();
  const FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'meta_list_fixture.json'), 'utf8'));
  const HOL = 'rankings/holiday/overall/rankings-1500.json';
  const gmBy = {}; FX.gamemaster.pokemon.forEach(p => { gmBy[p.speciesId] = p; });
  const cup = FX.gamemaster.cups.find(c => c.name === 'holiday');
  const list = rows => B.buildList({ m, rows, gmBy, cupRule: cup, cp: 1500, prev: null, fallback: null });
  const plainRows = FX.rankings[HOL];
  const pool = B.poolRows(plainRows, gmBy, cup, 1500).map(r => r.speciesId);
  const target = pool[pool.length - 1];
  const withCounters = plainRows.map(r => pool.indexOf(r.speciesId) >= 0 && pool.indexOf(r.speciesId) < 8 ? Object.assign({}, r, { counters: [{ opponent: target, rating: 120 }] }) : r);
  const simOf = (L, s) => L.rows.find(r => r.s === s).sim;
  const a = list(plainRows), b = list(withCounters);
  t.ok('list: a species the top 8 all list as a counter ranks better in the sim', simOf(b, target) < simOf(a, target), [target, simOf(a, target), simOf(b, target)]);
  const saved = B.SW.edge; B.SW.edge = 0;
  const c = list(withCounters); B.SW.edge = saved;
  t.eq('list: with the edge weight at 0 the counter lists change nothing', JSON.stringify(c), JSON.stringify(a));
  t.eq('list: the same input gives the same list', JSON.stringify(list(withCounters)), JSON.stringify(b));
}
t.exit();
