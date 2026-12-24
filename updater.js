// Agent Hub — self-update for git installs (`git clone` + `npm start`).
//
// check(): fetch the tracked branch and list commits we don't have yet.
// apply(): fast-forward only, `npm install` only when package files changed, then relaunch.
// No shell is involved for git; local edits or a diverged branch are reported instead of overwritten.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

// "1.2.3" / "v1.2.3" → compare; anything unparsable counts as 0.
const semver = v => String(v || '').replace(/^v/, '').split(/[.+-]/).slice(0, 3).map(n => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

module.exports = function createUpdater({ dir, shell, version = '', repo = '', fetchImpl = globalThis.fetch }) {
  const git = (args, timeout = 30000) => new Promise((res, rej) =>
    execFile('git', ['-C', dir, ...args], { timeout, maxBuffer: 4 << 20 }, (err, out, errOut) =>
      err ? rej(new Error(String(errOut || err.message).trim().split('\n').pop())) : res(String(out).trim())));

  // The built .app has no .git: updates there mean pulling the source and running `npm run build` again.
  const isGitInstall = () => fs.existsSync(path.join(dir, '.git'));

  // A built app cannot pull: it asks GitHub for the latest release and points at the download.
  // Only the public release API is called; nothing about this machine is sent.
  async function checkRelease() {
    if (!repo || !fetchImpl) return { state: 'unsupported', reason: 'not a git install' };
    try {
      const r = await fetchImpl(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-hub' }, signal: AbortSignal.timeout(15000) });
      if (r.status === 404) return { state: 'current', current: 'v' + version, at: Date.now() };       // no stable release yet
      if (!r.ok) return { state: 'error', error: `GitHub answered ${r.status}`, at: Date.now() };
      const j = await r.json();
      const tag = String(j.tag_name || '');
      if (!/^v?\d+\.\d+\.\d+/.test(tag) || !newer(tag, version)) return { state: 'current', current: 'v' + version, at: Date.now() };
      return { state: 'release', current: 'v' + version, latest: tag, url: `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`,
        notes: String(j.body || '').split('\n').map(l => l.replace(/^[-*#\s]+/, '').trim()).filter(Boolean).slice(0, 5).map(l => l.slice(0, 120)), at: Date.now() };
    } catch (e) {
      return { state: 'error', error: e.message, at: Date.now() };
    }
  }

  async function check() {
    if (!isGitInstall()) return checkRelease();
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

  return { check, checkRelease, apply, isGitInstall };
};
module.exports.newer = newer;
