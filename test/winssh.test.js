// Windows command builders. (No Windows server in CI: these check structure and encoding.)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const W = require('../lib/winssh');
const decode = cmd => Buffer.from(cmd.split(' ').pop(), 'base64').toString('utf16le');

test('banner detection', () => {
  assert.equal(W.isWindowsBanner('SSH-2.0-OpenSSH_for_Windows_9.5'), true);
  assert.equal(W.isWindowsBanner('SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.5'), false);
});

test('encoded commands contain only characters cmd.exe and PowerShell pass through untouched', () => {
  const cmd = W.psInteractive(W.sessionScript({ id: 'ab12', port: 47777, cwd: "~/my 'proj'", agent: 'claude' }));
  assert.match(cmd, /^powershell -NoLogo -NoExit -EncodedCommand [A-Za-z0-9+/=]+$/);
  assert.ok(cmd.length < 8000, 'under the cmd.exe command-line limit');
});

test('session script: env, PATH, folder quoted for PowerShell, claude with hook settings', () => {
  const s = decode(W.psInteractive(W.sessionScript({ id: 'ab12', port: 47777, cwd: "~/my 'proj'", agent: 'claude', resume: '3f1c2a9e-5b7d-4c1e-9a2b-7e6d5c4b3a21' })));
  assert.match(s, /\$env:AGENT_HUB_SESSION = 'ab12'; \$env:AGENT_HUB_PORT = '47777'/);
  assert.match(s, /Set-Location -LiteralPath \(Join-Path \$HOME 'my ''proj'''\)/);
  assert.match(s, /claude --resume 3f1c2a9e-5b7d-4c1e-9a2b-7e6d5c4b3a21 --settings/);
});

test('ollama model names are sanitized; plain agents', () => {
  assert.match(W.sessionScript({ id: 'x', port: 1, agent: 'ollama', model: "qwen2.5:7b'; rm" }), /ollama run 'qwen2\.5:7brm'/);
  assert.match(W.sessionScript({ id: 'x', port: 1, agent: 'codex' }), /\ncodex$/);
});

test('setup script writes the token header and hook settings without breaking quotes', () => {
  const s = W.setupScript({ port: 47777, header: 'X-Hub-Token: abc\n', hooksJson: `{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"curl '$HOME' it's"}]}]}}` });
  assert.match(s, /'hook-47777'/);
  assert.match(s, /it''s/);           // single quotes doubled inside the PowerShell string
  assert.match(s, /icacls \$d \/inheritance:r/);
});

test('stdin loader is small and fixed', () => {
  const l = W.stdinLoader();
  assert.ok(l.length < 300);
  assert.match(decode(l), /\[Console\]::In\.ReadToEnd\(\)/);
});

test('key install script handles administrator and normal accounts', () => {
  const s = W.keyInstallScript('ssh-ed25519 AAAAC3Nza dev@mac\n');
  assert.match(s, /\$k = 'ssh-ed25519 AAAAC3Nza dev@mac'/);
  assert.match(s, /administrators_authorized_keys/);
  assert.match(s, /authorized_keys/);
  assert.ok(W.psInteractive(s).length < 8000);
});
