#!/usr/bin/env python3
"""Tests for scripts/data_health.py (fixtures built here; no network, no repo data)."""
import datetime as dt
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import data_health as dh  # noqa: E402

UTC = dt.timezone.utc
NOW = dt.datetime(2026, 12, 18, 12, 0, 0, tzinfo=UTC)
FAILS = []


def check(name, cond):
    if not cond:
        FAILS.append(name)
        print("FAIL", name)


def iso(delta):
    return (NOW - delta).strftime("%Y-%m-%dT%H:%M:%SZ")


def day(days):
    return (NOW.date() - dt.timedelta(days=days)).isoformat()


def errs(fs):
    return [f for f in fs if f.level == "ERROR"]


def warns(fs):
    return [f for f in fs if f.level == "WARN"]


def mech(asof, checked, upd):
    return ('const TIER_TRENDS = {"updated":"%s","changes":[]};\n// END\nconst PVP_TIER_ASOF = "%s";\nconst TIER_CHECKED_ON = "%s";\n' % (upd, asof, checked))


H = dt.timedelta(hours=1)

# a. feed
feed = lambda age, ev=({"id": 1},): {"fetchedAt": iso(age), "events": list(ev)}
check("a fresh", not errs(dh.check_feed(feed(5 * H), NOW)))
check("a exactly 12h ok", not errs(dh.check_feed(feed(12 * H), NOW)))
e = errs(dh.check_feed(feed(12 * H + dt.timedelta(seconds=1)), NOW))
check("a just over 12h fails", len(e) == 1 and "old" in e[0].detail)
e = errs(dh.check_feed(feed(1 * H, ev=()), NOW))
check("a empty events fails", len(e) == 1 and "empty" in e[0].detail)
check("a missing file clear", "missing" in errs(dh.check_feed(None, NOW))[0].detail)
check("a bad fetchedAt", len(errs(dh.check_feed({"fetchedAt": "x", "events": [1]}, NOW))) == 1)

# b. tiers
check("b fresh", not errs(dh.check_tiers(mech(day(3), day(3), day(3)), NOW)))
check("b exactly 9d ok", not errs(dh.check_tiers(mech(day(9), day(9), day(9)), NOW)))
e = errs(dh.check_tiers(mech(day(10), day(1), day(1)), NOW))
check("b asof 10d fails only asof", len(e) == 1 and e[0].subject == "PVP_TIER_ASOF")
e = errs(dh.check_tiers(mech(day(1), day(10), day(1)), NOW))
check("b checked 10d fails", len(e) == 1 and e[0].subject == "TIER_CHECKED_ON")
e = errs(dh.check_tiers(mech(day(1), day(1), day(10)), NOW))
check("b trends 10d fails", len(e) == 1 and e[0].subject == "TIER_TRENDS.updated")
e = errs(dh.check_tiers("const X = 1;", NOW))
check("b constants missing says so", len(e) == 3 and all("not found" in f.detail for f in e))
check("b file missing", "missing" in errs(dh.check_tiers(None, NOW))[0].detail)

# c. meta
check("c fresh", not errs(dh.check_meta({"asof": day(2)}, NOW)))
check("c 10d ok", not errs(dh.check_meta({"asof": day(10)}, NOW)))
e = errs(dh.check_meta({"asof": day(11)}, NOW))
check("c 11d fails", len(e) == 1 and "11 days" in e[0].detail)
check("c missing file", "missing" in errs(dh.check_meta(None, NOW))[0].detail)
check("c no asof", len(errs(dh.check_meta({}, NOW))) == 1)

# d. bot PRs are warn-only
D = dt.timedelta(days=1)
prs = [
    {"number": 1, "title": "Refresh PvPoke data (2026-12-10)", "created_at": iso(3 * D + 1 * H)},
    {"number": 2, "title": "Refresh meta list (x)", "created_at": iso(3 * D - 1 * H)},
    {"number": 3, "title": "New Pokemon detected: review", "created_at": iso(30 * D)},
    {"number": 4, "title": "Human PR", "created_at": iso(30 * D)},
]
fs = dh.check_bot_prs(prs, NOW)
check("d never errors", not errs(fs))
check("d warns old bot PRs only", sorted(f.subject.split()[0] for f in warns(fs)) == ["#1", "#3"])
check("d ignores human PR", not any("Human" in f.subject for f in fs))
check("d none open ok", dh.check_bot_prs([], NOW)[0].level == "OK")
check("d warn exit 0", dh.exit_code(fs) == 0)

# e. workflow runs
def run(concl, age, url="u"):
    return {"conclusion": concl, "created_at": iso(age), "html_url": url}


def all_ok():
    return {w: [run("success", 1 * H)] for w in dh.THRESHOLDS["run_gap_hours"]}


check("e all ok", not errs(dh.check_runs(all_ok(), NOW)))
for bad in ("failure", "cancelled", "timed_out"):
    r = all_ok()
    r["update-meta-list.yml"] = [run(bad, 1 * H)]
    e = errs(dh.check_runs(r, NOW))
    check("e %s fails" % bad, len(e) == 1 and e[0].subject == "update-meta-list.yml" and bad in e[0].detail)
r = all_ok()
r["update-meta-list.yml"] = [run("failure", 50 * H), run("success", 2 * H)]
check("e newest wins (older failure ignored)", not errs(dh.check_runs(r, NOW)))
r["update-meta-list.yml"] = [run("success", 50 * H), run("failure", 2 * H)]
check("e newest failure caught regardless of order", len(errs(dh.check_runs(r, NOW))) == 1)
r = all_ok()
r["update-events-gbl.yml"] = [run("success", 12 * H)]
check("e events exactly 12h ok", not errs(dh.check_runs(r, NOW)))
r["update-events-gbl.yml"] = [run("success", 12 * H + dt.timedelta(minutes=1))]
check("e events just over 12h fails", "stopped" in errs(dh.check_runs(r, NOW))[0].detail)
r = all_ok()
r["update-pvpoke-data.yml"] = [run("success", 15 * D)]
check("e weekly 15d ok", not errs(dh.check_runs(r, NOW)))
r["update-pvpoke-data.yml"] = [run("success", 15 * D + 1 * H)]
check("e weekly just over 15d fails", len(errs(dh.check_runs(r, NOW))) == 1)
r = all_ok()
r["update-pokemon-data.yml"] = []
check("e no runs at all fails clearly", "no completed run" in errs(dh.check_runs(r, NOW))[0].detail)
r = all_ok()
r["update-pokemon-data.yml"] = None
check("e query failure fails", "could not query" in errs(dh.check_runs(r, NOW))[0].detail)
r = all_ok()
del r["update-pokemon-data.yml"]
check("e missing key treated as query failure", len(errs(dh.check_runs(r, NOW))) == 1)

# f. file ages warn-only
fs = dh.check_file_ages({"data/max_data.json": day(46), "data/event_moves.json": day(45)}, NOW)
check("f never errors", not errs(fs))
check("f 46d warns, 45d ok", [f.subject for f in warns(fs)] == ["data/max_data.json"])
fs = dh.check_file_ages({"data/max_data.json": None, "data/event_moves.json": None}, NOW)
check("f unknown skipped quietly", not errs(fs) and not warns(fs) and all(f.level == "INFO" for f in fs))

# reporting
fs = dh.check_feed(feed(20 * H), NOW) + dh.check_bot_prs(prs, NOW)
lines = dh.annotations(fs)
check("one ::error:: per error", sum(l.startswith("::error::") for l in lines) == len(errs(fs)) == 1)
check("warnings annotated", sum(l.startswith("::warning::") for l in lines) == len(warns(fs)) == 2)
check("exit 1 on error", dh.exit_code(fs) == 1)
check("summary table", "| Check |" in dh.summary_table(fs, NOW))
check("newline escaped", "\n" not in dh.annotations([dh.err("x", "s", "a\nb")])[0])

# workflow pins
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
wf = open(os.path.join(root, ".github/workflows/data-health.yml"), encoding="utf-8").read()
code = "\n".join(l for l in wf.splitlines() if not l.strip().startswith("#"))
m = re.search(r"cron:\s*'(\d+) ", code)
check("wf has a daily cron", bool(re.search(r"cron:\s*'\d+ \d+ \* \* \*'", code)))
check("wf cron minute is not :00", bool(m) and m.group(1) != "0")
check("wf contents: read", re.search(r"^permissions:\s*\n\s+contents: read\b", code, re.M) is not None)
check("wf no write permissions", not re.search(r":\s*write\b", code))
check("wf no continue-on-error", "continue-on-error" not in code)
check("wf dispatchable", "workflow_dispatch" in code)
check("wf runs the script", "scripts/data_health.py" in code)

if FAILS:
    print("%d failed" % len(FAILS))
    sys.exit(1)
print("data_health tests passed")
