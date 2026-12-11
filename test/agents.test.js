const test = require('node:test');
const assert = require('node:assert');
const Agents = require('../lib/agents.js');

test('plug-in agents: a minimal definition registers with sensible defaults', () => {
  const r = Agents.register({ id: 'grok', label: 'Grok Build', run: 'grok --fast' });
  assert.ifError(r.error);
  const a = Agents.get('grok');
  assert.deepEqual([a.label, a.bin, a.mark, a.run, a.plugin], ['Grok Build', 'grok', 'GR', 'grok --fast', true]);
  assert.ok(Agents.ids.includes('grok'));
  assert.equal(Agents.LIST[Agents.LIST.length - 1].id, 'ollama');
});

test('plug-in agents: status needs okPattern; pattern decides signed-in', () => {
  Agents.register({ id: 'grok', label: 'Grok', run: 'grok', login: 'grok login', status: 'grok whoami', okPattern: 'logged in as', mark: 'GK', color: '#8b5cf6' });
  const a = Agents.get('grok');
  assert.equal(a.ok('Logged in as someone'), true);
  assert.equal(a.ok('please log in'), false);
  assert.equal(Agents.LIST.filter(x => x.id === 'grok').length, 1);
  Agents.register({ id: 'nostat', label: 'No Stat', run: 'nostat', status: 'nostat status' });
  assert.equal(Agents.get('nostat').status, undefined);
});

test('plug-in agents: bad definitions are refused', () => {
  const bad = [
    [{ id: 'claude', label: 'X', run: 'x' }, /built-in/],
    [{ id: 'shell', label: 'X', run: 'x' }, /built-in/],
    [{ id: 'Bad Id', label: 'X', run: 'x' }, /id:/],
    [{ id: 'ok', label: 'X' }, /run:/],
    [{ id: 'ok', label: 'X', run: 'a\nb' }, /run:/],
    [{ id: 'ok', label: 'X', run: 'x', bin: 'x; rm -rf ~' }, /bin:/],
    [{ id: 'ok', label: 'X', run: '$(evil) arg' }, /bin:/],
    [{ id: 'ok', label: 'X', run: 'x', color: 'red' }, /color:/],
    [{ id: 'ok', label: 'X', run: 'x', okPattern: '(' }, /okPattern/],
    [[], /JSON object/],
  ];
  for (const [def, re] of bad) assert.match(Agents.validate(def).error, re, JSON.stringify(def));
});
