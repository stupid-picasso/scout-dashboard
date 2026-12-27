#!/usr/bin/env node
// Wider secret check over every tracked text file (tests and docs included), and every GitHub action pinned to a full commit.
// test_tracked_tree.js already covers Google API keys, GitHub tokens and private keys outside tests. A finding prints the file
// and the kind only, never the value.
const { execSync } = require('child_process'), fs = require('fs'), path = require('path');
const { checker, REPO } = require('./lib/testkit');
const t = checker();

const KINDS = {
  'AWS access key': /\bAKIA[0-9A-Z]{16}\b/,
  'Slack token': /\bxox[baprs]-[0-9A-Za-z-]{20,}/,
  'AI provider key': /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/,
  'Google OAuth client secret': /GOCSPX-[A-Za-z0-9_-]{28}/,
  'Stripe live key': /\b[sr]k_live_[0-9A-Za-z]{24,}/,
  'GitHub token': /gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}/,
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/]{40}/
};
const find = text => Object.keys(KINDS).filter(k => KINDS[k].test(text));

// The matcher works: samples are put together here so that this file holds none.
t.eq('each kind of key is found', find(['AKIA' + 'Q'.repeat(16), 'xox' + 'b-' + '1'.repeat(24), 'sk-' + 'ant-' + 'a'.repeat(40), 'GOCSPX-' + 'a'.repeat(28), 'sk_' + 'live_' + 'a'.repeat(24),
  'ghp_' + 'a'.repeat(36), '-----BEGIN ' + 'PRIVATE KEY-----\n' + 'A'.repeat(48)].join('\n')), Object.keys(KINDS));
t.eq('ordinary text is not', find('sk-short AKIA task-list xoxo'), []);

const files = execSync('git ls-files -z', { cwd: REPO, maxBuffer: 1 << 28 }).toString().split('\0')
  .filter(f => f && !/\.(png|jpe?g|gif|webp|ico|mp4|mov|woff2?|ttf|zip|pdf)$/i.test(f) && fs.existsSync(path.join(REPO, f)) && fs.statSync(path.join(REPO, f)).isFile());
const found = [];
files.forEach(f => { find(fs.readFileSync(path.join(REPO, f), 'utf8')).forEach(k => found.push(k + ' in ' + f)); });
t.eq('no key in any of the ' + files.length + ' tracked files', found, []);

const dir = path.join(REPO, '.github', 'workflows'), loose = [];
fs.readdirSync(dir).forEach(f => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach(l => {
  const m = /^\s*(?:-\s*)?uses:\s*([^\s#]+)/.exec(l);
  if (m && !m[1].startsWith('./') && !/@[0-9a-f]{40}$/.test(m[1])) loose.push(f + ': ' + m[1]);
}));
t.eq('every action is pinned to a full commit', loose, []);
t.exit();
