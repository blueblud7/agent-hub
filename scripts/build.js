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
  console.log('Built:', out);
})().catch(e => { console.error(e); process.exit(1); });
