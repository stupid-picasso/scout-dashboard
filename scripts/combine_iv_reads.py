#!/usr/bin/env python3
"""Combine the appraisal reads of several parallel extract jobs into one data/appraisal_import.json.

  scripts/combine_iv_reads.py --out data/appraisal_import.json [--fresh true|false] PART.json...

PART files are given in link order. The merge is the one pogo_extract.py --appraisal applies when it appends a video to the
import file: key = (name stripped + lower-cased, cp, hp); the file already on disk is de-duplicated first (first one wins,
position kept); then every new read replaces the read with the same key in place, or is appended. Applying the parts one after
another is the same as applying their concatenation, which is what a sequential run of the videos would have produced.
--fresh true (the default) ignores whatever is already at --out; false starts from it. A part that is missing, unreadable or
not a JSON list is skipped with a warning; when no part could be read, nothing is written and the exit code is 1.
"""
import argparse, json, os, sys


def key_of(rec):
    # Same key as pogo_extract.py key_of_appraisal.
    return (str(rec.get("name") or "").strip().lower(), rec.get("cp"), rec.get("hp"))


def load_list(path):
    with open(path) as f:
        data = json.load(f)
    if not isinstance(data, list):
        raise ValueError("not a JSON list")
    return data


def merge(existing, parts):
    merged, seen = [], {}
    for rec in existing:
        k = key_of(rec)
        if k in seen:
            continue
        seen[k] = len(merged)
        merged.append(rec)
    added = updated = 0
    for items in parts:
        for rec in items:
            k = key_of(rec)
            if k in seen:
                merged[seen[k]] = rec
                updated += 1
            else:
                seen[k] = len(merged)
                merged.append(rec)
                added += 1
    return merged, added, updated


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", default="data/appraisal_import.json")
    ap.add_argument("--fresh", default="true", help="'false' appends to the existing --out file; anything else starts clean")
    ap.add_argument("parts", nargs="*")
    args = ap.parse_args(argv)

    parts = []
    for p in args.parts:
        try:
            parts.append(load_list(p))
            print(f"[combine] {p}: {len(parts[-1])} reads")
        except Exception as exc:
            print(f"[combine] skipping {p} ({exc})")
    if not parts:
        print("[combine] no readable input - nothing written", file=sys.stderr)
        return 1

    existing = []
    if args.fresh.strip().lower() == "false" and os.path.exists(args.out):
        try:
            existing = load_list(args.out)
        except Exception as exc:
            print(f"[combine] could not read existing {args.out} ({exc}) - treating as empty")

    merged, added, updated = merge(existing, parts)
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with open(args.out, "w") as f:
        json.dump(merged, f, indent=2)
    print(f"[combine] wrote {len(merged)} reads to {args.out} - {added} new, {updated} refreshed, {len(existing)} already on file")
    return 0


if __name__ == "__main__":
    sys.exit(main())
