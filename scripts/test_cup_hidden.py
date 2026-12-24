#!/usr/bin/env python3
"""Species the owner hid from a cup stay hidden through a feed rebuild; other cups are untouched."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import update_events_gbl as u

got = u.owner_bans('GREAT_HOLIDAY', {'ban': ['ditto'], 'types': ['ghost']})
ok = got == {'ban': ['ditto', 'mimikyu'], 'types': ['ghost']} and u.owner_bans('GREAT_JUNGLE', {'types': []}) == {'types': []}
print('PASS hidden species' if ok else 'FAIL hidden species ' + repr(got))
sys.exit(0 if ok else 1)
