#!/usr/bin/env python3
"""rollback.py [commit] - undo one commit of main in the working tree, then bump the version and rebuild.

This is `git revert`, except that a plain revert cannot be used here: it puts the OLD version number and sw.js cache name back
(installed apps only update when the number goes up) and it conflicts in the generated bundles after any later bump. So each
hand-written part is merged three ways (commit -> its parent, onto HEAD) with the version strings ignored, the generated files
are left to the builder, and `build_bundles.py --bump` then writes a version higher than the current one.

Without a commit: the latest commit not made by a bot that changes the app. Nothing is written if anything conflicts.
.github/ is never changed (the workflow token may not push it). Runs no network calls.
"""
import json, os, re, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_bundles as b

ROOT = b.REPO
GENERATED = {'index.html', 'pokemon-lazy.js', 'app-fonts.js'}   # written whole by the builder
STYLE = '<style>/* iOS design layer */</style>'                  # the builder puts the source's style block back here
MECH = 'window.PokemonMechanics = {'


def git(*args, check=True):
    r = subprocess.run(['git', '-c', 'core.quotePath=false'] + list(args), cwd=ROOT, capture_output=True)
    if check and r.returncode:
        die('git %s failed: %s' % (args[0], r.stderr.decode('utf-8', 'replace').strip()))
    return r


def die(msg):
    print('::error::' + msg.replace('%', '%25').replace('\n', '%0A') if os.environ.get('GITHUB_ACTIONS') else 'ERROR: ' + msg)
    sys.exit(1)


def blob(rev, path):
    r = git('cat-file', 'blob', '%s:%s' % (rev, path), check=False)
    return None if r.returncode else r.stdout


def changed(commit):
    return git('diff', '--name-only', '--no-renames', '-z', commit + '^1', commit).stdout.decode('utf-8').split('\0')[:-1]


def pick(arg):
    if arg:
        if not re.fullmatch(r'[0-9a-fA-F]{7,40}', arg):
            die('The commit must be 7 to 40 hex characters.')
        r = git('rev-parse', '--verify', '-q', arg + '^{commit}', check=False)
        sha = r.stdout.decode().strip()
        if r.returncode or git('merge-base', '--is-ancestor', sha, 'HEAD', check=False).returncode:
            die('Commit %s is not on main.' % arg)
        return sha
    for line in git('log', '--first-parent', '-n', '200', '--format=%H%x09%an%x09%s').stdout.decode('utf-8').splitlines():
        sha, author, subject = line.split('\t', 2)
        if author.endswith('[bot]') or not any(not p.startswith(('.github/', 'scripts/')) and not p.endswith('.md') for p in changed(sha)):
            continue
        if subject.startswith('Undo '):
            die('The latest app change is itself an undo (%s: %s). Name the commit to undo.' % (sha[:7], subject))
        return sha
    die('No app change by a person in the last 200 commits. Name the commit to undo.')


def merge(ours, base, theirs):
    """Three-way merge of text or bytes; None = does not exist. Returns (ok, result)."""
    if base == theirs or ours == theirs:
        return True, ours
    if ours == base:
        return True, theirs
    if None in (ours, base, theirs):
        return False, None
    text = isinstance(ours, str)
    with tempfile.TemporaryDirectory() as d:
        paths = []
        for name, data in (('ours', ours), ('base', base), ('theirs', theirs)):
            paths.append(os.path.join(d, name))
            data = data.encode('utf-8') if text else data
            if b'\0' in data:
                return False, None
            with open(paths[-1], 'wb') as f:
                f.write(data)
        r = subprocess.run(['git', 'merge-file', '-p'] + paths, capture_output=True)
    if r.returncode:
        return False, None
    return True, r.stdout.decode('utf-8') if text else r.stdout


# ---- version strings: every side is rewritten to HEAD's, so they never differ and never conflict ----------------------
def stamps(rev):
    dc = (blob(rev, 'Scout Dashboard.dc.html') or b'').decode('utf-8')
    sw = (blob(rev, 'sw.js') or b'').decode('utf-8')
    tag, date, cache = re.search(r'v\d+\.\d+', dc), b.BUILD_DATE_RE.search(dc), re.search(r'scout-v\d+', sw)
    return [m and m.group(g) for m, g in ((tag, 0), (date, 2), (cache, 0))]


def level(text, mine, head):
    tag, date, cache = mine
    if tag and head[0]:
        text = re.sub(re.escape(tag) + r'(?!\d)', head[0], text)
    if head[1]:
        text = b.stamp_build_date(text, head[1])[0]
    if cache and head[2]:
        text = re.sub(re.escape(cache) + r'(?!\d)', head[2], text)
    return text


# ---- the two bundles: merge only what the builder keeps from the existing file -----------------------------------------
def block(text, kind):
    a = text.index('>', text.index('<script type="__bundler/%s">' % kind)) + 1
    return a, text.index('</script>', a)


def head_of(t):
    s, e = b.style_span(t)
    return t[:s], t[e:t.index('</helmet>')]


def split(path, text):
    if path == 'Scout Dashboard Standalone.dc.html':
        head, tail = head_of(text)
        return {'head': head, 'head2': tail}
    a, z = block(text, 'manifest')
    manifest = json.loads(text[a:z])
    c, d = block(text, 'template')
    head, tail = head_of(json.loads(text[c:d]))
    parts = {'head': head, 'head2': tail}
    for k, v in manifest.items():
        dec = ''
        if v.get('mime') == 'application/javascript':
            try:
                dec = b.gzip.decompress(b.base64.b64decode(v['data'])).decode('utf-8', 'ignore')
            except Exception:
                pass
        if MECH not in dec:   # the mechanics entry is re-embedded from pokemon-mechanics.js
            parts['asset ' + k] = json.dumps(v)
    outer = text[:a] + '\x01M' + text[z:c] + '\x01T' + text[d:]
    parts['outer'] = outer
    return parts


def join(path, parts, ours_full):
    if path == 'Scout Dashboard Standalone.dc.html':
        return parts['head'] + STYLE + parts['head2'] + ours_full[ours_full.index('</helmet>'):]
    a, z = block(ours_full, 'manifest')
    manifest = json.loads(ours_full[a:z])
    for k in list(manifest):
        key = 'asset ' + k
        if key in parts:
            if parts[key] is None:
                del manifest[k]
            else:
                manifest[k] = json.loads(parts[key])
    for key, v in parts.items():
        if key.startswith('asset ') and v is not None:
            manifest[key[6:]] = json.loads(v)
    c, d = block(ours_full, 'template')
    old = json.loads(ours_full[c:d])
    tpl = parts['head'] + STYLE + parts['head2'] + old[old.index('</helmet>'):]
    raw = re.sub(r'</([sS][cC][rR][iI][pP][tT])', r'<\\u002F\1', json.dumps(tpl))
    return parts['outer'].replace('\x01M', '\n' + json.dumps(manifest) + '\n', 1).replace('\x01T', '\n' + raw + '\n', 1)


def plan(commit):
    """(writes, conflicts, kept): writes = {path: bytes, or None to delete}."""
    parent = commit + '^1'
    head_s, base_s, theirs_s = stamps('HEAD'), stamps(commit), stamps(parent)
    wf = os.path.join(ROOT, '.github', 'workflows')
    workflows = ''.join(b.read(os.path.join(wf, f)) for f in sorted(os.listdir(wf)))
    writes, conflicts, kept = {}, [], []
    for path in changed(commit):
        if path in GENERATED:
            continue
        ours, base, theirs = blob('HEAD', path), blob(commit, path), blob(parent, path)
        if path.startswith('.github/') or (theirs is None and path.startswith('scripts/') and os.path.basename(path) in workflows):
            kept.append(path)   # deleting a script the current workflows run would break them
            continue
        if None not in (ours, base, theirs) and path in ('Scout Dashboard.html', 'Scout Dashboard Standalone.dc.html'):
            full = ours.decode('utf-8')
            o = split(path, level(full, head_s, head_s))
            x = split(path, level(base.decode('utf-8'), base_s, head_s))
            y = split(path, level(theirs.decode('utf-8'), theirs_s, head_s))
            parts, ok = {}, True
            for k in set(o) | set(x) | set(y):
                good, parts[k] = merge(o.get(k), x.get(k), y.get(k))
                ok = ok and good
            result = join(path, parts, full).encode('utf-8') if ok else None
        else:
            sides = [ours, base, theirs]
            if path in ('Scout Dashboard.dc.html', 'sw.js'):
                sides = [None if s is None else level(s.decode('utf-8'), m, head_s).encode('utf-8') for s, m in zip(sides, (head_s, base_s, theirs_s))]
            ok, result = merge(*sides)
        if not ok:
            conflicts.append(path)
        elif result != ours:
            writes[path] = result
    return writes, conflicts, kept


def main():
    if git('status', '--porcelain', '--untracked-files=no').stdout.strip():
        die('The working tree has uncommitted changes; start from a clean main.')
    commit = pick(sys.argv[1].strip() if len(sys.argv) > 1 else '')
    subject = git('log', '-1', '--format=%s', commit).stdout.decode('utf-8').strip()
    print('Undoing %s %s' % (commit[:10], subject))
    writes, conflicts, kept = plan(commit)
    if conflicts:
        later = git('log', '--format=%h %s', commit + '..HEAD', '--', *conflicts).stdout.decode('utf-8').strip().splitlines()
        die('Revert conflict: later changes overlap %s in:\n  %s\nLater commits touching these files:\n  %s\nNothing was changed. '
            'Undo the later commit first, or fix it by hand.' % (commit[:10], '\n  '.join(conflicts), '\n  '.join(later[:10])))
    if not writes:
        die('Nothing to undo: %s changes no app file that is still in place.' % commit[:10])
    for path, data in writes.items():
        full = os.path.join(ROOT, path)
        if data is None:
            git('rm', '-q', '--', path)
            continue
        if data == blob(commit + '^1', path):
            git('checkout', '-q', commit + '^1', '--', path)   # also restores the file mode
        else:
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, 'wb') as f:
                f.write(data)
            git('add', '--', path)
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'scripts', 'build_bundles.py'), '--bump'], cwd=ROOT)
    if r.returncode:
        die('The rebuild after the revert failed (see above).')
    new = re.search(r'scout-v(\d+)', b.read(b.SW_JS))
    old = re.search(r'scout-v(\d+)', blob('HEAD', 'sw.js').decode('utf-8'))
    if not (new and old and int(new.group(1)) > int(old.group(1))):
        die('The service worker version did not go up; installed apps would not update.')
    if kept:
        print('Left as they are: ' + ', '.join(kept))
    out = os.environ.get('GITHUB_OUTPUT')
    if out:
        with open(out, 'a', encoding='utf-8') as f:
            f.write('commit=%s\nkept=%s\n' % (commit[:10], ', '.join(kept)[:2000]))


if __name__ == '__main__':
    main()
