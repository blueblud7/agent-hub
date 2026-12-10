const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/sshconfig');

const CONFIG = `
# comment
Host devbox
  HostName 10.0.0.5
  User alice

Host devbox
  User shadowed        # a later block for the same alias is ignored, like ssh

Host build build-alt
  HostName build.example.com
  Port 2222

Host *.internal
  User wildcard        # patterns are not listed

Host quoted
  HostName = "10.0.0.9"
`;

test('parse: aliases, first block wins, multiple names, patterns skipped, port, "=" and quotes', () => {
  assert.deepEqual(S.parse(CONFIG, 'me'), [
    { alias: 'devbox', hostname: '10.0.0.5', user: 'alice', port: 22 },
    { alias: 'build', hostname: 'build.example.com', user: 'me', port: 2222 },
    { alias: 'build-alt', hostname: 'build.example.com', user: 'me', port: 2222 },
    { alias: 'quoted', hostname: '10.0.0.9', user: 'me', port: 22 },
  ]);
});

test('hostBlock: minimal and full blocks', () => {
  assert.equal(S.hostBlock({ alias: 'gpu1', hostname: '192.168.1.50', user: 'dev' }).block,
    '\n# added by Agent Hub\nHost gpu1\n  HostName 192.168.1.50\n  User dev\n');
  assert.equal(S.hostBlock({ alias: 'gpu2', hostname: 'gpu2.lan', user: 'dev', port: '2200', identityFile: '~/.ssh/id_gpu' }).block,
    '\n# added by Agent Hub\nHost gpu2\n  HostName gpu2.lan\n  User dev\n  Port 2200\n  IdentityFile ~/.ssh/id_gpu\n');
});

test('hostBlock: refuses values that could inject config lines or options', () => {
  const bad = [
    { alias: 'a b', hostname: 'h', user: 'u' },
    { alias: 'x\n  ProxyCommand touch /tmp/p', hostname: 'h', user: 'u' },
    { alias: '-oProxyCommand=x', hostname: 'h', user: 'u' },
    { alias: 'ok', hostname: 'h\nProxyCommand x', user: 'u' },
    { alias: 'ok', hostname: '-x', user: 'u' },
    { alias: 'ok', hostname: 'h', user: 'u;rm' },
    { alias: 'ok', hostname: 'h', user: 'u', identityFile: '~/my key' },
    { alias: 'ok', hostname: 'h', user: 'u', port: '70000' },
  ];
  for (const b of bad) assert.ok(S.hostBlock(b).error, JSON.stringify(b));
});

test('hostBlock: an alias that already exists is rejected', () => {
  assert.match(S.hostBlock({ alias: 'devbox', hostname: 'h', user: 'u' }, S.parse(CONFIG, 'me')).error, /already/);
});

test('classifyError', () => {
  assert.equal(S.classifyError('dev@10.0.0.5: Permission denied (publickey,password).'), 'auth');
  assert.equal(S.classifyError('Host key verification failed.'), 'hostkey');
  assert.equal(S.classifyError('ssh: connect to host 10.0.0.5 port 22: Operation timed out'), 'network');
  assert.equal(S.classifyError('ssh: Could not resolve hostname nope: nodename nor servname provided'), 'network');
});

const CFG2 = `# my servers
Host devbox
  HostName 10.0.0.5
  User alice
  ForwardAgent yes

# added by Agent Hub
Host gpu
  HostName 10.0.0.9
  User dev
  Port 2222

Host a b
  HostName shared.example.com

Host last
  HostName 10.0.0.30
`;

test('removeHost: drops the whole block (and the Agent Hub marker), leaves the rest untouched', () => {
  const out = S.removeHost(CFG2, 'gpu');
  assert.doesNotMatch(out, /gpu|10\.0\.0\.9|added by Agent Hub/);
  assert.match(out, /Host devbox\n  HostName 10\.0\.0\.5\n  User alice\n  ForwardAgent yes\n\nHost a b/);
  assert.deepEqual(S.parse(out, 'me').map(h => h.alias), ['devbox', 'a', 'b', 'last']);
  assert.equal(S.removeHost(CFG2, 'nope'), null);
});

test('removeHost: a name on a shared Host line is removed from the line only', () => {
  const out = S.removeHost(CFG2, 'a');
  assert.match(out, /Host b\n  HostName shared\.example\.com/);
  assert.deepEqual(S.parse(out, 'me').map(h => h.alias), ['devbox', 'gpu', 'b', 'last']);
});

test('updateHost: edits in place, keeps other options, adds and removes Port / IdentityFile', () => {
  let r = S.updateHost(CFG2, 'devbox', { alias: 'dev-main', hostname: '10.0.0.50', user: 'bob', port: '2200', identityFile: '~/.ssh/id_dev' }, S.parse(CFG2, 'me'));
  assert.match(r.text, /Host dev-main\n  HostName 10\.0\.0\.50\n  User bob\n  ForwardAgent yes\n  Port 2200\n  IdentityFile ~\/\.ssh\/id_dev\n/);
  r = S.updateHost(CFG2, 'gpu', { alias: 'gpu', hostname: '10.0.0.9', user: 'dev', port: '' }, S.parse(CFG2, 'me'));
  assert.doesNotMatch(r.text, /Port 2222/);
  assert.deepEqual(S.parse(r.text, 'me').find(h => h.alias === 'gpu'), { alias: 'gpu', hostname: '10.0.0.9', user: 'dev', port: 22 });
});

test('updateHost: refuses a name that is already taken, or unsafe values', () => {
  assert.match(S.updateHost(CFG2, 'gpu', { alias: 'devbox', hostname: 'h', user: 'u' }, S.parse(CFG2, 'me')).error, /already/);
  assert.ok(S.updateHost(CFG2, 'gpu', { alias: 'gpu', hostname: 'h\nProxyCommand x', user: 'u' }, S.parse(CFG2, 'me')).error);
});

test('updateHost: a shared block is split so the other name keeps its settings', () => {
  const r = S.updateHost(CFG2, 'a', { alias: 'a', hostname: '10.1.1.1', user: 'u' }, S.parse(CFG2, 'me'));
  const hosts = S.parse(r.text, 'me');
  assert.equal(hosts.find(h => h.alias === 'b').hostname, 'shared.example.com');
  assert.equal(hosts.find(h => h.alias === 'a').hostname, '10.1.1.1');
});

test('isTailscale + HostKeyAlias: moving to a Tailscale address keeps the recorded host key', () => {
  assert.ok(S.isTailscale('100.103.70.40')); assert.ok(S.isTailscale('box.tail1234.ts.net'));
  assert.ok(!S.isTailscale('100.10.1.1')); assert.ok(!S.isTailscale('192.168.1.40'));
  const r = S.updateHost(CFG2, 'devbox', { alias: 'devbox', hostname: '100.103.70.40', user: 'alice', hostKeyAlias: '10.0.0.5' }, S.parse(CFG2, 'me'));
  assert.match(r.text, /Host devbox\n  HostName 100\.103\.70\.40\n  User alice\n  ForwardAgent yes\n  HostKeyAlias 10\.0\.0\.5\n/);
  const again = S.updateHost(r.text, 'devbox', { alias: 'devbox', hostname: '100.103.70.41', user: 'alice', hostKeyAlias: 'zzz' }, S.parse(r.text, 'me'));
  assert.equal((again.text.match(/HostKeyAlias/g) || []).length, 1);
  assert.match(again.text, /HostKeyAlias 10\.0\.0\.5/);
});
