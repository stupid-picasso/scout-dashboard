#!/usr/bin/env node
/** test_species_label.js - eventSpeciesVerdict names (apostrophes, periods, hyphens) and the Search builder: length warning,
 *  reversed CP range, & and ! in names. */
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
const verdict = method("eventSpeciesVerdict");
const vctx = { mechanics: null, effectiveRosterForMatch() { return []; } };
const nm = n => verdict.call(vctx, n).name;
[["farfetch'd", "Farfetch'd"], ["mr. mime", "Mr. Mime"], ["mime jr.", "Mime Jr."], ["type: null", "Type: Null"], ["ho-oh", "Ho-Oh"], ["porygon-z", "Porygon-Z"], ["nidoran", "Nidoran"], ["pikachu", "Pikachu"]]
  .forEach(([a, b]) => t.eq("L1 " + a, nm(a), b));
const build = method("searchStringFromBuilder");
const count = method("searchMatchCount");
const S = o => ({ state: Object.assign({ srchName: "", srchTypes: [], srchForm: "", srchFlags: {}, srchStars: [], srchCpMin: "", srchCpMax: "" }, o) });
t.eq("S1 reversed CP range is swapped", build.call(S({ srchCpMin: "1500", srchCpMax: "1000" })), "cp1000-1500");
t.eq("S1 normal range untouched", build.call(S({ srchCpMin: "1000", srchCpMax: "1500" })), "cp1000-1500");
t.eq("S2 & and ! in a name are removed", build.call(S({ srchName: "farfetch&d, !mime" })), "farfetch d,mime");
const roster = [{ name: "A", cp: 1200 }, { name: "B", cp: 400 }];
const cctx = Object.assign(S({ srchCpMin: "1500", srchCpMax: "1000" }), { effectiveRosterForMatch() { return roster; }, sizeTagOf() { return ""; }, isShadow() { return false; }, typesOf() { return []; }, starsOf() { return null; } });
t.eq("S3 reversed range counts the 1000-1500 rows, not 0", count.call(cctx), 1);
const names = Array.from({ length: 40 }, (_, i) => "pokemon" + i).join(",");
const warn = method("searchWarnFor");
t.ok("S4 long builder string gets a warning with its length", /\b\d{3}\b/.test(warn(build.call(S({ srchName: names })))) && build.call(S({ srchName: names })).length > 90);
t.eq("S4 short string has no warning", warn("pikachu & cp1-2"), "");
t.exit();
