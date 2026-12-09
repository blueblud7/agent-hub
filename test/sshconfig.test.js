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
