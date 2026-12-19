#!/usr/bin/env node
/**
 * test_save_flush_on_hide.js - the device copy is written when the page is hidden or closed, not only after the 1.5 s wait.
 * Before: queueLocalSave only set a 1.5 s timer. An import followed by a reload (or an app switch the phone then killed) inside that
 * window lost the roster for a signed-out owner.
 *   F1 an edit, then the page hides 600 ms later: the copy is already written, and the timer does not write it a second time
 *   F2 nothing pending: hiding writes nothing   F3 before the first read of the copy nothing is written
 *   F4 wiring: componentDidMount listens for pagehide and for visibilitychange (hidden), and componentWillUnmount removes both
 * USAGE: node scripts/test_save_flush_on_hide.js     SCOUT_SRC=<path> runs it on another copy of the source
 */
const { checker } = require('./lib/testkit');
const { readSrc, member, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker();
const timers = []; let sets = 0;
const store = {};
const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { sets++; store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const fakeSetTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
const fakeClear = id => { if (id && timers[id - 1]) timers[id - 1].dead = true; };
const App = makeClass(SRC, ['queueLocalSave', 'flushLocalSave', 'flushLocalSaveNow', 'localCopyKey', 'noteLocalSave'], { localStorage, setTimeout: fakeSetTimeout, clearTimeout: fakeClear });
const mk = (roster, restored) => {
  const a = new App();
  a.state = { cloudUser: null, roster, addedPokemon: [], localSaveFailed: false };
  a._localRestoreDone = restored !== false;
  a.SECRET_CLOUD_FIELDS = ['geminiKey'];
  a.buildCloudBlob = function () { return { rosterJson: JSON.stringify(this.state.roster), geminiKey: 'secret' }; };
  a.setState = function (u) { Object.assign(this.state, u); };
  return a;
};
const run = () => timers.filter(x => !x.dead).forEach(x => { x.dead = true; x.fn(); });
const reset = () => { timers.length = 0; sets = 0; delete store['scout.local.v1']; };

try {
  reset();
  const a = mk([{ name: 'Mew' }]);
  a.queueLocalSave();
  t.eq('F1 nothing is written at once', sets, 0);
  if (typeof a.flushLocalSaveNow !== 'function') t.ok('F1 there is a flush for the moment the page goes away', false);
  else {
    a.flushLocalSaveNow();
    t.eq('F1 the page hides: the copy is written now', sets, 1);
    t.ok('F1 and it holds the roster, without secrets', /Mew/.test(store['scout.local.v1']) && !/secret/.test(store['scout.local.v1']));
    run();
    t.eq('F1 the old timer does not write it again', sets, 1);
    a.flushLocalSaveNow();
    t.eq('F2 nothing pending: hiding writes nothing', sets, 1);
  }
  reset();
  const b = mk([{ name: 'Mew' }], false);
  b.queueLocalSave();
  if (typeof b.flushLocalSaveNow === 'function') b.flushLocalSaveNow();
  run();
  t.eq('F3 before the copy was read, nothing is written', sets, 0);
  // F4
  const mount = SRC.slice(SRC.indexOf('\n  async componentDidMount() {'), SRC.indexOf('\n  componentWillUnmount() {'));
  const unmount = SRC.slice(SRC.indexOf('\n  componentWillUnmount() {'), SRC.indexOf('\n  rootRef(el) {'));
  t.ok('F4 pagehide flushes the pending save', /addEventListener\('pagehide', this\._onPageHide\)/.test(mount) && /this\._onPageHide = \(\) => this\.flushLocalSaveNow\(\)/.test(mount));
  t.ok('F4 visibilitychange to hidden flushes it', /addEventListener\('visibilitychange', this\._onHideFlush\)/.test(mount) && /document\.hidden \|\| document\.visibilityState === 'hidden'/.test(mount));
  t.ok('F4 both listeners are removed on unmount', /removeEventListener\('pagehide', this\._onPageHide\)/.test(unmount) && /removeEventListener\('visibilitychange', this\._onHideFlush\)/.test(unmount));
} catch (e) { t.ok('the checks ran without error', false, e.message); }
t.exit();
