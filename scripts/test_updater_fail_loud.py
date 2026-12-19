#!/usr/bin/env python3
"""The data updaters fail loud and write nothing when they fail (offline, fake sources):

  update_pokemon_data.main()  returns non-zero (and the script exits non-zero) when the CPM or Power-Up refresh fails, when a block marker is
                              missing, or when the base stats the app really uses (SPECIES_GM over the literal table) disagree with pogoapi.net;
                              on a failed refresh pokemon-mechanics.js and the GITHUB_OUTPUT file are untouched. A clean run returns 0.
  verify_feed_official.py     without --strict always exits 0; with --strict exits 1 on a mismatch and 2 when the page is unreachable.
USAGE: python3 scripts/test_updater_fail_loud.py"""
import contextlib, io, json, os, re, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import update_pokemon_data as u

fails = []
def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:400]))
    if not ok: fails.append(name)

REAL = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8", newline="").read()
OK_CPM = lambda: ("const CPM = {\n  1: 0.094\n};", 1)
OK_PU = lambda: (u.POWERUP_START_MARKER + "\nconst _POWERUP_RUNS = [[1, 1, 1, 0]];\n" + u.POWERUP_END_MARKER, 1)
def boom(*a): raise RuntimeError("pogoapi.net is down")

def run(mech_text, cpm=OK_CPM, pu=OK_PU, authoritative=None):
    """Run u.main() on a temp copy of pokemon-mechanics.js; returns (rc, mech text afterwards, GITHUB_OUTPUT text or None)."""
    with tempfile.TemporaryDirectory() as d:
        mech, out = os.path.join(d, "pokemon-mechanics.js"), os.path.join(d, "out.txt")
        open(mech, "w", encoding="utf-8", newline="").write(mech_text)
        saved = (u.MECH_PATH, u.build_authoritative, u.build_cpm_block, u.build_powerup_block)
        try:
            u.MECH_PATH = mech
            final = u.final_base_stats(mech_text)
            u.build_authoritative = authoritative or (lambda: {dex: ("x", s) for dex, s in final.items()})
            u.build_cpm_block, u.build_powerup_block = cpm, pu
            os.environ["GITHUB_OUTPUT"] = out
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                try:
                    rc = u.main()
                except SystemExit as e:
                    rc = e.code
        finally:
            u.MECH_PATH, u.build_authoritative, u.build_cpm_block, u.build_powerup_block = saved
            os.environ.pop("GITHUB_OUTPUT", None)
        return rc, open(mech, encoding="utf-8", newline="").read(), (open(out).read() if os.path.exists(out) else None)

rc, after, out = run(REAL, cpm=lambda: ("const CPM = {\n  1: 0.094\n};", 1))
check("a clean run returns 0 (the fake CPM table is written, the rest agrees)", rc == 0 and after != REAL and out is not None, rc)
rc, after, out = run(REAL, authoritative=lambda: {})
check("a run with no new data returns 0", rc == 0, rc)

for label, kw in (("the CPM refresh fails", dict(cpm=boom)), ("the Power-Up refresh fails", dict(pu=boom))):
    rc, after, out = run(REAL, **kw)
    check("%s: non-zero, pokemon-mechanics.js unchanged, no outputs written" % label, rc not in (0, None) and after == REAL and out is None, (rc, after == REAL, out))
final = u.final_base_stats(REAL)
dex = sorted(final)[0]
bad = lambda: {dex: ("x", [final[dex][0] + 1, final[dex][1], final[dex][2]])}
rc, after, out = run(REAL, cpm=boom, authoritative=bad)
check("a failed refresh also blocks a base-stat fix from being written", rc not in (0, None) and after == REAL and out is None, (rc, after == REAL))
no_marker = REAL.replace(u.POWERUP_END_MARKER, "// gone")
rc, after, out = run(no_marker)
check("a missing Power-Up block marker is a failure, not a warning", rc not in (0, None) and after == no_marker, rc)

# The old Dugtrio shape: SPECIES_GM says Def 134, the literal table (= pogoapi) says 136.
old_dugtrio = REAL.replace('"51":"167,136,111|', '"51":"167,134,111|')
check("the fixture really has the old SPECIES_GM row", old_dugtrio != REAL)
rc, after, out = run(old_dugtrio, authoritative=lambda: {d: ('x', s) for d, s in final.items()})
check("SPECIES_GM disagreeing with pogoapi.net after the overwrite makes the run fail (literal agrees, final does not)", rc not in (0, None), rc)
rc, after, out = run(REAL)
check("the same check passes on the real file (Dugtrio 136 everywhere)", rc == 0, rc)

check("the script exits with main()'s return value", re.search(r"^\s*sys\.exit\(main\(\)\)", open(os.path.join(HERE, "update_pokemon_data.py"), encoding="utf-8").read(), re.M) is not None)

# ---- verify_feed_official.py ----
import verify_feed_official as v
check("exit codes: ok 0, mismatch 1, unreachable 2, unreadable 2", [v.exit_code(s) for s in ("ok", "mismatch", "unreachable", "unreadable")] == [0, 1, 2, 2])
with tempfile.TemporaryDirectory() as d:
    os.makedirs(os.path.join(d, "scripts")); os.makedirs(os.path.join(d, "data"))
    shutil.copy(os.path.join(HERE, "verify_feed_official.py"), os.path.join(d, "scripts"))
    feed = {"gbl": [{"season": "Season 99", "leagues": [{"name": "Great League"}, {"name": "Zzyzx Cup: Great League Edition"}]}]}
    json.dump(feed, open(os.path.join(d, "data", "feed.json"), "w"))
    env = dict(os.environ, https_proxy="http://127.0.0.1:9", HTTPS_PROXY="http://127.0.0.1:9", no_proxy="", NO_PROXY="")
    def cli(*args):
        p = subprocess.run([sys.executable, "-I", os.path.join(d, "scripts", "verify_feed_official.py")] + list(args), env=env, capture_output=True, text=True, timeout=120)
        return p.returncode, json.load(open(os.path.join(d, "data", "feed_check.json")))["status"]
    check("unreachable page, no flag: exit 0 (never breaks a workflow)", cli() == (0, "unreachable"), cli())
    check("unreachable page, --strict: exit 2", cli("--strict") == (2, "unreachable"), cli("--strict"))
    # a readable page that does not name the feed's cup: mismatch
    page = "<html><body>" + "GO Battle League season announcement. Play the Battle League. " * 40 + "The Ultra Premier Cup returns.</body></html>"
    class R:
        def read(self): return page.encode()
    saved = (v.OUT, v.FEED, v.urllib.request.urlopen)
    try:
        v.OUT, v.FEED = os.path.join(d, "data", "feed_check.json"), os.path.join(d, "data", "feed.json")
        v.urllib.request.urlopen = lambda *a, **k: R()
        with contextlib.redirect_stdout(io.StringIO()):
            st = v.main()
    finally:
        v.OUT, v.FEED, v.urllib.request.urlopen = saved
    check("a readable page that lacks a feed cup is a mismatch, exit code 1 under --strict", st == "mismatch" and v.exit_code(st) == 1, st)

print("%d failed" % len(fails))
sys.exit(1 if fails else 0)
