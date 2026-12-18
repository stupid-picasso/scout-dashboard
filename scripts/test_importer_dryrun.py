#!/usr/bin/env python3
"""test_importer_dryrun.py - the weekly data importers, run the way the scheduled workflows run them (a real process, the real CLI) on RECORDED
input, with no network and no commit. It pins two things and no weekly data value:

  1. A normal response: the importer exits 0 and the block it writes is structurally valid (schema, counts, no empty table, form keys such as
     `corsola_galarian` kept, tiers ordered by score, shadow rows folded into their species, the file still parses as JavaScript).
  2. A bad response (an empty list, `{}`, `null`, text that is not JSON, a truncated file, an HTTP error, a file of the wrong shape, rows with no
     score): the importer exits NON-ZERO and pokemon-mechanics.js (data/meta_signals.json for the meta list) is byte-identical afterwards. An
     importer that "succeeds" on an empty upstream would commit an empty table and the weekly PR would look fine until the app lost its tiers.

Each structural validator is also run on a doctored copy of a good block (a tier of "Z", an empty table, a lost form key, an unsorted list) and must
reject it, so a validator that stopped checking would fail here too.

Recorded input: scripts/fixtures/importer/rankings_great_trim.json (160 real PvPoke ranking rows, trimmed, 121 species incl. regional forms and
Shadows) and the existing scripts/fixtures/gm/* and scripts/fixtures/meta_list_fixture.json. Where a positive run needs a tiny game master the
copy of the scripts it runs has its MIN_* size guards lowered (as scripts/fixtures/gm/harness.py does); every refusal run uses the real guards.

USAGE: python3 scripts/test_importer_dryrun.py
"""
import json, os, re, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import gm_lib

FIX = os.path.join(HERE, "fixtures", "importer")
GMFIX = os.path.join(HERE, "fixtures", "gm")
RANK_TRIM = os.path.join(FIX, "rankings_great_trim.json")
GM_SMALL = os.path.join(GMFIX, "game_master_small.json")
PVPOKE_SMALL = os.path.join(GMFIX, "pvpoke_small.json")
REAL = open(os.path.join(ROOT, "pokemon-mechanics.js"), encoding="utf-8", newline="").read()
TODAY = "2026-12-20"

fails = []


def check(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + ("" if ok else "  " + str(detail)[:400]))
    if not ok:
        fails.append(name)


# ---- running a script like the workflow does, with recorded responses ----------------------------------------------------------------------
SHIM = r'''
import json, os, runpy, sys, time, urllib.error, urllib.request
routes = json.load(open(os.environ["DRYRUN_ROUTES"]))
scripts = os.environ["DRYRUN_SCRIPTS"]
time.sleep = lambda s: None          # gm_lib.fetch_json sleeps between retries; the recorded answer will not change
class Resp:
    def __init__(self, b): self.b = b
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def read(self): return self.b
def fake(req, timeout=None, *a, **k):
    url = getattr(req, "full_url", req)
    for sub, kind, val in routes:
        if sub in url:
            if kind == "status":
                raise urllib.error.HTTPError(url, int(val), "recorded", {}, None)
            return Resp(open(val, "rb").read() if kind == "file" else val.encode("utf-8"))
    raise AssertionError("unexpected network request: " + url)
urllib.request.urlopen = fake
script = os.path.join(scripts, sys.argv[1])
sys.argv = [script] + sys.argv[2:]
sys.path.insert(0, scripts)
runpy.run_path(script, run_name="__main__")
'''


KEEP_REAL_GUARDS = {"import_pvpoke_gamemaster.py": ("MIN_SIM", "MIN_META")}   # about the rankings, which the recording holds in full


def lowered_scripts(dest):
    """A copy of the python scripts with the MIN_* size guards about game-master / moves / species files set to 1 (the recordings are tiny)."""
    os.makedirs(dest, exist_ok=True)
    for f in os.listdir(HERE):
        if f.endswith(".py"):
            t = open(os.path.join(HERE, f), encoding="utf-8").read()
            t = re.sub(r"(?m)^(MIN_[A-Z_]+) = (\d+)", lambda m: "%s = %s" % (m.group(1), m.group(2) if m.group(1) in KEEP_REAL_GUARDS.get(f, ()) else 1), t)
            open(os.path.join(dest, f), "w", encoding="utf-8").write(t)
    return dest


def run(script, args=(), mech=REAL, routes=(), scripts=HERE, extra_files=None):
    """Run scripts/<script> in a fresh work dir holding pokemon-mechanics.js = `mech`. Returns rc, stdout, stderr, the file afterwards."""
    with tempfile.TemporaryDirectory() as tmp:
        work = os.path.join(tmp, "work")
        os.makedirs(work)
        mp = os.path.join(work, "pokemon-mechanics.js")
        open(mp, "w", encoding="utf-8", newline="").write(mech)
        for name, body in (extra_files or {}).items():
            open(os.path.join(work, name), "w", encoding="utf-8", newline="").write(body)
        rj = os.path.join(tmp, "routes.json")
        json.dump([list(r) for r in routes], open(rj, "w"))
        sj = os.path.join(tmp, "shim.py")
        open(sj, "w").write(SHIM)
        env = {k: v for k, v in os.environ.items() if k not in ("GAME_MASTER_FILE", "PYTHONPATH")}
        env.update(DRYRUN_ROUTES=rj, DRYRUN_SCRIPTS=scripts)
        r = subprocess.run([sys.executable, "-I", sj, script] + [str(a) for a in args], cwd=work, env=env, capture_output=True, text=True, timeout=300)
        return r.returncode, r.stdout, r.stderr, open(mp, encoding="utf-8", newline="").read()


def js_parses(text):
    """True when `node --check` accepts the file (skipped, and True, without node)."""
    if not shutil.which("node"):
        return True
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "m.js")
        open(p, "w", encoding="utf-8", newline="").write(text)
        return subprocess.run(["node", "--check", p], capture_output=True).returncode == 0


def consts(text, block):
    """{NAME: parsed JSON} for the `const NAME = <json>;` lines of one generated block."""
    m = gm_lib.block_pattern(block).search(text)
    if not m:
        return None
    return {n: json.loads(v) for n, v in re.findall(r"^const (\w+) = (.*);$", m.group(0), re.M)}


# ---- structural validators: each returns a list of problems -------------------------------------------------------------------------------
TIERS = "SABC"
SID = re.compile(r"^[a-z0-9_]+$")
PACK = re.compile(r"^[a-z0-9_]+:\d+(\|[a-z0-9_]+:\d+)*$")


def tier_table_problems(tab, label, min_n, expect_ids=(), partial=False):
    """partial: a table cut to a league's best rows (Little / Master / Mega / cups): the 4/11/20 % split is not expected of it."""
    bad = []
    if not isinstance(tab, dict) or len(tab) < min_n:
        return ["%s: %s species (want at least %d)" % (label, len(tab) if hasattr(tab, "__len__") else tab, min_n)]
    scored = []
    for k, e in tab.items():
        if not SID.match(k):
            bad.append("%s: odd key %r" % (label, k))
        if not isinstance(e, dict) or not ("score" in e or "shadowScore" in e):
            bad.append("%s: %s has no score" % (label, k))
            continue
        for sk, tk in (("score", "tier"), ("shadowScore", "shadowTier")):
            if sk in e:
                if not (isinstance(e[sk], (int, float)) and 0 <= e[sk] <= 100) or e.get(tk) not in tuple(TIERS):
                    bad.append("%s: %s %s/%s = %r/%r" % (label, k, sk, tk, e[sk], e.get(tk)))
                else:
                    scored.append((e[sk], TIERS.index(e[tk])))
        for mk in ("moves", "shadowMoves"):
            if mk in e and not (isinstance(e[mk], str) and len(e[mk].split("|")) >= 2 and all(e[mk].split("|"))):
                bad.append("%s: %s %s %r" % (label, k, mk, e[mk]))
        for pk in ("cn", "mu", "shadowCn", "shadowMu"):
            if pk in e and e[pk] and not PACK.match(e[pk]):
                bad.append("%s: %s %s %r" % (label, k, pk, e[pk]))
    scored.sort(key=lambda x: -x[0])
    if any(scored[i][1] > scored[i + 1][1] for i in range(len(scored) - 1)):
        bad.append("%s: a higher score has a lower tier than a lower score" % label)
    n = len(tab)
    s = sum(1 for e in tab.values() if e.get("tier") == "S")
    sa = s + sum(1 for e in tab.values() if e.get("tier") == "A")
    c = sum(1 for e in tab.values() if e.get("tier") == "C")
    if not partial and not (s >= 1 and s <= 0.10 * n + 1 and sa <= 0.30 * n + 1 and c >= 0.5 * n):
        bad.append("%s: tier counts S %d, S+A %d, C %d of %d are not the rank-based 4%% / 15%% / 55%%+ split" % (label, s, sa, c, n))
    for sid in expect_ids:
        base = sid[:-len("_shadow")] if sid.endswith("_shadow") else sid
        if base not in tab:
            bad.append("%s: form key %s was lost" % (label, base))
        elif sid.endswith("_shadow") and "shadowScore" not in tab[base]:
            bad.append("%s: %s has no shadow row" % (label, base))
    return bad


def pvpoke_gm_problems(c, small=False):
    bad = []
    want = ("PVP_FAST_MOVES", "SPECIES_META", "PVP_CHARGED_MOVES", "PVP_SIM_GREAT", "PVP_SIM_ULTRA", "PVP_META_GREAT", "PVP_META_ULTRA")
    if not c or any(not c.get(k) for k in want):
        return ["PVPOKE_GM: an empty or missing table: " + str([k for k in want if not (c or {}).get(k)])]
    if not small and not (len(c["PVP_FAST_MOVES"]) >= 30 and len(c["PVP_CHARGED_MOVES"]) >= 80 and len(c["SPECIES_META"]) >= 500):
        bad.append("PVPOKE_GM: counts out of range")
    for k, v in c["PVP_FAST_MOVES"].items():
        if not (SID.match(k) and len(v) == 4 and isinstance(v[0], str) and all(isinstance(x, int) for x in v[1:])):
            bad.append("fast move %s %r" % (k, v))
    for k, v in c["PVP_CHARGED_MOVES"].items():
        if not (SID.match(k) and len(v) == 6 and isinstance(v[0], str) and isinstance(v[2], int)):
            bad.append("charged move %s %r" % (k, v))
    for k, v in c["SPECIES_META"].items():
        if not (SID.match(k) and re.match(r"^[a-z]+(/[a-z]+)?\|[^|]*\|[^|]*$", v)):
            bad.append("species meta %s %r" % (k, v))
    for k in ("PVP_SIM_GREAT", "PVP_SIM_ULTRA"):
        if not all(len(r) == 7 and SID.match(r[0]) and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] and r[5] for r in c[k]):
            bad.append(k + " has a malformed row")
    for k in ("PVP_META_GREAT", "PVP_META_ULTRA"):
        if not all(len(r) == 5 and SID.match(r[0]) and r[1] > 0 and r[4] for r in c[k]):
            bad.append(k + " has a malformed row")
    return bad


def trends_problems(tr, today):
    if not isinstance(tr, dict) or tr.get("updated") != today or not isinstance(tr.get("changes"), list):
        return ["TIER_TRENDS: bad header %r" % (tr if not isinstance(tr, dict) else tr.get("updated"))]
    bad = []
    for c in tr["changes"]:
        if sorted(c) != ["f", "l", "on", "s", "t"] or c["l"] not in ("great", "ultra", "little", "master") or c["f"] == c["t"] \
                or not all(x in tuple(TIERS) + ("-",) for x in (c["f"], c["t"])) or not re.match(r"^\d{4}-\d\d-\d\d$", c["on"]):
            bad.append("change %r" % (c,))
    return bad


def stamp_problems(c, asof, checked):
    c = c or {}
    return [] if (c.get("PVP_TIER_ASOF") == asof and c.get("TIER_CHECKED_ON") == checked and len(c) == 2) else ["TIER_STAMP is %r" % (c,)]


META_KEYS = ["d", "f", "pv", "s", "sim", "ss", "t", "tr"]
META_FLAGS = ["", "sim-high", "sim-low", "up", "down", "form"]


def meta_problems(d, need=("great",)):
    bad = []
    if not (isinstance(d, dict) and re.match(r"^\d{4}-\d\d-\d\d$", str(d.get("asof"))) and isinstance(d.get("sources"), list) and d["sources"] and isinstance(d.get("caveat"), str)):
        return ["meta list: bad header"]
    lg = d.get("leagues") or {}
    for k in need:
        if not lg.get(k) or not lg[k].get("rows"):
            bad.append("meta list: %s is missing or empty" % k)
    for k, l in lg.items():
        rows = l.get("rows") or []
        if not rows or not isinstance(l.get("rho"), (int, float)):
            bad.append("%s: no rows or no rank correlation" % k)
        seen = set()
        for i, r in enumerate(rows):
            if sorted(r) != META_KEYS or r["f"] not in META_FLAGS or r["t"] not in tuple(TIERS) or r["s"] in seen or not isinstance(r["sim"], int):
                bad.append("%s: bad row %r" % (k, r))
            seen.add(r.get("s"))
            if i and r["pv"] > rows[i - 1]["pv"]:
                bad.append("%s: %s not sorted by PvPoke score" % (k, r["s"]))
    return bad


# ---- recorded responses -------------------------------------------------------------------------------------------------------------------
rank_rows = json.load(open(RANK_TRIM, encoding="utf-8"))
trim_ids = [r["speciesId"] for r in rank_rows]
pvpoke = json.load(open(PVPOKE_SMALL, encoding="utf-8"))
RAW = "raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/"
GM_URL_PART = "PokeMiners/game_masters"


def good_routes(small_gm=False):
    r = [("colormega", "status", 404), ("retro", "status", 404), ("fantasy", "status", 404), ("/rankings/", "file", RANK_TRIM)]
    if small_gm:
        r += [("gamemaster/moves.json", "text", json.dumps(pvpoke["moves"])), ("gamemaster/pokemon.json", "text", json.dumps(pvpoke["pokemon"]))]
    return r


def upstream_failures(first):
    """What the first URL a script asks for might answer instead of the real file: (label, routes)."""
    junk = [("an empty list", "text", "[]"), ("an empty object", "text", "{}"), ("null", "text", "null"), ("not JSON", "text", "<html>Service Unavailable</html>"),
            ("a truncated file", "text", '[{"speciesId":"azumarill","speciesName":"Azu'), ("an empty body", "text", ""),
            ("rows with no score", "text", json.dumps([{"speciesId": "x%d" % i, "moveset": ["a", "b", "c"]} for i in range(300)])),
            ("five rows", "text", json.dumps(rank_rows[:5])), ("HTTP 500", "status", 500), ("HTTP 404", "status", 404)]
    return [(label, [(first, kind, val)]) for label, kind, val in junk]


# ---- 1. import_pvp_tier_data.py -----------------------------------------------------------------------------------------------------------
rc, out, err, mech = run("import_pvp_tier_data.py", routes=good_routes())
check("tier data: a recorded ranking is imported (exit 0, no unexpected request)", rc == 0 and "unexpected network request" not in err, (rc, err[-300:]))
c = consts(mech, "PVP_TIER") or {}
check("tier data: the block holds Great, Ultra, Little, Master, Mega and the cup tables", all(k in c for k in ("PVP_TIER_GREAT", "PVP_TIER_ULTRA", "PVP_TIER_LITTLE", "PVP_TIER_MASTER", "PVP_TIER_MEGA", "PVP_CUP_TABLES")), sorted(c))
great = c.get("PVP_TIER_GREAT")
check("tier data: the Great table is structurally valid and keeps every regional form and Shadow row of the recording", not tier_table_problems(great, "great", 100, trim_ids), tier_table_problems(great, "great", 100, trim_ids)[:4])
check("tier data: the Ultra table is structurally valid", not tier_table_problems(c.get("PVP_TIER_ULTRA"), "ultra", 100), tier_table_problems(c.get("PVP_TIER_ULTRA"), "ultra", 100)[:4])
for k in ("PVP_TIER_LITTLE", "PVP_TIER_MASTER", "PVP_TIER_MEGA"):
    check("tier data: %s is valid and capped at 80" % k, not tier_table_problems(c.get(k), k, 20, partial=True) and len(c[k]) <= 80, tier_table_problems(c.get(k), k, 20, partial=True)[:3])
cups = c.get("PVP_CUP_TABLES") or {}
check("tier data: a cup whose file is missing (404) is skipped, the others are kept and non-empty", cups and "retro@1500" not in cups and "colormega@1500" not in cups
      and all(len(t) >= 20 and not tier_table_problems(t, k, 20, partial=True) for k, t in cups.items()), sorted(cups))
check("tier data: pokemon-mechanics.js is still valid JavaScript and the block sits once, between the same neighbours", js_parses(mech) and mech.count("// GENERATED BLOCK: PVP_TIER (") == 1
      and mech.index("// END GENERATED BLOCK: PVP_TIER") < mech.index("function pvpTierFor("), "")
check("tier data: nothing outside the block changed", gm_lib.block_pattern("PVP_TIER").sub("", mech) == gm_lib.block_pattern("PVP_TIER").sub("", REAL))
rc2, _, _, mech2 = run("import_pvp_tier_data.py", mech=mech, routes=good_routes())
check("tier data: a second run on the same input leaves the file byte-identical", rc2 == 0 and mech2 == mech)
# mutations: each doctored block must be rejected
bad_tab = json.loads(json.dumps(great))
first = next(iter(bad_tab))
doctored = [("an empty table", {}), ("a lost form key", {k: v for k, v in great.items() if k != "corsola_galarian"}),
            ("a tier of Z", dict(great, **{first: dict(great[first], tier="Z")})), ("a score of 150", dict(great, **{first: dict(great[first], score=150)})),
            ("every species S", {k: dict(v, tier="S") for k, v in great.items()}), ("a one-move moveset", dict(great, **{first: dict(great[first], moves="tackle")}))]
for label, tab in doctored:
    check("tier data validator rejects " + label, bool(tier_table_problems(tab, "great", 100, trim_ids)))

for league in ("1500", "2500"):
    for label, routes in upstream_failures("all/overall/rankings-%s.json" % league):
        rc, out, err, mech_after = run("import_pvp_tier_data.py", routes=routes + good_routes())
        check("tier data: the %s ranking answered with %s exits non-zero and writes nothing" % ("Great" if league == "1500" else "Ultra", label), rc != 0 and mech_after == REAL, (rc, err[-200:]))
rc, out, err, mech_after = run("import_pvp_tier_data.py", routes=[("little/overall/rankings-500.json", "text", "[]")] + good_routes())
check("tier data: an empty Little table exits non-zero and writes nothing", rc != 0 and mech_after == REAL, (rc, err[-200:]))

# ---- 2. import_pvpoke_gamemaster.py -------------------------------------------------------------------------------------------------------
LOW = lowered_scripts(tempfile.mkdtemp(prefix="dryrun_scripts_"))
rc, out, err, mech = run("import_pvpoke_gamemaster.py", routes=good_routes(small_gm=True), scripts=LOW)
c = consts(mech, "PVPOKE_GM")
check("pvpoke game master: recorded input is imported (small moves / species files, guards lowered)", rc == 0 and "unexpected network request" not in err, (rc, err[-300:]))
check("pvpoke game master: the block is structurally valid (every table non-empty, rows well formed)", not pvpoke_gm_problems(c, small=True), pvpoke_gm_problems(c, small=True)[:4])
check("pvpoke game master: the sim pool and meta list come from the ranking order (best first, capped)", c and len(c["PVP_SIM_GREAT"]) == 150 and len(c["PVP_META_GREAT"]) == 25 and c["PVP_META_GREAT"][0][0] == rank_rows[0]["speciesId"], c and c["PVP_META_GREAT"][:1])
check("pvpoke game master: pokemon-mechanics.js is still valid JavaScript with nothing changed outside the block", js_parses(mech)
      and gm_lib.block_pattern("PVPOKE_GM").sub("", mech) == gm_lib.block_pattern("PVPOKE_GM").sub("", REAL))
for label, d in (("an empty block", {}), ("an empty move table", dict(c, PVP_FAST_MOVES={})), ("a malformed sim row", dict(c, PVP_SIM_GREAT=[["x", 1]])), ("an empty meta list", dict(c, PVP_META_ULTRA=[]))):
    check("pvpoke game master validator rejects " + label, bool(pvpoke_gm_problems(d if d else None, small=True)))
# the real guards on the same recording: the small moves / species files are "too small", the rankings alone are fine
rc, out, err, mech_after = run("import_pvpoke_gamemaster.py", routes=good_routes(small_gm=True))
check("pvpoke game master: moves and species files far below the live size are refused (real guards)", rc != 0 and mech_after == REAL, (rc, err[-200:]))
for what in ("gamemaster/moves.json", "gamemaster/pokemon.json", "rankings/all/overall/rankings-1500.json", "rankings/all/overall/rankings-2500.json"):
    for label, routes in upstream_failures(what):
        if label == "five rows" and "rankings" not in what:
            continue
        rc, out, err, mech_after = run("import_pvpoke_gamemaster.py", routes=routes + good_routes(small_gm=True), scripts=LOW)
        check("pvpoke game master: %s answered with %s exits non-zero and writes nothing" % (what.split("/")[-1], label), rc != 0 and mech_after == REAL, (rc, err[-200:]))

# ---- 3. the game-master importers: a normal game master, and refusals ---------------------------------------------------------------------
gm_small_text = open(GM_SMALL, encoding="utf-8").read()
BLOCKS_OF = {"import_mega_levels.py": ("SPECIES_GM", "SPECIES_FAMILY", "MEGA_LEVEL_DATA"), "import_size_data.py": ("SIZE_DATA",), "import_species_class.py": ("SPECIES_CLASS",),
             "import_evolution_branches.py": ("EVOLUTION_BRANCHES",)}
with tempfile.TemporaryDirectory() as gdir:
    gmp = os.path.join(gdir, "gm.json")
    open(gmp, "w", encoding="utf-8").write(gm_small_text)
    for script, blocks in BLOCKS_OF.items():
        rc, out, err, mech = run(script, [gmp], scripts=LOW)
        parsed = {b: consts(mech, b) for b in blocks}
        check("%s: recorded game master is imported and every block it owns is non-empty" % script, rc == 0 and all(parsed[b] and all(v for v in parsed[b].values()) for b in blocks), (rc, err[-200:], parsed))
        check("%s: pokemon-mechanics.js is still valid JavaScript" % script, js_parses(mech))
    rc, out, err, mech = run("import_move_data.py", [gmp], scripts=LOW)   # writes a snippet beside the script, not into pokemon-mechanics.js
    check("import_move_data.py: recorded game master converts (exit 0)", rc == 0 and mech == REAL, (rc, err[-200:]))
    for f in ("_authoritative_moves.js.snippet",):   # it wrote into the copy of the scripts, never the repo
        check("import_move_data.py: its snippet is an object literal with moves in it, written next to the copied script", re.search(r"^\s*\"[a-z0-9 ']+\": \{ type: \"[A-Za-z]+\", power: \d+", open(os.path.join(LOW, f), encoding="utf-8").read(), re.M) is not None
              if os.path.exists(os.path.join(LOW, f)) else False)

GM_BAD = [("an empty list", "[]"), ("an empty object", "{}"), ("null", "null"), ("not JSON", "<html>Bad gateway</html>"), ("a truncated file", gm_small_text[:300]),
          ("an empty file", ""), ("a recorded game master with far too few species", gm_small_text),
          ("templates with no pokemonSettings", json.dumps([{"templateId": "V%04d_X" % i, "data": {}} for i in range(400)]))]
WEEKLY_GM = [("import_mega_levels.py", []), ("import_size_data.py", []), ("import_species_class.py", []), ("import_evolution_branches.py", []),
             ("import_evolution_needs.py", ["--form-only"]), ("import_evolution_costs.py", []), ("import_max_data.py", [])]
with tempfile.TemporaryDirectory() as gdir:
    for label, body in GM_BAD:
        gmp = os.path.join(gdir, "gm.json")
        open(gmp, "w", encoding="utf-8").write(body)
        for script, flags in WEEKLY_GM:
            rc, out, err, mech_after = run(script, flags + [gmp])
            check("%s: a game master of %s exits non-zero and writes nothing" % (script, label), rc != 0 and mech_after == REAL, (rc, out[-100:], err[-200:]))
# the same through the download path the workflow uses when $GAME_MASTER_FILE is not set
for label, kind, val in (("an empty list", "text", "[]"), ("HTTP 502", "status", 502)):
    rc, out, err, mech_after = run("import_species_class.py", routes=[(GM_URL_PART, kind, val)])
    check("import_species_class.py: a download answered with %s exits non-zero and writes nothing" % label, rc != 0 and mech_after == REAL, (rc, err[-200:]))

# ---- 4. record_tier_trends.py ------------------------------------------------------------------------------------------------------------
def with_great(text, fn):
    m = re.search(r"^const PVP_TIER_GREAT = (\{.*\});$", text, re.M)
    tab = fn(json.loads(m.group(1)))
    return text[:m.start()] + "const PVP_TIER_GREAT = " + json.dumps(tab, separators=(",", ":")) + ";" + text[m.end():]


real_great = consts(REAL, "PVP_TIER")["PVP_TIER_GREAT"]
cs = [k for k, v in real_great.items() if v.get("tier") == "C" and "shadowTier" not in v][:2]
ss = [k for k, v in real_great.items() if v.get("tier") == "S" and "shadowTier" not in v][:1]
dropped = [k for k, v in real_great.items() if v.get("tier") == "B" and "shadowTier" not in v][:1]


def flip(tab):
    for k in cs: tab[k]["tier"] = "B"
    for k in ss: tab[k]["tier"] = "A"
    for k in dropped: del tab[k]
    tab["zzznew_species"] = {"score": 80.0, "tier": "A"}
    return tab


old_src, new_src = REAL, with_great(REAL, flip)
old_src_tr = re.sub(r"const TIER_TRENDS = \{.*?\};\n", 'const TIER_TRENDS = {"updated":"2026-10-01","changes":[{"s":"ancient","l":"great","f":"C","t":"B","on":"2026-10-01"},{"s":"recent","l":"great","f":"C","t":"B","on":"2026-12-01"}]};\n', new_src, count=1, flags=re.S)
want = {(k, "B", "C") for k in cs} | {(k, "A", "S") for k in ss}
rc, out, err, mech = run("record_tier_trends.py", ["old.js", TODAY], mech=old_src_tr, extra_files={"old.js": old_src})
tr = (consts(mech, "TIER_TRENDS") or {}).get("TIER_TRENDS")
today_rows = {(c["s"], c["t"], c["f"]) for c in (tr or {}).get("changes", []) if c["on"] == TODAY and c["l"] == "great"}
check("tier trends: a normal week is recorded (exit 0)", rc == 0, (rc, err[-300:]))
check("tier trends: the block is structurally valid", not trends_problems(tr, TODAY), trends_problems(tr, TODAY)[:3])
check("tier trends: every tier that moved is recorded with its before and after, a new species from '-', a dropped one to '-'",
      want <= today_rows and ("zzznew_species", "A", "-") in today_rows and all((k, "-", "B") in today_rows for k in dropped), sorted(today_rows)[:8])
check("tier trends: history older than 56 days is dropped, a recent entry is kept", tr and not any(c["s"] == "ancient" for c in tr["changes"]) and any(c["s"] == "recent" for c in tr["changes"]), tr and tr["changes"][:2])
rc2, _, _, mech2 = run("record_tier_trends.py", ["old.js", TODAY], mech=mech, extra_files={"old.js": old_src})
check("tier trends: running it twice on the same day does not double the day's rows", rc2 == 0 and mech2 == mech, rc2)
for label, bad in (("an empty list", {}), ("a table with 5 species", dict(list(real_great.items())[:5]))):
    for which in ("old", "new"):
        o, n = (with_great(REAL, lambda t: bad), REAL) if which == "old" else (REAL, with_great(REAL, lambda t: bad))
        rc, out, err, mech_after = run("record_tier_trends.py", ["old.js", TODAY], mech=n, extra_files={"old.js": o})
        check("tier trends: the %s tier table being %s exits non-zero and keeps the old trends" % (which, label), rc != 0 and mech_after == n, (rc, err[-200:]))
rc, out, err, mech_after = run("record_tier_trends.py", ["old.js", TODAY], mech=REAL, extra_files={"old.js": "this is not pokemon-mechanics.js\n"})
check("tier trends: an old file without tier tables exits non-zero and keeps the old trends", rc != 0 and mech_after == REAL, (rc, err[-200:]))
no_trends_anchor = gm_lib.block_pattern("TIER_TRENDS").sub("", gm_lib.block_pattern("EVOLUTION_BRANCHES").sub("", REAL))
rc, out, err, mech_after = run("record_tier_trends.py", ["old.js", TODAY], mech=no_trends_anchor, extra_files={"old.js": REAL})
check("tier trends: a file without the blocks the trends are written after exits non-zero and is not emptied", rc != 0 and mech_after == no_trends_anchor and len(mech_after) > 1000, (rc, len(mech_after), err[-200:]))
check("tier trends validator rejects a change with no move, a bad league and a stale header", bool(trends_problems({"updated": TODAY, "changes": [{"s": "a", "l": "great", "f": "B", "t": "B", "on": TODAY}]}, TODAY))
      and bool(trends_problems({"updated": TODAY, "changes": [{"s": "a", "l": "mega", "f": "B", "t": "A", "on": TODAY}]}, TODAY)) and bool(trends_problems({"updated": "2020-01-01", "changes": []}, TODAY)))

# ---- 5. stamp_tier_data.py ---------------------------------------------------------------------------------------------------------------
rc, out, err, mech = run("stamp_tier_data.py", [TODAY])
check("stamp: a normal run (exit 0)", rc == 0, (rc, err[-200:]))
check("stamp: the block holds both dates, today, and nothing else", not stamp_problems(consts(mech, "TIER_STAMP"), TODAY, TODAY), consts(mech, "TIER_STAMP"))
rc3, _, _, mech3 = run("stamp_tier_data.py", ["2026-12-27", "--checked-only"], mech=mech)
check("stamp: --checked-only moves only the checked date", rc3 == 0 and not stamp_problems(consts(mech3, "TIER_STAMP"), TODAY, "2026-12-27"), consts(mech3, "TIER_STAMP"))
rc4, _, _, mech4 = run("stamp_tier_data.py", [TODAY], mech=mech)
check("stamp: running it twice is byte-identical", rc4 == 0 and mech4 == mech)
check("stamp: pokemon-mechanics.js is still valid JavaScript", js_parses(mech))
for label, arg in (("a date that does not exist", "2026-13-45"), ("text", "tomorrow"), ("an empty date", "")):
    rc, out, err, mech_after = run("stamp_tier_data.py", [arg])
    check("stamp: %s exits non-zero and writes nothing" % label, rc != 0 and mech_after == REAL, (rc, err[-200:]))
no_anchor = gm_lib.block_pattern("TIER_STAMP").sub("", gm_lib.block_pattern("TIER_TRENDS").sub("", REAL))
rc, out, err, mech_after = run("stamp_tier_data.py", [TODAY], mech=no_anchor)
check("stamp: a file without the TIER_TRENDS block it is written after exits non-zero and writes nothing", rc != 0 and mech_after == no_anchor, (rc, err[-200:]))
check("stamp validator rejects a wrong date and an extra constant", bool(stamp_problems({"PVP_TIER_ASOF": "x", "TIER_CHECKED_ON": TODAY}, TODAY, TODAY)) and bool(stamp_problems({"PVP_TIER_ASOF": TODAY, "TIER_CHECKED_ON": TODAY, "X": 1}, TODAY, TODAY)))

# ---- 6. build_meta_list.js ---------------------------------------------------------------------------------------------------------------
FX = json.load(open(os.path.join(HERE, "fixtures", "meta_list_fixture.json"), encoding="utf-8"))
HOL_ROWS = FX["rankings"]["rankings/holiday/overall/rankings-1500.json"]


def meta_run(gamemaster=None, great=None, prev_text=None):
    """Run build_meta_list.js on a recorded PvPoke checkout layout. Returns rc, out file text (or None), stderr, the --prev file text."""
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "pvpoke")
        os.makedirs(os.path.join(src, "rankings", "all", "overall"))
        open(os.path.join(src, "gamemaster.json"), "w", encoding="utf-8").write(json.dumps(FX["gamemaster"]) if gamemaster is None else gamemaster)
        open(os.path.join(src, "rankings", "all", "overall", "rankings-1500.json"), "w", encoding="utf-8").write(json.dumps(HOL_ROWS) if great is None else great)
        feed = os.path.join(tmp, "feed.json")
        open(feed, "w").write(json.dumps({"fetchedAt": TODAY + "T00:00:00Z", "gbl": []}))
        out = os.path.join(tmp, "meta_signals.json")
        if prev_text is not None:
            open(out, "w", encoding="utf-8").write(prev_text)
        r = subprocess.run(["node", os.path.join(HERE, "build_meta_list.js"), "--src", src, "--feed", feed, "--out", out, "--asof", TODAY, "--report", os.path.join(tmp, "r.md")],
                           cwd=tmp, capture_output=True, text=True, timeout=300)
        return r.returncode, (open(out, encoding="utf-8").read() if os.path.exists(out) else None), r.stderr + r.stdout


if shutil.which("node"):
    rc, text, log = meta_run()
    d = json.loads(text) if text else None
    check("meta list: recorded input builds a list (exit 0)", rc == 0 and text, (rc, log[-300:]))
    check("meta list: the file is structurally valid (header, rows, flags, order, rank correlation)", d and not meta_problems(d), meta_problems(d)[:3] if d else log[-200:])
    check("meta list: a second run on the same input is byte-identical", meta_run()[1] == text)
    for label, doc in (("an empty league", dict(d, leagues={"great": dict(d["leagues"]["great"], rows=[])})), ("a lost league", dict(d, leagues={})),
                       ("an unsorted list", dict(d, leagues={"great": dict(d["leagues"]["great"], rows=list(reversed(d["leagues"]["great"]["rows"])))})),
                       ("a row with a wrong key", dict(d, leagues={"great": dict(d["leagues"]["great"], rows=[dict(d["leagues"]["great"]["rows"][0], extra=1)])}))):
        check("meta list validator rejects " + label, bool(meta_problems(doc)))
    sentinel = '{"asof":"2000-01-01","sentinel":true}\n'
    for label, kw in (("a garbled game master", dict(gamemaster="<html>nope</html>")), ("an empty game master", dict(gamemaster="{}")), ("a truncated game master", dict(gamemaster=json.dumps(FX["gamemaster"])[:200])),
                      ("an empty Great ranking", dict(great="[]")), ("a garbled Great ranking", dict(great="not json")), ("a truncated Great ranking", dict(great=json.dumps(HOL_ROWS)[:500])),
                      ("a Great ranking with no scores", dict(great=json.dumps([{"speciesId": "x%d" % i} for i in range(50)])))):
        rc, text, log = meta_run(prev_text=sentinel, **kw)
        check("meta list: %s exits non-zero and the committed list is untouched" % label, rc != 0 and text == sentinel, (rc, (text or "")[:60], log[-200:]))
else:
    print("note: node not found, the meta list checks were skipped")

shutil.rmtree(LOW, ignore_errors=True)
if fails:
    print("\n%d failed" % len(fails))
    sys.exit(1)
print("\n0 failed")
