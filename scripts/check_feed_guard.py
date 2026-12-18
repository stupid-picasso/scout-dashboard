#!/usr/bin/env python3
"""check_feed_guard.py - refuse to commit a hollow or shrunken data/feed.json.

Run by update-events-gbl.yml after the refresh and before the commit. Compares the working-tree feed with the one in the last commit
(`git show HEAD:data/feed.json`) and exits 1 with an ::error:: line when
  - the events list or the GBL list is empty or missing,
  - events or GBL weeks shrank by more than 50% (a half-parsed upstream list), or
  - the previous file had game-master cup rules on some leagues and the new one has none (the game master download failed quietly).
A shrink can be real (many events ended and the mirror has nothing new yet): then run the workflow by hand with allow_shrink on, or set
FEED_GUARD_ALLOW_SHRINK=1. The empty-list check cannot be skipped.

USAGE: python3 scripts/check_feed_guard.py [NEW_FEED_PATH]        (default data/feed.json)
"""
import json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REL = 'data/feed.json'


def count_cups(feed):
    return sum(1 for w in feed.get('gbl') or [] for lg in w.get('leagues') or [] if isinstance(lg, dict) and lg.get('cup'))


def problems(new, old, allow_shrink=False):
    """List of reasons not to commit `new` over `old` (`old` may be None). Pure, so it can be tested."""
    out = []
    if not isinstance(new, dict):
        return ['the new feed is not a JSON object']
    for key in ('events', 'gbl'):
        if not isinstance(new.get(key), list) or not new[key]:
            out.append('the new feed has no %s' % key)
    if out or not isinstance(old, dict):
        return out
    if not allow_shrink:
        for key in ('events', 'gbl'):
            before = len(old.get(key) or [])
            after = len(new[key])
            if before and after * 2 < before:
                out.append('%s shrank from %d to %d (more than 50%%)' % (key, before, after))
    if count_cups(old) > 0 and count_cups(new) == 0:
        out.append('no league carries game-master cup rules any more (it had %d); the game master download probably failed' % count_cups(old))
    return out


def main(argv):
    path = argv[1] if len(argv) > 1 else os.path.join(ROOT, REL)
    try:
        new = json.load(open(path, encoding='utf-8'))
    except Exception as ex:
        print('::error::feed guard: cannot read %s (%s); not committing' % (path, ex))
        return 1
    old = None
    shown = subprocess.run(['git', 'show', 'HEAD:' + REL], cwd=ROOT, capture_output=True, text=True)
    if shown.returncode == 0:
        try:
            old = json.loads(shown.stdout)
        except Exception as ex:
            print('::warning::feed guard: the committed %s is not valid JSON (%s); only the empty check applies' % (REL, ex))
    else:
        print('::warning::feed guard: no committed %s to compare with; only the empty check applies' % REL)
    allow = os.environ.get('FEED_GUARD_ALLOW_SHRINK', '') in ('1', 'true')
    bad = problems(new, old, allow)
    for b in bad:
        print('::error::feed guard: %s; refusing to commit %s' % (b, REL))
    if bad:
        return 1
    print('feed guard ok: %d events, %d GBL weeks' % (len(new['events']), len(new['gbl'])))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
