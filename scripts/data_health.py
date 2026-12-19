#!/usr/bin/env python3
"""Daily data health check: turns the workflow run red when the app's data is stale
or a scheduled data job is failing. GitHub e-mails the repo owner about failed runs,
so no secrets, issues or chat hooks are needed.

Pure stdlib. Every check is a function of parsed inputs and a `now` (aware UTC
datetime) and returns a list of Finding. Only main() touches files, git or `gh`.

Exit 1 when any ERROR finding exists; WARN findings never change the exit code.
Each ERROR prints one `::error::` line, each WARN one `::warning::` line, and a
markdown table goes to $GITHUB_STEP_SUMMARY when set.

Usage:  python3 scripts/data_health.py [--repo-root DIR] [--no-api]
        --no-api skips the GitHub checks (d, e and the API part of f), for local runs.
        With the API on, set GH_TOKEN and GITHUB_REPOSITORY (the workflow does).
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
from collections import namedtuple

# ---------------------------------------------------------------------------
# Thresholds. Each is "older than this => alert" (strictly greater: exactly on the
# limit is still fine). They sit a little above the real schedule so a run that is
# delayed by a few hours never alerts.
# ---------------------------------------------------------------------------
THRESHOLDS = {
    # a: data/feed.json fetchedAt. Feed workflow runs every 6 h, so 12 h = two missed runs.
    "feed_max_age_hours": 12,
    # b: PVP_TIER_ASOF / TIER_CHECKED_ON / TIER_TRENDS.updated (date stamps, weekly PvPoke job).
    "tier_max_age_days": 9,
    # c: data/meta_signals.json asof (weekly meta-list job).
    "meta_max_age_days": 10,
    # d: open PR from a data bot that nobody has merged yet (warn-only).
    "bot_pr_max_age_days": 3,
    # e: no run at all in 2x the expected period => the schedule stopped (error).
    "run_gap_hours": {
        "update-events-gbl.yml": 12,        # every 6 h
        "update-pvpoke-data.yml": 15 * 24,  # weekly
        "update-meta-list.yml": 15 * 24,    # weekly
        "update-pokemon-data.yml": 15 * 24,  # weekly
    },
    # f: age of the last commit touching these files (warn-only; they only change when upstream does).
    "file_max_age_days": {"data/max_data.json": 45, "data/event_moves.json": 45},
}

BOT_PR_TITLE_PREFIXES = ("Refresh PvPoke data", "Refresh meta list", "New Pokemon detected")
BAD_CONCLUSIONS = ("failure", "cancelled", "timed_out")

Finding = namedtuple("Finding", "level check subject detail")  # level: ERROR | WARN | OK | INFO


def err(check, subject, detail):
    return Finding("ERROR", check, subject, detail)


def warn(check, subject, detail):
    return Finding("WARN", check, subject, detail)


def ok(check, subject, detail):
    return Finding("OK", check, subject, detail)


def parse_ts(s):
    """ISO timestamp ('...Z' or offset) -> aware UTC datetime, or None."""
    if not isinstance(s, str) or not s:
        return None
    try:
        d = dt.datetime.fromisoformat(s.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.astimezone(dt.timezone.utc)


def parse_day(s):
    """'YYYY-MM-DD' -> date, or None."""
    if not isinstance(s, str):
        return None
    try:
        return dt.date.fromisoformat(s.strip()[:10])
    except ValueError:
        return None


def _day_age(stamp, now):
    d = parse_day(stamp)
    return None if d is None else (now.date() - d).days


# ---------------------------------------------------------------- a. feed
def feed_heartbeat(feed, check, now):
    """Latest proof that the refresh job ran OK. feed.fetchedAt only moves when the data changes (an unchanged fetch is not
    rewritten), so the heartbeat is the newer of it and data/feed_check.json checkedAt, which every successful run of the job writes
    (the cross-check step only runs after the refresh step succeeded). A stamp more than an hour in the future is ignored."""
    stamps = []
    for src in (feed, check):
        key = "fetchedAt" if src is feed else "checkedAt"
        t = parse_ts(src.get(key)) if isinstance(src, dict) else None
        if t is not None and (t - now).total_seconds() <= 3600:
            stamps.append(t)
    return max(stamps) if stamps else None


def check_feed(feed, now, th=THRESHOLDS, check=None):
    c, subj = "a", "data/feed.json"
    if feed is None:
        return [err(c, subj, "file is missing or not valid JSON (first run? the Update Events & GBL workflow has never committed it)")]
    out = []
    t = feed_heartbeat(feed, check, now)
    if t is None:
        out.append(err(c, subj, "fetchedAt is missing or unreadable"))
    else:
        age_h = (now - t).total_seconds() / 3600
        lim = th["feed_max_age_hours"]
        if age_h > lim:
            out.append(err(c, subj, "last successful refresh %s is %.1f h old (limit %s h; fetchedAt %s, feed_check checkedAt %s): the 6-hourly feed job is not running" % (t.strftime("%Y-%m-%dT%H:%MZ"), age_h, lim, feed.get("fetchedAt"), (check or {}).get("checkedAt"))))
        else:
            out.append(ok(c, subj, "last successful refresh %.1f h ago (limit %s h)" % (age_h, lim)))
    ev = feed.get("events")
    if not isinstance(ev, list) or not ev:
        out.append(err(c, subj, "events list is empty or missing"))
    else:
        out.append(ok(c, subj, "%d events" % len(ev)))
    return out


# ---------------------------------------------------------------- b. tiers
_CONST_RE = r"""\bconst\s+%s\s*=\s*["']([^"']+)["']"""
_TRENDS_RE = r"""\bconst\s+TIER_TRENDS\s*=\s*\{\s*"updated"\s*:\s*"([^"]+)\""""


def check_tiers(mech_text, now, th=THRESHOLDS):
    c = "b"
    if mech_text is None:
        return [err(c, "pokemon-mechanics.js", "file is missing")]
    out = []
    lim = th["tier_max_age_days"]
    for name, rx in (("PVP_TIER_ASOF", _CONST_RE % "PVP_TIER_ASOF"),
                     ("TIER_CHECKED_ON", _CONST_RE % "TIER_CHECKED_ON"),
                     ("TIER_TRENDS.updated", _TRENDS_RE)):
        m = re.search(rx, mech_text)
        if not m:
            out.append(err(c, name, "not found in pokemon-mechanics.js (renamed or reformatted? update scripts/data_health.py)"))
            continue
        age = _day_age(m.group(1), now)
        if age is None:
            out.append(err(c, name, "value %r is not a YYYY-MM-DD date" % m.group(1)))
        elif age > lim:
            out.append(err(c, name, "%s is %d days old (limit %d): the weekly PvPoke refresh has not landed (an open 'Refresh PvPoke data' PR may be waiting for merge)" % (m.group(1), age, lim)))
        else:
            out.append(ok(c, name, "%s, %d days old (limit %d)" % (m.group(1), age, lim)))
    return out


# ---------------------------------------------------------------- c. meta list
def check_meta(meta, now, th=THRESHOLDS):
    c, subj = "c", "data/meta_signals.json"
    if meta is None:
        return [err(c, subj, "file is missing or not valid JSON (first run? the Update meta list workflow has never produced it)")]
    age = _day_age(meta.get("asof"), now)
    lim = th["meta_max_age_days"]
    if age is None:
        return [err(c, subj, "asof is missing or not a YYYY-MM-DD date")]
    if age > lim:
        return [err(c, subj, "asof %s is %d days old (limit %d): the weekly meta-list refresh has not landed (an open 'Refresh meta list' PR may be waiting for merge)" % (meta["asof"], age, lim))]
    return [ok(c, subj, "asof %s, %d days old (limit %d)" % (meta["asof"], age, lim))]


# ---------------------------------------------------------------- d. bot PRs (warn-only)
def check_bot_prs(prs, now, th=THRESHOLDS):
    c = "d"
    out = []
    lim = th["bot_pr_max_age_days"]
    for p in prs or []:
        title = p.get("title") or ""
        if not title.startswith(BOT_PR_TITLE_PREFIXES):
            continue
        t = parse_ts(p.get("created_at"))
        if t is None:
            continue
        age_d = (now - t).total_seconds() / 86400
        subj = "#%s %s" % (p.get("number"), title)
        if age_d > lim:
            out.append(warn(c, subj, "open for %.1f days (limit %d): review and merge or close" % (age_d, lim)))
        else:
            out.append(ok(c, subj, "open %.1f days" % age_d))
    if not out:
        out.append(ok(c, "data bot PRs", "none open"))
    return out


# ---------------------------------------------------------------- e. workflow runs
def check_runs(runs_by_workflow, now, th=THRESHOLDS):
    """runs_by_workflow: {file: list of run dicts from the Actions API, or None if the query failed}."""
    c = "e"
    out = []
    for wf, gap_h in th["run_gap_hours"].items():
        runs = runs_by_workflow.get(wf)
        if runs is None:
            out.append(err(c, wf, "could not query its runs from the GitHub API"))
            continue
        dated = [(parse_ts(r.get("created_at")), r) for r in runs]
        dated = [(t, r) for t, r in dated if t is not None]
        if not dated:
            out.append(err(c, wf, "has no completed run at all (new workflow, or the schedule was disabled after 60 days of repo inactivity)"))
            continue
        t, r = max(dated, key=lambda x: x[0])
        concl = r.get("conclusion")
        url = r.get("html_url") or ""
        gap = (now - t).total_seconds() / 3600
        bad = False
        if concl in BAD_CONCLUSIONS:
            out.append(err(c, wf, "latest completed run %s at %s %s" % (concl, r.get("created_at"), url)))
            bad = True
        if gap > gap_h:
            out.append(err(c, wf, "no run for %.1f h (limit %s h = 2x its period): the schedule has stopped" % (gap, gap_h)))
            bad = True
        if not bad:
            out.append(ok(c, wf, "latest run %s, %.1f h ago (limit %s h)" % (concl, gap, gap_h)))
    return out


# ---------------------------------------------------------------- f. file ages (warn-only)
def check_file_ages(last_commit_days, now, th=THRESHOLDS):
    """last_commit_days: {path: 'YYYY-MM-DD' or None when unknown}."""
    c = "f"
    out = []
    for path, lim in th["file_max_age_days"].items():
        stamp = last_commit_days.get(path)
        age = _day_age(stamp, now)
        if age is None:
            out.append(Finding("INFO", c, path, "last commit date unavailable (shallow checkout or no API): skipped"))
        elif age > lim:
            out.append(warn(c, path, "last committed %s, %d days ago (limit %d); fine if upstream has not changed" % (stamp, age, lim)))
        else:
            out.append(ok(c, path, "last committed %s, %d days ago (limit %d)" % (stamp, age, lim)))
    return out


# ---------------------------------------------------------------- reporting
def exit_code(findings):
    return 1 if any(f.level == "ERROR" for f in findings) else 0


def _esc(s):
    return s.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def annotations(findings):
    lines = []
    for f in findings:
        if f.level == "ERROR":
            lines.append("::error::[%s] %s: %s" % (f.check, _esc(f.subject), _esc(f.detail)))
        elif f.level == "WARN":
            lines.append("::warning::[%s] %s: %s" % (f.check, _esc(f.subject), _esc(f.detail)))
    return lines


def summary_table(findings, now):
    icon = {"OK": "ok", "WARN": "WARN", "ERROR": "FAIL", "INFO": "skip"}
    rows = ["## Data health %s" % now.strftime("%Y-%m-%d %H:%M UTC"), "",
            "| Check | Subject | Status | Detail |", "|---|---|---|---|"]
    for f in findings:
        rows.append("| %s | %s | %s | %s |" % (f.check, f.subject.replace("|", "/"), icon[f.level], f.detail.replace("|", "/")))
    return "\n".join(rows) + "\n"


# ---------------------------------------------------------------- I/O (main only)
def _read_json(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def _read_text(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return fh.read()
    except OSError:
        return None


def _gh_json(endpoint, tries=3):
    last = None
    for _ in range(tries):
        try:
            r = subprocess.run(["gh", "api", endpoint], capture_output=True, text=True, timeout=60)
            if r.returncode == 0:
                return json.loads(r.stdout)
            last = r.stderr.strip()
        except (OSError, ValueError, subprocess.TimeoutExpired) as e:
            last = str(e)
    sys.stderr.write("gh api %s failed: %s\n" % (endpoint, last))
    return None


def _last_commit_day(path, root, repo, use_api):
    if use_api and repo:
        d = _gh_json("repos/%s/commits?path=%s&per_page=1" % (repo, path))
        if isinstance(d, list) and d:
            return ((d[0].get("commit") or {}).get("committer") or {}).get("date", "")[:10] or None
    try:
        sh = subprocess.run(["git", "-C", root, "rev-parse", "--is-shallow-repository"], capture_output=True, text=True).stdout.strip()
        if sh == "false":
            r = subprocess.run(["git", "-C", root, "log", "-1", "--format=%cs", "--", path], capture_output=True, text=True)
            return r.stdout.strip() or None
    except OSError:
        pass
    return None


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo-root", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    ap.add_argument("--no-api", action="store_true")
    a = ap.parse_args(argv)
    root = a.repo_root
    now = dt.datetime.now(dt.timezone.utc)
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    use_api = not a.no_api and bool(repo)

    findings = []
    findings += check_feed(_read_json(os.path.join(root, "data/feed.json")), now, check=_read_json(os.path.join(root, "data/feed_check.json")))
    findings += check_tiers(_read_text(os.path.join(root, "pokemon-mechanics.js")), now)
    findings += check_meta(_read_json(os.path.join(root, "data/meta_signals.json")), now)
    if use_api:
        prs = _gh_json("repos/%s/pulls?state=open&per_page=100" % repo)
        if prs is None:
            findings.append(warn("d", "open PRs", "could not list pull requests; PR-age check skipped"))
        else:
            findings += check_bot_prs(prs, now)
        runs = {}
        for wf in THRESHOLDS["run_gap_hours"]:
            d = _gh_json("repos/%s/actions/workflows/%s/runs?per_page=5&status=completed" % (repo, wf))
            runs[wf] = d.get("workflow_runs", []) if isinstance(d, dict) else None
        findings += check_runs(runs, now)
    else:
        findings.append(Finding("INFO", "d/e", "GitHub API", "skipped (--no-api or GITHUB_REPOSITORY unset)"))
    days = {p: _last_commit_day(p, root, repo, use_api) for p in THRESHOLDS["file_max_age_days"]}
    findings += check_file_ages(days, now)

    for line in annotations(findings):
        print(line)
    table = summary_table(findings, now)
    print(table)
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as fh:
            fh.write(table)
    return exit_code(findings)


if __name__ == "__main__":
    sys.exit(main())
