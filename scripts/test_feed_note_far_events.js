#!/usr/bin/env node
/**
 * test_feed_note_far_events.js - "every event in the feed has ended" must not show while any non-season event has not ended yet,
 * including one that starts more than 14 days out (feedEvents only lists the next 14 days).
 * USAGE: node scripts/test_feed_note_far_events.js     SCOUT_SRC=<path> runs it on another copy of the source (old-code proof)
 */
const { checker } = require('./lib/testkit');
const { readSrc, makeClass } = require('./lib/srcmembers');
const t = checker();
const Sim = makeClass(readSrc(), ['feedNoUpcomingNow', 'feedEvents', 'validFeed'], {});
const NOW = Date.UTC(2026, 11, 19, 12), DAY = 86400000;
const ev = (id, s, e, type) => ({ id, name: id, type: type || 'community-day', start: new Date(NOW + s * DAY).toISOString(), end: new Date(NOW + e * DAY).toISOString() });
const noteOf = events => { const a = new Sim(); a.state = { feed: { events, gbl: [], fetchedAt: NOW } }; return a.feedNoUpcomingNow(NOW); };
t.eq('N1 an event 30 days out: no all-ended note', noteOf([ev('a', -10, -9), ev('far', 30, 31)]), false);
t.eq('N2 only a running season: the note still shows', noteOf([ev('a', -10, -9), ev('s', -5, 40, 'season')]), true);
t.eq('N3 everything ended: the note shows', noteOf([ev('a', -10, -9)]), true);
t.exit();
