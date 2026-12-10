// Phone inbox server: closed unless enabled, link token required, inputs sanitized.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const createMobile = require('../mobile');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agenthub-mobile-'));
const port = 47000 + Math.floor(Math.random() * 900);
const got = [];
const m = createMobile({ port, dataDir: dir, lang: () => 'en', getState: async () => ({ cards: [{ id: 'a' }], sessions: [] }), answer: async x => { got.push(x); } });
const token = () => JSON.parse(fs.readFileSync(path.join(dir, 'mobile.json'), 'utf8')).token;
const base = () => `http://127.0.0.1:${port}/m/${token()}`;
const wait = ms => new Promise(r => setTimeout(r, ms));

test('closed until enabled', async () => {
  assert.equal(m.status().enabled, false);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
});

test('enabled: the pairing link works, any other path is 404', async () => {
  m.set(true); await wait(150);
  assert.match(token(), /^[a-f0-9]{32}$/);
  assert.equal((await fetch(`${base()}/`)).status, 200);
  assert.deepEqual(await (await fetch(`${base()}/state`)).json(), { cards: [{ id: 'a' }], sessions: [] });
  assert.equal((await fetch(`http://127.0.0.1:${port}/m/${'0'.repeat(32)}/state`)).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 404);
});

test('answers are sanitized before they reach the app', async () => {
  const post = body => fetch(`${base()}/answer`, { method: 'POST', body: JSON.stringify(body) });
  assert.equal((await post({ id: 'a', type: 'option', index: 99 })).status, 200);
  assert.equal((await post({ id: 'a', type: 'key', key: '\u0003rm -rf' })).status, 200);
  assert.equal((await post({ id: 'a', type: 'text', text: 'x'.repeat(9000) })).status, 200);
  assert.equal((await post({ id: 'a', type: 'run', cmd: 'ls' })).status, 400);
  assert.deepEqual(got[0], { id: 'a', type: 'option', index: 8 });
  assert.deepEqual(got[1], { id: 'a', type: 'key', key: 'enter' });
  assert.equal(got[2].text.length, 4000);
  assert.equal(got.length, 3);
});

test('a new link invalidates the old one; disabling closes the port', async () => {
  const old = base();
  m.reset();
  assert.equal((await fetch(`${old}/state`)).status, 404);
  assert.equal((await fetch(`${base()}/state`)).status, 200);
  m.set(false); await wait(150);
  await assert.rejects(fetch(`${base()}/state`));
});

test.after(() => { m.close(); fs.rmSync(dir, { recursive: true, force: true }); });
