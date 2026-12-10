// Git workflow against throwaway repositories.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const G = require('../lib/gitflow');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthub-git-'));
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
Object.assign(process.env, env);
const g = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', env }).trim();
const origin = path.join(root, 'origin.git'), repo = path.join(root, 'shop');
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
execFileSync('git', ['clone', '-q', origin, repo], { stdio: 'ignore' });
fs.mkdirSync(path.join(repo, 'api'));
fs.writeFileSync(path.join(repo, 'api', 'a.txt'), 'one\n');
g(repo, 'add', '-A'); g(repo, 'commit', '-qm', 'first'); g(repo, 'push', '-q', 'origin', 'HEAD:main');

test('info: repo, branch, clean; a plain folder is not a repo', async () => {
  const i = await G.info(repo);
  assert.equal(i.repo, true); assert.equal(i.branch, 'main'); assert.equal(i.dirty, 0);
  assert.equal((await G.info(os.tmpdir())).repo, false);
});

let wt;
test('worktree: new hub/<name> branch in a sibling folder, keeping the sub-folder', async () => {
  wt = await G.createWorktree(path.join(repo, 'api'), 'Fix login bug!');
  assert.equal(wt.ok, true, wt.error);
  assert.equal(wt.branch, 'hub/fix-login-bug'); assert.equal(wt.base, 'main');
  assert.ok(wt.path.endsWith(path.join('shop.worktrees', 'fix-login-bug', 'api')));
  assert.ok(fs.existsSync(path.join(wt.path, 'a.txt')));
  const again = await G.createWorktree(repo, 'Fix login bug!');
  assert.equal(again.branch, 'hub/fix-login-bug-2');          // names never collide
});

test('changes: uncommitted edits and new files, with counts and a patch', async () => {
  fs.writeFileSync(path.join(wt.path, 'a.txt'), 'one\ntwo\n');
  fs.writeFileSync(path.join(wt.path, 'new file.txt'), 'hello\n');
  const c = await G.changes(wt.path, wt.base);
  assert.deepEqual(c.files.map(f => [f.file, f.add, f.del]).sort(), [['api/a.txt', 1, 0], ['api/new file.txt', 1, 0]]);
  assert.match(c.patch, /\+two/); assert.match(c.patch, /\+hello/);
  assert.equal(c.branch, 'hub/fix-login-bug');
});

test('commit needs a message; then the work shows as a commit since base', async () => {
  assert.equal((await G.commit(wt.path, '  ')).ok, false);
  const r = await G.commit(wt.path, 'Add two and a new file');
  assert.equal(r.ok, true, r.error);
  const c = await G.changes(wt.path, wt.base);
  assert.equal(c.dirty, 0); assert.deepEqual(c.commits.map(x => x.subject), ['Add two and a new file']);
  assert.equal(c.files.length, 2);                              // still listed: the task's changes vs base
});

test('push sets the upstream on the remote', async () => {
  const r = await G.push(wt.path);
  assert.equal(r.ok, true, r.error);
  assert.match(g(origin, 'branch', '--list', 'hub/*'), /hub\/fix-login-bug/);
  assert.equal((await G.info(wt.path)).ahead, 0);
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));
