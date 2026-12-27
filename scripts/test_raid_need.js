#!/usr/bin/env node
/** test_raid_need.js - "Trainers needed": boss HP and time by tier, friendship and weather, and no number without the boss's name. */
const { checker, loadMechanicsContext } = require('./lib/testkit');
const t = checker(), { m, ctx } = loadMechanicsContext(), raid = ctx.window.ScoutRaid;
t.ok('the estimate exists', !!raid);
if (raid) {
  const move = (type, power, energy, durationMs) => ({ type, power, energy, durationMs });
  const row = (idx, mega) => ({ p: { idx }, mega, base: [250, 180, 200], level: 40, ownTypes: ['Rock'], fastMove: move('Rock', 12, 7, 500), chargedMove: move('Rock', 90, 50, 2000) });
  const rows = [1, 2, 3, 4, 5, 6, 7].map(i => row(i, ''));
  const run = (state, list) => {
    const c = { mechanics: m, state: { raidBossName: 'Ho-Oh', raidBossTypes: ['Fire', 'Flying'], raidWeather: '', ...state }, ivsOf: () => [15, 15, 15], isShadow: () => false,
      setState(p) { Object.assign(c.state, p); }, raidBossTarget: n => ({ types: ['Fire', 'Flying'], species: n.replace(/^(mega|primal) /i, ''), form: '', mega: null, primal: /^primal /i.test(n) }) };
    return { c, v: raid(c, list || rows) };
  };
  const base = run().v;
  t.ok('a five-star boss by default, with a number', base.need > 0 && /trainers like you|alone/.test(base.line));
  t.ok('15,000 HP in 300 s', /of 15,000 HP in 300 s/.test(base.sub));
  t.ok('a smaller tier needs fewer', run({ raidTier: 1 }).v.need < base.need);
  t.ok('friendship +10% divides the number by 1.1', Math.abs(base.need / run({ raidFriend: 10 }).v.need - 1.1) < 0.001);
  t.ok('boosting weather lowers it', run({ raidWeather: 'Partly cloudy' }).v.need < base.need);
  t.eq('no name: no number', run({ raidBossName: '' }).v.need, undefined);
  t.eq('types changed by hand: no number', run({ raidBossTypes: ['Water'] }).v.need, undefined);
  t.eq('a primal boss asks for the tier', run({ raidBossName: 'Primal Groudon' }).v.line, 'Pick the raid tier.');
  const tap = run(); tap.v.tiers[0].onClick();
  t.eq('tapping a tier picks it', tap.c.state.raidTier, 0);
  t.eq('no counters: nothing shown', run({}, []).v, null);
}
t.exit();
