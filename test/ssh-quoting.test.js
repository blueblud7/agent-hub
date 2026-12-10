// The ssh command line is run by a local shell, and its remote part by the server's shell (and, for
// tmux sessions, once more by tmux's shell). These tests run the generated line against fake
// ssh/tmux binaries and check that hostile folder names can neither run commands nor break `cd`.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { execFileSync } = require('child_process');

// Load main.js without Electron or native modules.
function loadMain() {
  const stubs = {
    electron: { app: { whenReady: () => ({ then() {} }), on() {}, getPath: () => os.tmpdir(), setPath() {}, setName() {}, requestSingleInstanceLock: () => true, isPackaged: false }, BrowserWindow: function () {}, ipcMain: { handle() {}, on() {} }, Notification: {}, Menu: {}, shell: {} },
    'node-pty': {}, '@xterm/headless': { Terminal: function () {} },
  };
  const orig = Module._load;
  Module._load = function (req, ...a) { return req in stubs ? stubs[req] : orig.call(this, req, ...a); };
  try {
    const file = path.join(__dirname, '..', 'main.js');
    const m = new Module(file);
    m.paths = Module._nodeModulePaths(path.dirname(file));
    m._compile(fs.readFileSync(file, 'utf8') + '\nmodule.exports = { sshLine };', file);
    return m.exports;
  } finally { Module._load = orig; }
}
const { sshLine } = loadMain();

// Fake world: `ssh` runs its last argument with sh (as the server would), `tmux new … CMD` runs CMD
// with sh, and the final `exec $SHELL -l` prints the directory we ended up in.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthub-quoting-'));
const bin = path.join(root, 'bin');
const home = path.join(root, 'home');
fs.mkdirSync(bin); fs.mkdirSync(home);
const script = (name, body) => { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
script('ssh', 'for a; do last="$a"; done; exec sh -c "$last"');
script('tmux', 'for a; do last="$a"; done; exec sh -c "$last"');
script('fakeshell', 'echo "PWD=$(pwd)"');

function run(session) {
  const line = sshLine({ id: 'abc123', name: 'demo', host: 'devbox', agent: 'shell', ...session });
  const out = execFileSync('/bin/sh', ['-c', line], {
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, SHELL: path.join(bin, 'fakeshell') },
    cwd: root, encoding: 'utf8',
  });
  return out.trim().split('\n').pop();
}

const PWNED = path.join(root, 'PWNED');
const hostile = [
  `a'; touch ${PWNED}; echo '`,
  `a"; touch ${PWNED}; echo "`,
  `$(touch ${PWNED})`,
  `\`touch ${PWNED}\``,
  `a; touch ${PWNED}`,
  `with space & 'quotes' "too"`,
];

for (const tmux of [false, true]) {
  for (const name of hostile) {
    test(`folder ${JSON.stringify(name)} ${tmux ? 'inside tmux' : 'without tmux'}: no command runs, cd lands there`, () => {
      const dir = path.join(home, name);
      fs.mkdirSync(dir, { recursive: true });
      const pwd = run({ cwd: dir, tmux });
      assert.equal(fs.existsSync(PWNED), false, 'a command from the folder name was executed');
      assert.equal(fs.realpathSync(pwd.replace(/^PWD=/, '')), fs.realpathSync(dir));
    });
  }
}

test('"~/" stays relative to the remote home', () => {
  fs.mkdirSync(path.join(home, 'proj x'), { recursive: true });
  assert.equal(fs.realpathSync(run({ cwd: '~/proj x' }).replace(/^PWD=/, '')), fs.realpathSync(path.join(home, 'proj x')));
});

test('hosts that look like ssh options are refused', () => {
  assert.throws(() => sshLine({ id: 'x', name: 'x', host: '-oProxyCommand=touch /tmp/x', agent: 'shell' }), /invalid ssh host/);
  assert.throws(() => sshLine({ id: 'x', name: 'x', host: "dev'box", agent: 'shell' }), /invalid ssh host/);
});

test.after(() => fs.rmSync(root, { recursive: true, force: true }));
