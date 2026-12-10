// Build a double-clickable app into dist/ (macOS: "Agent Hub.app"). Unsigned, for your own machine.
const { packager } = require('@electron/packager');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));

(async () => {
  const [out] = await packager({
    dir: root, out: path.join(root, 'dist'), overwrite: true,
    name: 'Agent Hub', appBundleId: 'io.github.blueblud7.agenthub', appVersion: pkg.version,
    icon: path.join(root, 'assets', process.platform === 'darwin' ? 'icon.icns' : 'icon.png'),
    asar: false,                                       // node-pty needs its native files on disk
    prune: true,
    ignore: [/^\/dist($|\/)/, /^\/docs($|\/)/, /^\/test($|\/)/, /^\/scripts($|\/)/, /^\/\.github($|\/)/, /^\/\.git($|\/)/, /\.md$/],
    appCategoryType: 'public.app-category.developer-tools',
  });
  // node-pty's helper must be executable
  const res = process.platform === 'darwin' ? path.join(out, 'Agent Hub.app', 'Contents', 'Resources', 'app') : path.join(out, 'resources', 'app');
  const pre = path.join(res, 'node_modules', 'node-pty', 'prebuilds');
  if (fs.existsSync(pre)) for (const d of fs.readdirSync(pre)) { const h = path.join(pre, d, 'spawn-helper'); if (fs.existsSync(h)) fs.chmodSync(h, 0o755); }
  // macOS ties permissions such as Local Network to the app's signature. An ad-hoc signature changes
  // with every build, so the permission would have to be granted again each time; signing with a
  // certificate from the keychain keeps it. Set AGENT_HUB_SIGN="-" to force ad-hoc.
  if (process.platform === 'darwin') {
    const { execFileSync } = require('child_process');
    const app = path.join(out, 'Agent Hub.app');
    let id = process.env.AGENT_HUB_SIGN;
    if (!id) { const m = /^\s*\d+\)\s+([0-9A-F]{40})\s/m.exec(execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' })); id = m ? m[1] : '-'; }
    try {
      execFileSync('codesign', ['--force', '--deep', '--sign', id, '--identifier', 'io.github.blueblud7.agenthub', app], { stdio: 'pipe', timeout: 120000 });
      console.log(id === '-' ? 'Signed ad-hoc (Local Network permission resets on each build)' : 'Signed with a keychain certificate');
    } catch (e) { console.log('Signing skipped:', String(e.stderr || e.message).trim().split('\n').pop()); }
  }
  console.log('Built:', out);
})().catch(e => { console.error(e); process.exit(1); });
