#!/usr/bin/env node
/** test_feed_window_all.js - feedEvents lists every event in the 14-day window (no 10 cap), long events sort last,
 *  same-day events read as one date, raid/spotlight hours show a time of day. Uses an injected now, never the clock. */
const fs = require("fs");
const path = require("path");
const { checker } = require("./lib/testkit");
const SRC = fs.readFileSync(process.env.SCOUT_SRC || path.join(path.dirname(__dirname), "Scout Dashboard.dc.html"), "utf8");
const t = checker();
function method(name) {
  const m = new RegExp("\\n  " + name + "\\(([^)]*)\\) \\{").exec(SRC);
  if (!m) throw new Error("method not found: " + name);
  const open = m.index + m[0].length - 1;
  let depth = 0, j = open;
  for (; j < SRC.length; j++) { if (SRC[j] === "{") depth++; else if (SRC[j] === "}" && --depth === 0) break; }
  return new Function(...m[1].split(",").map(s => s.trim()).filter(Boolean), SRC.slice(open + 1, j));
}
const NOW = new Date("2026-12-19T09:00:00").getTime();
const ev = (type, name, start, end, extra) => Object.assign({ type, name, start, end, id: name }, extra || {});
const events = [ev("raid-battles", "Shadow Dialga", "2026-12-02T06:00:00.000", "2027-01-05T22:00:00.000")];
for (let i = 0; i < 16; i++) events.push(ev("event", "E" + i, "2026-12-" + String(20 + (i % 10)).padStart(2, "0") + "T10:00:00.000", "2026-12-" + String(21 + (i % 10)).padStart(2, "0") + "T20:00:00.000"));
events.push(ev("max-mondays", "Max Monday", "2026-12-21T06:00:00.000", "2026-12-21T21:00:00.000"));
events.push(ev("raid-hour", "Lugia Raid Hour", "2026-12-23T18:00:00.000", "2026-12-23T19:00:00.000"));
events.push(ev("event", "Far away", "2027-02-01T10:00:00.000", "2027-02-02T10:00:00.000"));
const ctx = { state: { feed: { events } }, validFeed() { return true; }, eventSpeciesVerdict(n) { return { name: n }; }, raidBossTarget() { return null; }, maxBossNames() { return []; }, openRaidVs() {}, downloadIcs() {} };
const rows = method("feedEvents").call(ctx, NOW);
t.eq("W1 all 19 in-window events listed (not 10)", rows.length, 19);
t.ok("W2 the far event is outside the window", !rows.some(r => r.title === "Far away"));
t.eq("W3 month-long event sorts last, not first", rows[rows.length - 1].title, "Shadow Dialga");
t.ok("W3 first row is a short event", rows[0].title !== "Shadow Dialga");
const mm = rows.find(r => r.title === "Max Monday");
t.ok("W4 same-day event shows one date", !/–/.test(mm.when), mm.when);
t.ok("W4 multi-day event keeps its range", /–/.test(rows.find(r => r.title === "E0").when));
const rh = rows.find(r => r.title === "Lugia Raid Hour");
t.ok("W5 raid hour shows its time of day", /6:00/.test(rh.when) && /7:00/.test(rh.when), rh.when);
t.exit();
