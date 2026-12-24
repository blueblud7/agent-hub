// updater.js against real git repos in a temp folder: an "origin" and an install cloned from it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const createUpdater = require('../updater');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthub-updater-'));
const g = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } }).trim();
const write = (dir, f, s) => fs.writeFileSync(path.join(dir, f), s);

const origin = path.join(root, 'origin.git'), dev = path.join(root, 'dev'), install = path.join(root, 'install');
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
execFileSync('git', ['clone', '-q', origin, dev], { stdio: 'ignore' });
write(dev, 'package.json', '{"name":"demo","version":"1.0.0"}\n'); write(dev, 'a.txt', 'v1\n');
g(dev, 'add', '-A'); g(dev, 'commit', '-qm', 'first'); g(dev, 'push', '-q', 'origin', 'HEAD:main');
execFileSync('git', ['clone', '-q', origin, install], { stdio: 'ignore' });
const up = createUpdater({ dir: install, shell: '/bin/sh' });

test('up to date right after cloning', async () => {
  const r = await up.check();
  assert.equal(r.state, 'current');
  assert.equal(r.behind, 0);
});

test('new commits on GitHub are listed, newest first', async () => {
  write(dev, 'a.txt', 'v2\n'); g(dev, 'commit', '-qam', 'second change');
  write(dev, 'a.txt', 'v3\n'); g(dev, 'commit', '-qam', 'third change'); g(dev, 'push', '-q', 'origin', 'HEAD:main');
  const r = await up.check();
  assert.equal(r.state, 'available');
  assert.equal(r.behind, 2);
  assert.deepEqual(r.commits.map(c => c.subject), ['third change', 'second change']);
});

test('local edits block the update instead of being overwritten', async () => {
  write(install, 'a.txt', 'my edit\n');
  assert.equal((await up.check()).dirty, true);
  const r = await up.apply();
  assert.equal(r.ok, false);
  assert.match(r.error, /local changes/);
  assert.equal(fs.readFileSync(path.join(install, 'a.txt'), 'utf8'), 'my edit\n');
  g(install, 'checkout', '--', 'a.txt');
});

test('apply fast-forwards; npm install runs only when package files changed', async () => {
  let r = await up.apply();
  assert.equal(r.ok, true);
  assert.equal(r.installed, false);
  assert.equal(fs.readFileSync(path.join(install, 'a.txt'), 'utf8'), 'v3\n');
  assert.equal((await up.check()).state, 'current');

  write(dev, 'package.json', '{"name":"demo","version":"1.1.0"}\n'); g(dev, 'commit', '-qam', 'bump'); g(dev, 'push', '-q', 'origin', 'HEAD:main');
  await up.check();
  r = await up.apply();
  assert.equal(r.ok, true, r.error);
  assert.equal(r.installed, true);
  assert.ok(fs.existsSync(path.join(install, 'package-lock.json')), 'npm install ran');
});

test('not a git install → unsupported', async () => {
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthub-plain-'));
  assert.equal((await createUpdater({ dir: plain, shell: '/bin/sh' }).check()).state, 'unsupported');
  fs.rmSync(plain, { recursive: true, force: true });
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

// ---- built apps: release check against the GitHub API (fetch injected) ----
const rel = (version, answer) => createUpdater({ dir: os.tmpdir(), shell: '/bin/sh', version, repo: 'o/r', fetchImpl: async url => { rel.url = url; return answer; } }).checkRelease();
const ok = body => ({ ok: true, status: 200, json: async () => body });

test('release check: newer tag → release with a link to that tag', async () => {
  const r = await rel('0.2.0', ok({ tag_name: 'v0.3.1', body: '## New\n- one\n- two' }));
  assert.equal(r.state, 'release'); assert.equal(r.latest, 'v0.3.1');
  assert.equal(r.url, 'https://github.com/o/r/releases/tag/v0.3.1');
  assert.deepEqual(r.notes, ['New', 'one', 'two']);
  assert.equal(rel.url, 'https://api.github.com/repos/o/r/releases/latest');
});
test('release check: same or older tag, odd tags and no release → current', async () => {
  assert.equal((await rel('0.2.0', ok({ tag_name: 'v0.2.0' }))).state, 'current');
  assert.equal((await rel('0.10.0', ok({ tag_name: 'v0.9.9' }))).state, 'current');
  assert.equal((await rel('0.2.0', ok({ tag_name: 'nightly"><x' }))).state, 'current');
  assert.equal((await rel('0.2.0', { ok: false, status: 404 })).state, 'current');
});
test('release check: API trouble is reported, not thrown', async () => {
  assert.equal((await rel('0.2.0', { ok: false, status: 403 })).state, 'error');
  const boom = await createUpdater({ dir: os.tmpdir(), shell: '/bin/sh', version: '0.2.0', repo: 'o/r', fetchImpl: async () => { throw new Error('offline'); } }).checkRelease();
  assert.equal(boom.state, 'error'); assert.equal(boom.error, 'offline');
});
test('version compare is numeric', () => {
  assert.ok(createUpdater.newer('v0.10.0', '0.9.9')); assert.ok(!createUpdater.newer('1.0.0', '1.0.0')); assert.ok(createUpdater.newer('1.0.1', 'v1.0.0'));
});
