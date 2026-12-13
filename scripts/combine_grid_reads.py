#!/usr/bin/env python3
"""Combine the grid reads of several parallel extract jobs into one data/grid_import.json.

  scripts/combine_grid_reads.py --out data/grid_import.json PART.json...

PART files are the grid files written by `pogo_extract.py --grid` ({"frames": [{"i", "n": [{"name","cp"}...], "head"}], "source",
"extractedAt"}), given in link order. The file is always written clean: nothing already at --out is read or kept.

What "the same Pokemon" means is the app's own rule (gridMerge in Scout Dashboard.dc.html): a tile's key is
(name with accents/punctuation stripped and lower-cased) + CP. The grid reconcile counts tiles as a multiset, so two tiles with the
same key inside ONE recording are two Pokemon and both stay; a tile seen in two recordings is one Pokemon. The first part is the base,
taken as it is. Each frame (= one assembled stretch of the list) of a later part is lined up against what is already combined by key
(the shift with the most matching tiles, at least 3 tiles and 70% of the overlap, the app's own tolerance for a misread tile); the
tiles it shares are not added again (the earlier read wins), tiles it shows beyond either end of that stretch extend it, and a frame
that lines up nowhere is added as a stretch of its own (the app then counts a gap, as it does for any break in a recording).
A part that is missing, unreadable or without a frames list is skipped with a warning; when no part could be read, nothing is written
and the exit code is 1. Frames are renumbered 0.. in order; source lists the parts' sources; extractedAt is now (the app rejects a
file older than the run it waits for).
"""
import argparse, datetime, json, os, sys, unicodedata


def norm(name):
    s = unicodedata.normalize("NFD", "" if name is None else str(name))
    s = "".join(c for c in s if not 0x300 <= ord(c) <= 0x36F).lower()
    return "".join(c for c in s if c in "abcdefghijklmnopqrstuvwxyz0123456789")


def key_of(t):
    return (norm(t.get("name")), t.get("cp"))


def load_frames(path):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict) or not isinstance(data.get("frames"), list):
        raise ValueError("no frames list")
    frames = [fr for fr in data["frames"] if isinstance(fr, dict)]
    frames.sort(key=lambda fr: fr.get("i") or 0)
    return frames, data.get("source")


def clean_tiles(fr):
    n = fr.get("n")
    if not isinstance(n, list):
        return None
    return [t for t in n if isinstance(t, dict) and (t.get("name") or t.get("cp") is not None)]


def best_shift(seg, tiles):
    """seg: tile list already combined; tiles: a later frame's tiles. Returns (d, matches, overlap) with seg[i + d] <-> tiles[i], or None."""
    ks, kt = [key_of(t) for t in seg], [key_of(t) for t in tiles]
    best = None
    for d in range(-(len(kt) - 3), len(ks) - 2):
        lo, hi = max(0, -d), min(len(kt), len(ks) - d)
        ov = hi - lo
        if ov < 3:
            continue
        m = sum(1 for i in range(lo, hi) if kt[i] == ks[i + d])
        if m >= max(3, -(-ov * 7 // 10)) and (best is None or (m, ov) > (best[1], best[2])):
            best = (d, m, ov)
    return best


def merge(parts):
    """parts: list of frame lists, in link order. Returns (stretches, stats); a stretch is {"n": tiles, "head": header or None}."""
    out = []
    stats = {"base": 0, "merged": 0, "new_stretches": 0, "added": 0, "dropped": 0}
    for pi, frames in enumerate(parts):
        before = len(out)   # stretches of this very part are never lined up against each other: repeats inside one recording are real
        fresh = []
        for fr in frames:
            tiles = clean_tiles(fr)
            if not tiles:
                continue
            head = fr.get("head") if isinstance(fr.get("head"), dict) else None
            if pi == 0:
                out.append({"n": list(tiles), "head": head})
                stats["base"] += len(tiles)
                continue
            best = None
            for s in out[:before]:
                b = best_shift(s["n"], tiles)
                if b and (best is None or (b[1], b[2]) > (best[1][1], best[1][2])):
                    best = (s, b)
            if best is None:
                fresh.append({"n": list(tiles), "head": head})
                stats["new_stretches"] += 1
                stats["added"] += len(tiles)
                continue
            s, (d, m, ov) = best
            head_extra = tiles[: max(0, -d)]
            tail_extra = tiles[len(s["n"]) - d:] if len(s["n"]) - d < len(tiles) else []
            s["n"] = head_extra + s["n"] + tail_extra
            if s["head"] is None:
                s["head"] = head
            stats["merged"] += 1
            stats["added"] += len(head_extra) + len(tail_extra)
            stats["dropped"] += ov
        out.extend(fresh)
    return out, stats


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", default="data/grid_import.json")
    ap.add_argument("parts", nargs="*")
    args = ap.parse_args(argv)

    parts, sources = [], []
    for p in args.parts:
        try:
            frames, src = load_frames(p)
            parts.append(frames)
            if src:
                sources.append(str(src))
            print(f"[combine] {p}: {len(frames)} frames, {sum(len(clean_tiles(f) or []) for f in frames)} tiles")
        except Exception as exc:
            print(f"[combine] skipping {p} ({exc})")
    if not parts:
        print("[combine] no readable input - nothing written", file=sys.stderr)
        return 1

    stretches, st = merge(parts)
    if not stretches:
        print("[combine] no tile was read in any part - nothing written", file=sys.stderr)
        return 1
    frames = [{"i": i, "n": s["n"], "head": s["head"]} for i, s in enumerate(stretches)]
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    # Same layout as pogo_extract.write_grid_import.
    with open(args.out, "w", encoding="utf-8") as f:
        f.write('{"frames": [\n' + ",\n".join(json.dumps(fr, ensure_ascii=False, separators=(",", ":")) for fr in frames) + "\n],\n")
        f.write('"source": ' + json.dumps(" + ".join(sources), ensure_ascii=False) + ',\n"extractedAt": ' + json.dumps(stamp) + "}\n")
    total = sum(len(s["n"]) for s in stretches)
    print(f"[combine] wrote {len(frames)} stretches, {total} tiles to {args.out} - {st['base']} from the first part, "
          f"{st['added']} added from later parts, {st['dropped']} already-seen tiles dropped, {st['new_stretches']} stretch(es) lined up nowhere")
    return 0


if __name__ == "__main__":
    sys.exit(main())
