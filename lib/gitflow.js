// Git workflow for local sessions and rooms: an isolated worktree per task, a diff to review,
// then commit / push / pull request. Plain `git` and `gh` via execFile (no shell).
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const run = (cmd, args, cwd, timeout = 30000) => new Promise(res =>
  execFile(cmd, args, { cwd, timeout, maxBuffer: 32 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    (err, out, errOut) => res({ ok: !err, out: String(out), err: String(errOut || err?.message || '').trim() })));
const git = (cwd, ...args) => run('git', args, cwd);
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'task';

async function info(cwd) {
  if (!cwd || !fs.existsSync(cwd)) return { repo: false };
  const top = await git(cwd, 'rev-parse', '--show-toplevel');
  if (!top.ok) return { repo: false };
  const root = top.out.trim();
  const branch = (await git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD')).out.trim();
  const status = (await git(cwd, 'status', '--porcelain')).out.split('\n').filter(Boolean);
  const upstream = (await git(cwd, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')).out.trim();
  const ahead = upstream ? Number((await git(cwd, 'rev-list', '--count', '@{u}..HEAD')).out.trim()) : null;
  const remote = (await git(cwd, 'remote')).out.split('\n').filter(Boolean)[0] || '';
  return { repo: true, root, branch, dirty: status.length, upstream, ahead, remote };
}

// New branch hub/<name> in a sibling folder, so several agents can work on one repo without collisions.
async function createWorktree(cwd, name) {
  const i = await info(cwd);
  if (!i.repo) return { ok: false, error: 'not a git repository' };
  const base = i.branch === 'HEAD' ? (await git(cwd, 'rev-parse', '--short', 'HEAD')).out.trim() : i.branch;
  const dirBase = path.join(path.dirname(i.root), `${path.basename(i.root)}.worktrees`);
  let n = slug(name), k = 1;
  while (fs.existsSync(path.join(dirBase, n)) || (await git(cwd, 'rev-parse', '--verify', '--quiet', `refs/heads/hub/${n}`)).ok) n = `${slug(name)}-${++k}`;
  const dir = path.join(dirBase, n);
  fs.mkdirSync(dirBase, { recursive: true });
  const r = await git(i.root, 'worktree', 'add', '-b', `hub/${n}`, dir, 'HEAD');
  if (!r.ok) return { ok: false, error: r.err.split('\n').pop() };
  // keep the same sub-folder the user pointed at
  const sub = path.relative(i.root, fs.realpathSync(cwd));
  return { ok: true, path: sub ? path.join(dir, sub) : dir, branch: `hub/${n}`, base, repo: i.root };
}

// Everything this task changed: commits since `base` plus uncommitted and untracked files.
async function changes(cwd, base) {
  const i = await info(cwd);
  if (!i.repo) return { repo: false };
  let from = 'HEAD';
  if (base) { const mb = await git(cwd, 'merge-base', 'HEAD', base); if (mb.ok) from = mb.out.trim(); }
  await git(cwd, 'add', '-N', '.');                       // show untracked files in the diff without staging content
  const stat = (await git(cwd, 'diff', '--numstat', from)).out.split('\n').filter(Boolean).map(l => { const [a, d, ...f] = l.split('\t'); return { file: f.join('\t'), add: a === '-' ? null : Number(a), del: d === '-' ? null : Number(d) }; });
  let patch = (await git(cwd, 'diff', '--no-color', from)).out;
  const truncated = patch.length > 400000;
  if (truncated) patch = patch.slice(0, 400000);
  const commits = base ? (await git(cwd, 'log', '--format=%h%x09%s', `${from}..HEAD`)).out.split('\n').filter(Boolean).map(l => { const [sha, ...s] = l.split('\t'); return { sha, subject: s.join('\t') }; }) : [];
  return { ...i, base: base || '', files: stat, patch, truncated, commits };
}

async function commit(cwd, message) {
  if (!String(message || '').trim()) return { ok: false, error: 'write a commit message first' };
  const a = await git(cwd, 'add', '-A');
  if (!a.ok) return { ok: false, error: a.err };
  const c = await git(cwd, 'commit', '-m', message);
  return c.ok ? { ok: true, sha: (await git(cwd, 'rev-parse', '--short', 'HEAD')).out.trim() } : { ok: false, error: (c.err || c.out).trim().split('\n').pop() };
}

async function push(cwd) {
  const i = await info(cwd);
  if (!i.remote) return { ok: false, error: 'this repository has no remote' };
  const r = await run('git', ['push', '-u', i.remote, 'HEAD'], cwd, 120000);
  return r.ok ? { ok: true } : { ok: false, error: r.err.split('\n').filter(Boolean).pop() };
}

async function pullRequest(cwd, base) {
  const args = ['pr', 'create', '--fill'];
  if (base && !/^[0-9a-f]{7,40}$/.test(base)) args.push('--base', base);
  const r = await run('gh', args, cwd, 120000);
  const url = (r.out + '\n' + r.err).match(/https:\/\/\S+\/pull\/\d+/);
  return url ? { ok: true, url: url[0] } : { ok: false, error: (r.err || r.out).trim().split('\n').pop() || 'gh failed' };
}

module.exports = { info, createWorktree, changes, commit, push, pullRequest, slug };
