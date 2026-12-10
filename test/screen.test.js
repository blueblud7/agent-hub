// Screen-understanding tests against real screens captured from Claude Code, Codex and agy.
// When a CLI update changes a screen, save the new screen under fixtures/ and add a case here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('../lib/screen');

const fx = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const lines = name => fx(name).replace(/\n$/, '').split('\n');

// ---------- menus → card buttons ----------
test('Claude folder-trust prompt: two options, "No, exit" is selected', () => {
  assert.deepEqual(S.parseMenu(lines('claude-trust.txt')), { opts: ['No, exit', 'Yes, I trust this folder'], cur: 0 });
});

test('Claude permission prompt: wrapped option 2 is joined, option 3 is kept', () => {
  const m = S.parseMenu(lines('claude-permission-wrapped.txt'));
  assert.equal(m.cur, 0);
  assert.equal(m.opts.length, 3);
  assert.equal(m.opts[0], '1. Yes');
  assert.match(m.opts[1], /^2\. Yes, and switch to accept edits .* for this session \(shift\+tab\)$/);
  assert.equal(m.opts[2], '3. No');
});

test('Codex update menu', () => {
  const m = S.parseMenu(lines('codex-update.txt'));
  assert.equal(m.cur, 0);
  assert.deepEqual(m.opts.map(o => o.slice(0, 9)), ['1. Update', '2. Skip', '3. Skip u']);
});

test('Codex limit menu: the default (No) is the current option', () => {
  assert.deepEqual(S.parseMenu(lines('codex-limit.txt')), { opts: ['1. Yes (y)', '2. No (default) (n)'], cur: 1 });
});

test('Claude input box is not a menu', () => {
  assert.equal(S.parseMenu(lines('claude-done-inputbox.txt')), null);
});

test('A wrapped prompt in Claude\'s input box inside tmux is not a menu', () => {
  assert.equal(S.parseMenu(lines('claude-tmux-wrapped-prompt.txt')), null);
});

// ---------- card previews ----------
test('Preview drops the input box and status lines and keeps the answer', () => {
  const p = S.previewTail(lines('claude-done-inputbox.txt'));
  assert.match(p, /내용은 test 한 줄입니다\./);
  assert.match(p.split('\n').pop(), /^✻ Crunched/);
  assert.doesNotMatch(p, /auto mode on/);
});

test('Preview also drops the tmux status line', () => {
  const p = S.previewTail(lines('claude-tmux-wrapped-prompt.txt'));
  assert.match(p.split('\n').pop(), /^✻ Brewed/);
  assert.doesNotMatch(p, /devbox|Not logged in/);
});

test('Preview keeps an open menu (it is what the card needs to show)', () => {
  assert.match(S.previewTail(lines('claude-trust.txt')), /Yes, I trust this folder/);
});

// ---------- raw pty output → state ----------
test('Spaces drawn as cursor moves still match (Enter ESC[1C to ESC[1C confirm)', () => {
  assert.deepEqual(S.detect('\x1b[2m Enter\x1b[1Cto\x1b[1Cconfirm\x1b[1C·\x1b[1CEsc\x1b[1Cto\x1b[1Ccancel\x1b[22m'), { kind: 'waiting' });
});

test('Numbered menus and y/n prompts are "waiting"', () => {
  assert.equal(S.detect('\x1b[36m›\x1b[39m 1. Update now\r\n  2. Skip').kind, 'waiting');
  assert.equal(S.detect('Overwrite file? (y/n) ').kind, 'waiting');
});

test('Login and quota problems need attention', () => {
  assert.equal(S.detect('● Login expired · Please run /login').label, '⚠️ Login expired — run /login');
  assert.equal(S.detect(fx('codex-limit.txt')).label, '⚠️ Out of credits / usage limit');
});

test('Ordinary output is not flagged', () => {
  assert.equal(S.detect('ls\r\nsrc  test  package.json\r\n$ '), null);
  assert.equal(S.detect('\x1b[32m✓\x1b[0m 12 passed in 0.04s\r\n'), null);
});

test('clean() strips cursor save/restore and OSC sequences', () => {
  assert.equal(S.clean('\x1b7\x1b8\x1b]0;title\x07hello\x1b[1Cworld'), 'hello world');
});

// ---------- usage screens ----------
test('Claude /usage', () => {
  const { items } = S.parseClaudeUsage(lines('claude-usage.txt'));
  assert.deepEqual(items.map(i => [i.label, i.used, i.left]), [['week (all models)', 89, 11], ['week (Fable)', 100, 0]]);
  assert.equal(items[0].resets, 'Dec 11 at 12am (America/Los_Angeles)');
});

test('Codex /status', () => {
  const r = S.parseCodexStatus(lines('codex-status.txt'));
  assert.equal(r.account, 'dev@example.com (Business)');
  assert.deepEqual(r.items.map(i => [i.label, i.left, i.resets]), [['5h limit', 83, '6:27 PM'], ['Weekly limit', 97, '1:28 PM on 15 Dec']]);
});

test('agy usage TSV (1970 reset dates mean "not applicable")', () => {
  const { items } = S.parseAgyUsage(fx('agy-usage.tsv'));
  assert.deepEqual(items.map(i => [i.label, i.left]), [['Gemini · Weekly', 76], ['Gemini · 5h', 96], ['Claude and GPT · Weekly', 100]]);
  assert.ok(items[0].resets);
  assert.equal(items[2].resets, '');
});

test('An old prompt echoed in the transcript is not a live menu', () => {
  const screen = ['❯ Do not use any tools. Reply with exactly one short', '  clarifying question for me (ending with a question', '  mark) about which color I prefer.', '',
    '⏺ Which color do you prefer?', '', '✻ Worked for 0s · done 9:04 AM', '', '────────────────', '❯ ', '────────────────', '  ⏵⏵ auto mode on'];
  assert.equal(S.parseMenu(screen), null);
});
