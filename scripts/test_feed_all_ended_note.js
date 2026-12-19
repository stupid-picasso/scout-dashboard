#!/usr/bin/env node
/**
 * test_feed_all_ended_note.js - a feed that loaded but whose events have all ended is not "Feed not loaded".
 *   F1 loaded feed, every event and cup window ended: the "no upcoming events" note shows, the "not loaded" note does not
 *   F2 one event still to come: neither note   F3 a feed that failed to load keeps the "not loaded" note and not the other
 *   F4 the Today template carries both notes, each on its own flag
 * USAGE: node scripts/test_feed_all_ended_note.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const SRC = readSrc();
const t = checker(), eq = t.eq, ok = t.ok;
const Sim = makeClass(SRC, ['feedNoUpcomingNow', 'feedEvents', 'validFeed'], {});
const NOW = Date.UTC(2026, 11, 19, 12);
const ev = (id, s, e) => ({ id, name: id, type: 'community-day', start: new Date(NOW + s * 86400000).toISOString(), end: new Date(NOW + e * 86400000).toISOString() });
const noteOf = feed => { const a = new Sim(); a.state = { feed }; return typeof a.feedNoUpcomingNow === 'function' ? a.feedNoUpcomingNow(NOW) : 'missing-method'; };
const ended = { events: [ev('a', -10, -9), ev('b', -5, -4)], gbl: [{ start: new Date(NOW - 9 * 86400000).toISOString(), end: new Date(NOW - 2 * 86400000).toISOString(), leagues: [] }], fetchedAt: NOW };
eq('F1 all ended: the no-upcoming note shows', noteOf(ended), true);
eq('F1b an empty but readable feed says the same', noteOf({ events: [], gbl: [], fetchedAt: NOW }), true);
eq('F2 an event still to come: no note', noteOf({ ...ended, events: [...ended.events, ev('c', 1, 2)] }), false);
eq('F2b a cup window still running: no note', noteOf({ ...ended, gbl: [{ start: new Date(NOW - 1 * 86400000).toISOString(), end: new Date(NOW + 3 * 86400000).toISOString(), leagues: [] }] }), false);
eq('F3 no feed (failed to load): not the no-upcoming note', noteOf(null), false);
ok('F4 the template has the no-upcoming note on its own flag', /data-feed-no-upcoming/.test(SRC) && /<sc-if value="\{\{ feedNoUpcoming \}\}"/.test(SRC));
ok('F4 the not-loaded note is shown only for a feed that failed', /<sc-if value="\{\{ feedLoadFailed \}\}"[^>]*>\s*<div data-feed-missing/.test(SRC));
t.exit();
