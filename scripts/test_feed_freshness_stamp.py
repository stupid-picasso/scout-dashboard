#!/usr/bin/env python3
"""data-health must not call a healthy feed pipeline stale. update_events_gbl.py leaves data/feed.json alone (fetchedAt included) when nothing
changed, so fetchedAt can be a day old while the job runs every 6 hours. The heartbeat is the newer of feed.json fetchedAt and data/feed_check.json
checkedAt (written by every successful run, committed with the feed). A run that really stopped is still an ERROR.
USAGE: python3 scripts/test_feed_freshness_stamp.py"""
import datetime as dt, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import data_health as dh

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:400]))
    if not ok: fails.append(name)

NOW = dt.datetime(2026, 12, 19, 13, 0, 0, tzinfo=dt.timezone.utc)
iso = lambda hours: (NOW - dt.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
errs = lambda fs: [f for f in fs if f.level == "ERROR"]
feed = lambda h: {"fetchedAt": iso(h), "events": [{"id": 1}]}

check("fetchedAt 24 h old but the last run checked 1.2 h ago: no error", not errs(dh.check_feed(feed(24), NOW, check={"checkedAt": iso(1.2)})))
check("fetchedAt 30 h old and the check stamp 20 h old (job stopped): still an error", len(errs(dh.check_feed(feed(30), NOW, check={"checkedAt": iso(20)}))) == 1)
check("no check file: fetchedAt alone decides (13 h old is an error)", len(errs(dh.check_feed(feed(13), NOW))) == 1)
check("no check file: a fresh fetchedAt is fine", not errs(dh.check_feed(feed(2), NOW)))
check("an unreadable check stamp is ignored", len(errs(dh.check_feed(feed(30), NOW, check={"checkedAt": "garbage"}))) == 1)
check("a check stamp far in the future cannot hide a dead job", len(errs(dh.check_feed(feed(30), NOW, check={"checkedAt": iso(-72)}))) == 1)
check("the empty-events error is kept even when the stamp is fresh", len(errs(dh.check_feed({"fetchedAt": iso(1), "events": []}, NOW, check={"checkedAt": iso(1)}))) == 1)
check("heartbeat is the newer stamp", dh.feed_heartbeat(feed(24), {"checkedAt": iso(1)}, NOW) == NOW - dt.timedelta(hours=1))

wf = open(os.path.join(ROOT, ".github", "workflows", "update-events-gbl.yml"), encoding="utf-8").read()
check("the workflow commits data/feed_check.json with the feed (the stamp reaches main)", re.search(r"ci_push\.sh .*data/feed\.json data/feed_check\.json", wf) is not None)
check("the cross-check step (which writes the stamp) runs after the refresh step", wf.index("python scripts/update_events_gbl.py") < wf.index("verify_feed_official.py"))

print("\n%d failed" % len(fails) if fails else "\nall passed")
sys.exit(1 if fails else 0)
