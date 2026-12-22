const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const CS = require('../lib/claude-sessions');

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
function home() {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-cs-'));
  fs.mkdirSync(path.join(h, '.claude', 'sessions'), { recursive: true });
  return h;
}
function convo(h, cwd, id, ageSec) {
  const d = CS.projectDir(h, cwd); fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, id + '.jsonl'); fs.writeFileSync(f, '{}\n');
  const t = new Date(Date.now() - ageSec * 1000); fs.utimesSync(f, t, t);
}
const sess = (h, pid, sessionId, cwd) => fs.writeFileSync(path.join(h, '.claude', 'sessions', pid + '.json'), JSON.stringify({ pid, sessionId, cwd }));

test('project folder name matches Claude Code (non-alphanumerics become "-")', () => {
  assert.equal(CS.projectDir('/h', '/Users/me/my app_1'), '/h/.claude/projects/-Users-me-my-app-1');
});

test('open sessions: only live processes, junk files ignored', () => {
  const h = home();
  sess(h, 10, A, '/w'); sess(h, 11, B, '/w');
  fs.writeFileSync(path.join(h, '.claude', 'sessions', '12.json'), '{not json');
  fs.writeFileSync(path.join(h, '.claude', 'sessions', '10.abc.key'), 'x');
  const open = CS.openSessions(h, pid => pid === 10);
  assert.deepEqual(open.map(o => [o.pid, o.sessionId]), [[10, A]]);
});

test('continue: nothing to continue in an empty folder', () => {
  assert.deepEqual(CS.continuePlan(home(), '/w', () => true), { continue: false, reason: 'none' });
});

test('continue: the last conversation when nobody has it open', () => {
  const h = home(); convo(h, '/w', A, 100); convo(h, '/w', B, 10);
  sess(h, 10, B, '/w');                                   // stale file, process gone
  assert.deepEqual(CS.continuePlan(h, '/w', () => false), { continue: true, id: B });
});

test('continue: start fresh when the last conversation is open elsewhere', () => {
  const h = home(); convo(h, '/w', A, 100); convo(h, '/w', B, 10);
  sess(h, 10, B, '/w');
  const plan = CS.continuePlan(h, '/w', () => true);
  assert.equal(plan.continue, false); assert.equal(plan.reason, 'open'); assert.equal(plan.pid, 10);
});

test('continue: an older conversation being open does not block the newest', () => {
  const h = home(); convo(h, '/w', A, 100); convo(h, '/w', B, 10);
  sess(h, 10, A, '/w');
  assert.equal(CS.continuePlan(h, '/w', () => true).continue, true);
});

test('continue: our own process does not count as "elsewhere"', () => {
  const h = home(); convo(h, '/w', B, 10); sess(h, 10, B, '/w');
  assert.equal(CS.continuePlan(h, '/w', () => true, [10]).continue, true);
});

test('desktop app processes are recognised by their program path', () => {
  assert.ok(CS.isDesktopArgs('/Users/x/Library/Application Support/Claude/claude-code/2.1.3/ab/claude.app/Contents/MacOS/claude --args-from-env'));
  assert.ok(CS.isDesktopArgs('/Applications/Claude.app/Contents/Helpers/disclaimer --pgroup -- /x/claude'));
  assert.ok(!CS.isDesktopArgs('claude --resume ' + A));
  assert.ok(!CS.isDesktopArgs('/home/me/.local/bin/claude'));
});

test('annotate: marks open conversations and finds the row through the parent process', () => {
  const convos = [{ id: A, cwd: '/w' }, { id: B, cwd: '/w' }];
  const out = CS.annotate(convos, [{ pid: '51', ppid: '50', sessionId: B, desktop: true }], [{ pid: '50' }, { pid: '70' }]);
  assert.equal(out[0].open, undefined);
  assert.deepEqual(out[1].open, { pid: '51', desktop: true, rowPid: '50' });
});
