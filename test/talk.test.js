const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/talk.js');
const ps = [{ id: 'a', name: 'Claude' }, { id: 'b', name: 'Codex' }, { id: 'c', name: 'Codex-2' }];

test('parseNext: picks the named participant and removes the control line', () => {
  const r = T.parseNext('Once upon a time.\n\nNEXT: @Codex', ps, ps[0]);
  assert.deepEqual([r.text, r.next.id, r.end], ['Once upon a time.', 'b', false]);
  assert.equal(T.parseNext('x\n**NEXT: @Codex-2**', ps, ps[0]).next.id, 'c');
  assert.equal(T.parseNext('x\nnext：codex-2 please', ps, ps[0]).next.id, 'c');
});

test('parseNext: END, unknown names, self and a missing line', () => {
  assert.equal(T.parseNext('The end.\nNEXT: END', ps, ps[0]).end, true);
  assert.equal(T.parseNext('끝.\nNEXT: 끝', ps, ps[0]).end, true);
  assert.equal(T.parseNext('x\nNEXT: @Nobody', ps, ps[0]).next, null);
  assert.equal(T.parseNext('x\nNEXT: @Claude', ps, ps[0]).next, null);          // cannot pick yourself
  const plain = T.parseNext('just text\nNEXT up is the plot twist', ps, ps[0]);
  assert.deepEqual([plain.next, plain.end, plain.text], [null, false, 'just text\nNEXT up is the plot twist']);
  // a NEXT line far above the end is part of the text, not a control line
  assert.equal(T.parseNext('NEXT: END\na\nb\nc\nd\ne', ps, ps[0]).end, false);
});

test('after wraps around; markdown and file name', () => {
  assert.equal(T.after(ps, ps[2]).id, 'a');
  assert.equal(T.after(ps, ps[0]).id, 'b');
  const md = T.toMarkdown({ name: 'Story', task: 'A heist\nin space', messages: [
    { kind: 'user', from: 'You', text: 'A heist', status: 'done' }, { kind: 'agent', from: 'Claude', text: 'Chapter 1', status: 'done' },
    { kind: 'note', from: 'Agent Hub', text: 'note', status: 'done' }, { kind: 'agent', from: 'Codex', text: '', status: 'error' }] });
  assert.equal(md, '# Story\n\n> A heist\n> in space\n\n## You\n\nA heist\n\n## Claude\n\nChapter 1\n');
  assert.equal(T.fileName('우주 강도 · Story!'), '우주-강도-story.md');
  assert.equal(T.fileName('!!!'), 'free-talk.md');
});

test('interjections: PASS in its common shapes is silence; anything else is kept', () => {
  for (const p of ['PASS', ' pass. ', '**PASS**', '"PASS"', 'PASS — nothing to add', '']) assert.equal(T.parseInterjection(p), null, JSON.stringify(p));
  assert.equal(T.parseInterjection('@Codex the date is wrong: it was 1969.'), '@Codex the date is wrong: it was 1969.');
  assert.equal(T.parseInterjection('Passing the salt was never mentioned. @Codex please fix.').startsWith('Passing'), true);
  assert.ok(T.parseInterjection('x'.repeat(3000)).length < 1600);
});

test('addressed: who an interjection is aimed at', () => {
  assert.equal(T.addressed('@Codex-2 fix the loop, then @Claude review', ps, null).id, 'c');
  assert.equal(T.addressed('I think @codex is wrong', ps, null).id, 'b');
  assert.equal(T.addressed('@Claude you missed it', ps, ps[0]), null);     // not yourself
  assert.equal(T.addressed('no names here', ps, null), null);
});
