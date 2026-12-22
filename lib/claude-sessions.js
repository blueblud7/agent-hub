// Which Claude Code conversations are open right now, and by whom.
// Claude Code writes ~/.claude/sessions/<pid>.json ({ pid, sessionId, cwd, … }) for every running
// process and keeps conversations in ~/.claude/projects/<folder with non-alphanumerics as "-">/<id>.jsonl.
// Agent Hub reads both so it never opens a conversation that another program is still writing.
'use strict';
const fs = require('fs');
const path = require('path');

const ID = /^[0-9a-f-]{36}$/i;
const projectDir = (home, cwd) => path.join(home, '.claude', 'projects', String(cwd).replace(/[^A-Za-z0-9]/g, '-'));

// The Claude desktop app runs its own copy of Claude Code; stopping that process breaks the app's session.
const isDesktopArgs = args => /\/Claude\.app\/|\/Claude\/claude-code[^/]*\/|\\Claude\\claude-code/i.test(String(args || ''));

// Session files of processes that are still alive. `alive(pid)` is injected so this can be tested.
function openSessions(home, alive) {
  const dir = path.join(home, '.claude', 'sessions');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!/^\d+\.json$/.test(n)) continue;
    try {
      const d = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
      const pid = Number(d.pid);
      if (!pid || !ID.test(d.sessionId || '') || !alive(pid)) continue;
      out.push({ pid, sessionId: d.sessionId, cwd: d.cwd || '' });
    } catch { /* half-written or foreign file */ }
  }
  return out;
}

// Newest conversation first.
function conversations(home, cwd) {
  const dir = projectDir(home, cwd);
  try {
    return fs.readdirSync(dir).filter(f => f.endsWith('.jsonl') && ID.test(f.slice(0, -6)))
      .map(f => ({ id: f.slice(0, -6), mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
  } catch { return []; }
}

// Should a restored session continue the folder's last conversation?
// "none": nothing to continue. "open": the last one is open in another program, so start fresh.
function continuePlan(home, cwd, alive, ownPids = []) {
  const list = conversations(home, cwd);
  if (!list.length) return { continue: false, reason: 'none' };
  const mine = new Set(ownPids.map(Number));
  const open = openSessions(home, alive).find(o => o.sessionId === list[0].id && !mine.has(o.pid));
  return open ? { continue: false, reason: 'open', pid: open.pid } : { continue: true, id: list[0].id };
}

// Probe output → which conversations are open, keyed by id. `procs` rows may be the wrapper
// process (the desktop app's launcher), so a session also belongs to its parent's row.
function annotate(convos, opens, procs) {
  const byId = new Map();
  for (const o of opens) byId.set(o.sessionId, o);
  const rowOf = o => procs.find(p => String(p.pid) === String(o.pid) || String(p.pid) === String(o.ppid));
  return convos.map(c => {
    const o = byId.get(c.id);
    if (!o) return c;
    const row = rowOf(o);
    return { ...c, open: { pid: String(o.pid), desktop: !!o.desktop, rowPid: row ? String(row.pid) : '' } };
  });
}

module.exports = { projectDir, isDesktopArgs, openSessions, conversations, continuePlan, annotate };
