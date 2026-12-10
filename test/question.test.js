// Plain-text questions at the end of an agent's turn should raise a card even without a menu.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/screen');
const L = s => s.replace(/^\n/, '').split('\n');

const BOX = `
────────────────────────────────────────
❯ 
────────────────────────────────────────
  ⏵⏵ auto mode on (shift+tab to cycle)`;

test('Claude ends its answer with an English question', () => {
  const q = S.findQuestion(L(`
⏺ I added the endpoint and updated the docs.

⏺ Should I also add integration tests for the new route?

✻ Worked for 12s · done 3:04 PM
${BOX}`));
  assert.equal(q, 'Should I also add integration tests for the new route?');
});

test('Korean questions without a question mark style ending', () => {
  assert.match(S.findQuestion(L(`
⏺ 로그인 버그를 고쳤어요.

⏺ 테스트도 같이 추가할까요?
${BOX}`)), /추가할까요\?$/);
  assert.match(S.findQuestion(L(`
⏺ 두 가지 방법이 있어요. A는 빠르고 B는 안전해요. 어느 쪽으로 할지 알려 주세요.
${BOX}`)), /알려 주세요\.$/);
});

test('"Let me know" / "Would you like" phrasing', () => {
  assert.ok(S.findQuestion(L(`
⏺ Done. Let me know if you want me to deploy it as well.
${BOX}`)));
  assert.ok(S.findQuestion(L(`
⏺ Would you like me to open a pull request.
${BOX}`)));
});

test('Codex: the question sits above the input box and status bar', () => {
  const q = S.findQuestion(L(`
• I found two config files. Which one should I update?

› Ask Codex to do anything

  GPT-6.1 Terra low · ~/project
  ← for agents · ? for shortcuts`));
  assert.equal(q, 'I found two config files. Which one should I update?');
});

test('Statements are not questions', () => {
  assert.equal(S.findQuestion(L(`
⏺ notes.txt를 만들었고, 내용은 test 한 줄입니다.

✻ Crunched for 2s · done 1:19 PM
${BOX}`)), null);
  assert.equal(S.findQuestion(L(`
⏺ All 12 tests pass.
${BOX}`)), null);
});

test('Shell prompts and code are not questions', () => {
  assert.equal(S.findQuestion(L(`$ ls\nsrc test\n$ `)), null);
  assert.equal(S.findQuestion(L(`>>> Send a message (/? for help)`)), null);
});

test('Claude full-screen view: answer at the top, a varying status verb, blank rows, input box at the bottom', () => {
  const screen = ['', ' ▐▛███▛█   Claude Code', '', '❯ Ask me one question.', '', '⏺ Which color do you prefer?', '', '✻ Cogitated for 0s · done 9:02 AM',
    ...Array(25).fill(''), '────────────────────────────────', '❯ ', '────────────────────────────────', '  [proj] ~/proj', '  ⏵⏵ auto mode on (shift+tab to cycle)'];
  assert.equal(S.findQuestion(screen), 'Which color do you prefer?');
});
