#!/usr/bin/env node
/** test_ics_utc.js - icsLines keeps the Z on UTC times (Go Tour); floating local times stay floating. */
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
const ctx = { icsLines: method("icsLines") };
const get = (e, k) => (ctx.icsLines(e).find(l => l.startsWith(k + ":")) || "").slice(k.length + 1);
const utc = { id: "tour", name: "GO Tour", start: "2027-02-19T17:00:00.000Z", end: "2027-02-21T09:00:00.000Z" };
t.eq("U1 UTC start keeps Z", get(utc, "DTSTART"), "20270219T170000Z");
t.eq("U1 UTC end keeps Z", get(utc, "DTEND"), "20270221T090000Z");
const loc = { id: "cd", name: "Community Day", start: "2027-01-02T14:00:00.000", end: "2027-01-02T17:00:00.000" };
t.eq("U2 floating start", get(loc, "DTSTART"), "20270102T140000");
t.eq("U2 floating end", get(loc, "DTEND"), "20270102T170000");
t.eq("U3 offset time becomes UTC", get({ ...loc, start: "2027-01-02T14:00:00+02:00" }, "DTSTART"), "20270102T120000Z");
t.eq("U4 junk start does not throw", typeof get({ ...loc, start: "" }, "DTSTART"), "string");
t.exit();
