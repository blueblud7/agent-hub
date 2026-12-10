// Agent Hub — self-update for git installs (`git clone` + `npm start`).
//
// check(): fetch the tracked branch and list commits we don't have yet.
// apply(): fast-forward only, `npm install` only when package files changed, then relaunch.
// No shell is involved for git; local edits or a diverged branch are reported instead of overwritten.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

module.exports = function createUpdater({ dir, shell }) {
  const git = (args, timeout = 30000) => new Promise((res, rej) =>
    execFile('git', ['-C', dir, ...args], { timeout, maxBuffer: 4 << 20 }, (err, out, errOut) =>
      err ? rej(new Error(String(errOut || err.message).trim().split('\n').pop())) : res(String(out).trim())));

  // The built .app has no .git: updates there mean pulling the source and running `npm run build` again.
  const isGitInstall = () => fs.existsSync(path.join(dir, '.git'));

  async function check() {
    if (!isGitInstall()) return { state: 'unsupported', reason: 'not a git install' };
    try {
      const upstream = await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).catch(() => '');
      if (!upstream) return { state: 'unsupported', reason: 'branch has no upstream' };
      await git(['fetch', '--quiet', '--prune'], 45000);
      const current = await git(['rev-parse', '--short', 'HEAD']);
      const behind = Number(await git(['rev-list', '--count', 'HEAD..@{u}']));
      const ahead = Number(await git(['rev-list', '--count', '@{u}..HEAD']));
      const dirty = (await git(['status', '--porcelain', '--untracked-files=no'])) !== '';
      const commits = behind ? (await git(['log', '--format=%h%x09%s', '-n', '20', 'HEAD..@{u}'])).split('\n').map(l => { const [sha, ...s] = l.split('\t'); return { sha, subject: s.join('\t') }; }) : [];
      return { state: behind ? 'available' : 'current', current, upstream, behind, ahead, dirty, commits, at: Date.now() };
    } catch (e) {
      return { state: 'error', error: e.message, at: Date.now() };
    }
  }

  // Returns { ok, error } — on success the caller relaunches the app.
  async function apply() {
    const before = await check();
    if (before.state !== 'available') return { ok: false, error: before.error || 'nothing to update' };
    if (before.dirty) return { ok: false, error: 'local changes in the install folder; commit or stash them first' };
    if (before.ahead) return { ok: false, error: 'local commits that are not on GitHub; push or reset them first' };
    try {
      const old = await git(['rev-parse', 'HEAD']);
      await git(['merge', '--ff-only', '@{u}']);
      const changed = await git(['diff', '--name-only', old, 'HEAD']);
      if (/^package(-lock)?\.json$/m.test(changed)) {
        await new Promise((res, rej) => execFile(shell, ['-l', '-c', 'npm install --no-audit --no-fund'], { cwd: dir, timeout: 600000, maxBuffer: 16 << 20 },
          (err, out, errOut) => err ? rej(new Error('npm install failed: ' + String(errOut || err.message).trim().split('\n').pop())) : res()));
      }
      return { ok: true, from: old.slice(0, 7), to: (await git(['rev-parse', '--short', 'HEAD'])), installed: /package/.test(changed) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  return { check, apply, isGitInstall };
};
