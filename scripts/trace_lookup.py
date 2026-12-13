#!/usr/bin/env python3
"""trace_lookup.py - read-only lookup in the per-sighting trace of the IV extraction (data/debug_trace/sightings.jsonl, a build artifact).

  python3 scripts/trace_lookup.py sightings.jsonl "Ledyba 354 61" "Lapras null 130" ...
  python3 scripts/trace_lookup.py sightings.jsonl --summary

Per query ("Name CP HP", CP/HP may be null): the sightings of the same species (case/accent-insensitive, a form suffix such as -average ignored),
the ones whose HP matches or whose CP is within one or two digits (or a prefix/suffix of it) ranked first, each with outcome and reason.
--summary: counts per outcome and the species whose sightings are not all written. Stdlib only."""
import json, re, sys, unicodedata


def fold(name):
    s = "".join(c for c in unicodedata.normalize("NFKD", str(name or "").strip().lower()) if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9 ]", "", s.replace("-", " ")).strip()


def species_key(name):
    """The folded name; two names are the same species when one's words are the other's, ignoring a trailing form word."""
    return fold(name)


def same_species(a, b):
    a, b = species_key(a), species_key(b)
    if not a or not b:
        return False
    if a == b:
        return True
    wa, wb = a.split(), b.split()
    return wa[0] == wb[0] and (len(wa) == 1 or len(wb) == 1)


def load(path):
    out = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out


def names_of(rec):
    """Every name the record carries: the raw read, the re-read, the final read."""
    return [r.get("name") for r in (rec.get("raw"), rec.get("reread"), rec.get("final")) if isinstance(r, dict) and r.get("name")]


def reads_of(rec):
    return [r for r in (rec.get("final"), rec.get("reread"), rec.get("raw")) if isinstance(r, dict)]


def cp_close(q, c):
    """Distance class of CP c to query q: 0 equal, 1 one digit off / one dropped or added digit, 2 two digits off / a prefix or suffix; None otherwise."""
    if q is None or c is None:
        return None
    a, b = str(q), str(c)
    if a == b:
        return 0
    if a.startswith(b) or b.startswith(a) or a.endswith(b) or b.endswith(a):
        return 2 if abs(len(a) - len(b)) >= 2 else 1
    if len(a) == len(b):
        d = sum(x != y for x, y in zip(a, b))
        return d if d <= 2 else None
    return None


def score(rec, cp, hp):
    best = None
    for r in reads_of(rec):
        s = 9
        if hp is not None and r.get("hp") == hp:
            s = min(s, 1)
        d = cp_close(cp, r.get("cp"))
        if d is not None:
            s = min(s, d if d == 0 else d + 1)
        best = s if best is None else min(best, s)
    return 9 if best is None else best


def fmt(rec):
    rd = rec.get("raw") or rec.get("final") or {}
    where = "frames %s-%s" % (rec.get("firstFrame"), rec.get("lastFrame"))
    if rec.get("tFirst") is not None:
        where += " (%ss)" % rec["tFirst"]
    extra = " atBest=%s" % rec["atBest"] if "atBest" in rec else ""
    return "#%s %s | read %s cp%s hp%s | %s%s | %s%s" % (
        rec.get("sighting"), where, rd.get("name"), rd.get("cp"), rd.get("hp"), rec.get("outcome"), extra,
        rec.get("reason") or "", " | cpCandidates %s" % rec["cpCandidates"] if rec.get("cpCandidates") else "")


def parse_query(q):
    parts = q.split()
    hp = cp = None
    if len(parts) >= 3 and re.fullmatch(r"\d+|null", parts[-1], re.I) and re.fullmatch(r"\d+|null", parts[-2], re.I):
        hp = None if parts[-1].lower() == "null" else int(parts[-1])
        cp = None if parts[-2].lower() == "null" else int(parts[-2])
        parts = parts[:-2]
    return " ".join(parts), cp, hp


def lookup(recs, query):
    name, cp, hp = parse_query(query)
    lines = ["== %s (cp %s, hp %s)" % (name, cp, hp)]
    same = [r for r in recs if any(same_species(name, n) for n in names_of(r))]
    if not same:
        lines.append("  no sighting of this species in the trace (never identified under this name)")
        return lines
    ranked = sorted(same, key=lambda r: (score(r, cp, hp), r.get("firstFrame") or 0))
    for r in ranked:
        s = score(r, cp, hp)
        tag = {0: "CP match", 1: "HP match", 2: "CP 1 digit", 3: "CP 2 digits/prefix"}.get(s, "same species")
        lines.append("  [%s] %s" % (tag, fmt(r)))
    return lines


def summary(recs):
    counts = {}
    for r in recs:
        o = str(r.get("outcome") or "")
        o = "merged_duplicate_into" if o.startswith("merged_duplicate_into:") else o
        counts[o] = counts.get(o, 0) + 1
    lines = ["records: %d" % len(recs)] + ["  %-32s %d" % (k, v) for k, v in sorted(counts.items())]
    bad = {}
    for r in recs:
        if r.get("outcome") == "written":
            continue
        for rd in ((r.get("final") or r.get("raw")),):
            if isinstance(rd, dict) and rd.get("name"):
                bad.setdefault(species_key(rd["name"]), set()).add(str(r.get("outcome")).split(":")[0])
    lines.append("species with a record that is not written:")
    for k in sorted(bad):
        lines.append("  %s: %s" % (k, ", ".join(sorted(bad[k]))))
    return lines


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    recs = load(argv[0])
    if "--summary" in argv[1:]:
        print("\n".join(summary(recs)))
        return 0
    for q in argv[1:]:
        print("\n".join(lookup(recs, q)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
