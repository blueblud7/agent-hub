// node-pty 1.1.0 left two handles open per terminal on macOS; the system only allows 511 terminals in total.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
let pty; try { pty = require('node-pty'); } catch {}   // CI runs the tests without installing native modules
const endPty = require('../lib/endpty');

const openFds = () => fs.readdirSync('/dev/fd').length;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const exited = p => Promise.race([new Promise(res => p.onExit(() => res(true))), sleep(5000).then(() => false)]);
const opts = { skip: !pty || process.platform === 'win32', timeout: 30000 };

test('closed terminals release their file handles', opts, async () => {
  const cycle = async () => {
    const p = pty.spawn('/bin/cat', [], { cols: 80, rows: 24 });
    p.onData(() => {});
    const done = exited(p);
    await sleep(50); endPty(p);
    assert.ok(await done, 'the program ended');
  };
  await cycle();
  const before = openFds();
  for (let i = 0; i < 8; i++) await cycle();
  await sleep(300);
  assert.ok(openFds() - before < 4, `handles grew from ${before} to ${openFds()}`);
});

test('a program that ignores the hang-up signal is still ended', opts, async () => {
  const p = pty.spawn('/bin/sh', ['-c', 'trap "" HUP; echo ready; while read x; do :; done'], { cols: 80, rows: 24 });
  await new Promise(res => p.onData(d => /ready/.test(d) && res()));
  endPty(p, 200);
  await sleep(1500);
  let alive = true; try { process.kill(p.pid, 0); } catch { alive = false; }
  if (alive) process.kill(p.pid, 'SIGKILL');
  assert.equal(alive, false);
});
