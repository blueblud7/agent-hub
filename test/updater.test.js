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
