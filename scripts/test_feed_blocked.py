#!/usr/bin/env python3
"""blocked_from_page in scripts/update_events_gbl.py (no network): the species the game's known-issues page switches off in
GO Battle League. Resolved items do not count, an unreadable page keeps the last list."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import update_events_gbl as u

fail = 0
def check(name, got, want):
    global fail
    if got != want:
        fail += 1
        print('FAIL', name, got, want)

def item(text, status):
    return ('<h3>x</h3><p><span><strong>Issue Description:</strong></span><span> %s<br></span><span><strong>Issue Status:</strong></span>'
            '<span> %s</span></p>') % (text, status)
page = lambda *items: '<h1>GO Battle League Known Issues</h1>' + ''.join(items)
real = item('When an opponent switches, issues can appear. Until this issue is addressed, Minior, Mimikyu, Cramorant, and Morpeko are temporarily unavailable for selection in GO Battle League.', 'Fixed in a future release')
check('the four on the page', u.blocked_from_page(page(real)), ['cramorant', 'mimikyu', 'minior', 'morpeko'])
check('one alone', u.blocked_from_page(page(item('A bug. Aegislash is temporarily unavailable for selection in GO Battle League.', 'Investigating'))), ['aegislash'])
check('a resolved item counts no more', u.blocked_from_page(page(item('A bug. Mimikyu is temporarily unavailable for selection in GO Battle League.', 'Resolved'))), [])
check('none named', u.blocked_from_page(page(item('Fast attacks lag.', 'Investigating'))), [])
check('another page is not "none"', u.blocked_from_page('<html>Just a moment...</html>'), None)
check('wording it cannot read is not "none"', u.blocked_from_page(page(item('some pokemon are unavailable for selection.', 'Investigating'))), None)
u.get_text = lambda url: (_ for _ in ()).throw(OSError('offline'))
last = {'species': ['mimikyu'], 'source': 'x'}
check('offline keeps the last list', u.blocked(last), last)
u.get_text = lambda url: page(real)
check('read: the new list', u.blocked(last)['species'], ['cramorant', 'mimikyu', 'minior', 'morpeko'])
if fail:
    sys.exit(1)
print('ok: feed blocked-species checks passed')
