// Build a double-clickable app into dist/ (macOS: "Agent Hub.app").
//   npm run build            for this machine, signed with a keychain certificate if there is one
//   npm run dist             for other people: arm64 + x64, zipped as dist/Agent-Hub-<version>-mac-<arch>.zip
// A dist build is signed ad-hoc (no personal certificate inside) unless AGENT_HUB_SIGN names a
// "Developer ID Application" identity; with AGENT_HUB_NOTARY_PROFILE (a notarytool keychain profile)
// it is also notarized and stapled. The notarized path has not been exercised yet.
const { packager } = require('@electron/packager');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));

const DIST = process.argv.includes('--dist');
const archArg = (process.argv.find(a => a.startsWith('--arch=')) || '').slice(7);
const archs = archArg ? archArg.split(',') : DIST && process.platform === 'darwin' ? ['arm64', 'x64'] : [process.arch];

async function build(arch) {
  const [out] = await packager({
    arch, platform: process.platform,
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
    let id = process.env.AGENT_HUB_SIGN || (DIST ? '-' : '');
    if (!id) { const m = /^\s*\d+\)\s+([0-9A-F]{40})\s/m.exec(execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' })); id = m ? m[1] : '-'; }
    try {
      const hardened = /^Developer ID Application/.test(id) ? ['--options', 'runtime', '--timestamp', '--entitlements', path.join(__dirname, 'entitlements.mac.plist')] : [];
      execFileSync('codesign', ['--force', '--deep', '--sign', id, ...hardened, '--identifier', 'io.github.blueblud7.agenthub', app], { stdio: 'pipe', timeout: 300000 });
      console.log(id === '-' ? 'Signed ad-hoc (Local Network permission resets on each build)' : 'Signed with a keychain certificate');
    } catch (e) { console.log('Signing skipped:', String(e.stderr || e.message).trim().split('\n').pop()); }
  }
  console.log('Built:', out);
  if (DIST && process.platform === 'darwin') {
    const { execFileSync } = require('child_process');
    const app = path.join(out, 'Agent Hub.app');
    const zip = path.join(root, 'dist', `Agent-Hub-${pkg.version}-mac-${arch}.zip`);
    const pack = () => { fs.rmSync(zip, { force: true }); execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip]); };
    pack();
    if (process.env.AGENT_HUB_NOTARY_PROFILE) {
      execFileSync('xcrun', ['notarytool', 'submit', zip, '--keychain-profile', process.env.AGENT_HUB_NOTARY_PROFILE, '--wait'], { stdio: 'inherit' });
      execFileSync('xcrun', ['stapler', 'staple', app], { stdio: 'inherit' });
      pack();                                           // the zip must carry the stapled app
      console.log('Notarized and stapled');
    }
    const sum = require('crypto').createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
    fs.writeFileSync(zip + '.sha256', `${sum}  ${path.basename(zip)}\n`);
    console.log('Packed:', zip, `(${(fs.statSync(zip).size / 1048576).toFixed(0)} MB)`);
  }
}

(async () => { for (const a of archs) await build(a); })().catch(e => { console.error(e); process.exit(1); });
