#!/usr/bin/env node
/**
 * test_storage_cap_guard.js - the bag capacity setting refuses 0 and below instead of storing it.
 *   B1 -4, 0 and text are refused: the stored capacity is not changed and the field goes back to it   B2 a positive whole number is stored
 *   B3 an empty field clears the setting
 * USAGE: node scripts/test_storage_cap_guard.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const t = checker(), eq = t.eq;
const Sim = makeClass(readSrc(), ['saveBagCapacity'], {});
function run(draft, cap) {
  const a = new Sim(); a.state = { bagCapacity: cap, bagCapacityDraft: draft };
  a.setState = p => { a.state = { ...a.state, ...p }; };
  a.saveBagCapacity(); return a.state;
}
for (const bad of ['-4', '0', 'abc', '12abc', '-1,000']) {
  const s = run(bad, 1500);
  eq('B1 ' + bad + ' is refused (capacity kept)', s.bagCapacity, 1500);
  eq('B1 ' + bad + ' the field returns to the capacity in force', s.bagCapacityDraft, '1500');
}
eq('B1b refused with no capacity set: the field empties', run('0', null).bagCapacityDraft, '');
eq('B2 1,500 is stored', run('1,500', null).bagCapacity, 1500);
eq('B2 1 is stored', run('1', null).bagCapacity, 1);
eq('B3 an empty field clears it', run('', 1500).bagCapacity, null);
t.exit();
