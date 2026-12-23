#!/usr/bin/env python3
"""A single IV run must publish its reads to data/appraisal_import_latest.json (what the app imports first) and leave the
pinned baseline data/appraisal_import.json alone. Runs extract-run.yml's real commit step in a throwaway git repo."""
import os, subprocess, sys, tempfile, yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
steps = yaml.safe_load(open(os.path.join(ROOT, '.github', 'workflows', 'extract-run.yml'), encoding='utf-8'))['jobs']['extract']['steps']
step = {s['name']: s for s in steps if 'name' in s}
fails = 0


def check(name, ok, detail=''):
    global fails
    fails += 0 if ok else 1
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  ' + str(detail)))


w = tempfile.mkdtemp()
put = lambda p, t: (os.makedirs(os.path.dirname(os.path.join(w, p)), exist_ok=True), open(os.path.join(w, p), 'w').write(t))
get = lambda p: open(os.path.join(w, p)).read()
sh = lambda cmd, **env: subprocess.run(['bash', '-e', '-c', cmd], cwd=w, env=dict(os.environ, **env), capture_output=True, text=True)
put('data/appraisal_import.json', 'BASELINE')
put('data/appraisal_import_latest.json', 'OLD')
put('scripts/ci_push.sh', '#!/usr/bin/env bash\nshift\nprintf "%s\\n" "$@" > pushed.txt\n')
os.chmod(os.path.join(w, 'scripts/ci_push.sh'), 0o755)
sh('git init -q && git add data && git -c user.name=t -c user.email=t@t commit -qm base')
put('data/appraisal_import.json', 'NEW')   # what the extraction step wrote
r = sh(step['Commit extracted data']['run'], IN_MODE='appraisal', IMPORT_FILE='data/appraisal_import.json')
check('commit step runs', r.returncode == 0, r.stderr)
check('latest holds this run', get('data/appraisal_import_latest.json') == 'NEW', get('data/appraisal_import_latest.json'))
check('baseline is unchanged', get('data/appraisal_import.json') == 'BASELINE', get('data/appraisal_import.json'))
check('latest is pushed', 'data/appraisal_import_latest.json' in get('pushed.txt').split())

cont = step.get('Continue from the latest IV reads')
check('a continued session has a seeding step', cont is not None and "fresh_import == 'false'" in cont['if'])
if cont:
    os.remove(os.path.join(w, 'data/appraisal_import.json'))
    sh(cont['run'], IMPORT_FILE='data/appraisal_import.json')
    check('it starts from the latest reads', get('data/appraisal_import.json') == 'NEW')
print('%d failed' % fails)
sys.exit(1 if fails else 0)
