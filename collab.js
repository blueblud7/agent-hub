// Agent Hub — collaboration rooms
//
// A room is a shared transcript plus a set of participants (Claude Code, Codex, Ollama models,
// local or over SSH). Every participant is driven headless through one interface, speak(),
// and an orchestrator decides who talks next:
//
//   roundtable : everyone answers → reads the others, critiques & revises (N rounds) → synthesizer merges
//   build      : planner → builder (edits the workspace) → reviewer (APPROVED / CHANGES REQUESTED) loop
//   chat       : group chat; the user (or an agent) @mentions who should answer next
//   talk       : free talk; each speaker ends with NEXT: @Name (or NEXT: END) and the room runs on its own
//
// Only the builder may edit files, and only when the room allows edits. Everyone else is read-only.
const { spawn, execFile } = require('child_process');
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');

const Talk = require('./lib/talk');
const EMBED = /embed|bge-|minilm/i;
const MAX_TRANSCRIPT = 14000;

module.exports = function createCollab({ send, notify, shell, ctl, sshF = [], rpath, dataDir, detectOs = async () => 'posix' }) {
  const rooms = new Map();         // id -> room
  const tunnels = new Map();       // ssh alias -> { proc, base }
  const bins = {};                 // resolved local binaries

  // ---------- helpers ----------
  function which(name) {
    if (bins[name]) return Promise.resolve(bins[name]);
    return new Promise(res => execFile(shell, ['-l', '-c', `command -v ${name}`], { timeout: 8000 }, (e, out) => {
      const p = String(out || '').trim().split('\n').filter(l => l.startsWith('/')).pop();
      res((bins[name] = p || name));
    }));
  }
  const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  function waitPort(port, ms) {
    const end = Date.now() + ms;
    return new Promise((res, rej) => (function tryOnce() {
      const c = net.connect(port, '127.0.0.1', () => { c.destroy(); res(); });
      c.on('error', () => Date.now() > end ? rej(new Error('tunnel did not come up')) : setTimeout(tryOnce, 250));
    })());
  }
  const b64 = s => Buffer.from(s).toString('base64');
  const validHost = h => /^[A-Za-z0-9_][A-Za-z0-9_.@:%\[\]-]*$/.test(String(h || ''));
  const sshArgs = host => { if (!validHost(host)) throw new Error(`invalid ssh host: ${host}`); return ['-o', 'BatchMode=yes', ...ctl, '--', host]; };
  const sq = s => `'${String(s).replace(/'/g, `'\\''`)}'`;

  // ---------- Ollama ----------
  // One tunnel per host. Concurrent callers share the in-flight promise; a tunnel that fails to come
  // up or exits later is killed and forgotten, so the next call starts a fresh one.
  function ollamaBase(where) {
    if (!where || where === 'local') return Promise.resolve('http://127.0.0.1:11434');
    if (tunnels.has(where)) return tunnels.get(where).ready;
    const entry = {};
    entry.ready = (async () => {
      const port = await freePort();
      entry.proc = spawn('ssh', [...sshF, '-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-L', `${port}:127.0.0.1:11434`, '--', where], { stdio: 'ignore' });
      entry.proc.on('exit', () => { if (tunnels.get(where) === entry) tunnels.delete(where); });
      try { await waitPort(port, 8000); }
      catch (e) { try { entry.proc.kill(); } catch {} tunnels.delete(where); throw e; }
      return `http://127.0.0.1:${port}`;
    })();
    tunnels.set(where, entry);
    return entry.ready;
  }

  async function ollamaModels(where) {
    try {
      const base = await ollamaBase(where);
      const r = await fetch(base + '/api/tags', { signal: AbortSignal.timeout(5000) });
      const j = await r.json();
      const models = (j.models || []).filter(m => !EMBED.test(m.name) && !/bert/.test(m.details?.family || '')).map(m => ({ name: m.name, size: m.size, cloud: /:cloud$|-cloud$/.test(m.name) }));
      return { ok: true, models };
    } catch (e) {
      return { ok: false, error: /ECONNREFUSED|fetch failed|did not come up/i.test(String(e.message || e)) ? 'not-running' : String(e.message || e) };
    }
  }

  async function startOllama(where) {
    if (!where || where === 'local') {
      const bin = await which('ollama');
      spawn(bin, ['serve'], { detached: true, stdio: 'ignore' }).unref();
    } else {
      await new Promise(res => execFile('ssh', [...sshArgs(where), `${rpath}; nohup ollama serve >/tmp/ollama-serve.log 2>&1 &`], { timeout: 10000 }, res));
    }
    for (let i = 0; i < 20; i++) { const r = await ollamaModels(where); if (r.ok) return r; await new Promise(r => setTimeout(r, 500)); }
    return ollamaModels(where);
  }

  // ---------- adapters: each returns { text, cost } ----------
  async function askOllama(p, system, prompt, h) {
    const base = await ollamaBase(p.host);
    // start local Ollama if needed (remote ones are started by the user from the UI)
    if (!p.host && !(await ollamaModels('local')).ok) {
      const s = await startOllama('local');
      if (!s.ok) throw new Error('Ollama is not running on this Mac and could not be started');
    }
    const ac = new AbortController();
    h.abort = () => ac.abort();
    const r = await fetch(base + '/api/chat', {
      method: 'POST', signal: ac.signal,
      body: JSON.stringify({ model: p.model, stream: true, options: { num_ctx: 8192 }, keep_alive: '2m', messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
    });
    if (!r.ok) throw new Error(`ollama ${r.status}: ${(await r.text()).slice(0, 200)}`);
    let text = '', buf = '';
    for await (const chunk of r.body) {
      buf += Buffer.from(chunk).toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const j = JSON.parse(line);
        if (j.error) throw new Error(j.error);
        if (j.message?.content) { text += j.message.content; h.delta(text); }
      }
    }
    return { text: text.replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim(), cost: 0 };
  }

  function runProc(cmd, args, opts, stdin, h, onLine) {
    return new Promise((res, rej) => {
      const proc = spawn(cmd, args, { ...opts, stdio: ['pipe', 'pipe', 'pipe'] });
      h.abort = () => { try { proc.kill('SIGTERM'); } catch {} };
      let out = '', err = '', buf = '';
      proc.stdout.on('data', d => {
        const s = d.toString(); out += s;
        if (!onLine) return;
        buf += s; let i;
        while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) onLine(l); }
      });
      proc.stderr.on('data', d => (err += d.toString()));
      proc.on('error', rej);
      proc.on('close', code => { if (buf.trim() && onLine) onLine(buf); res({ code, out, err }); });
      proc.stdin.end(stdin);
    });
  }

  async function askClaude(p, system, prompt, h, room) {
    const write = p.role === 'builder' && room.allowEdits;
    // the builder may edit files and run test runners only (other shell commands stay blocked)
    const TEST_CMDS = ['pytest', 'python -m pytest', 'python3 -m pytest', 'npm test', 'npm run test', 'npx vitest', 'npx jest', 'go test', 'cargo test'];
    const tools = write ? ['Read', 'Edit', 'Write', 'Glob', 'Grep', ...TEST_CMDS.map(c => `Bash(${c}:*)`)].join(' ') : 'Read Glob Grep';
    const flags = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', write ? 'acceptEdits' : 'default', '--allowedTools', tools];
    if (p.model) flags.push('--model', p.model);
    let text = '', final = null, cost = 0;
    const onLine = l => {
      let j; try { j = JSON.parse(l); } catch { return; }
      if (j.type === 'assistant') for (const c of j.message?.content || []) {
        if (c.type === 'text') { text += (text ? '\n' : '') + c.text; h.delta(text); }
        if (c.type === 'tool_use') h.tool(`${c.name} ${String(c.input?.file_path || c.input?.pattern || c.input?.path || '').split('/').slice(-2).join('/')}`.trim());
      }
      if (j.type === 'result') { final = j.result; cost = j.total_cost_usd || 0; if (j.is_error) h.error = j.result || j.subtype; }
    };
    let r;
    if (p.host) {
      const cmd = `${rpath}; cd ${p.cwd ? sq(p.cwd) : '~'} 2>/dev/null; claude ${flags.map(sq).join(' ')} --append-system-prompt "$(echo ${b64(system)} | base64 -d)"`;
      r = await runProc('ssh', [...sshArgs(p.host), cmd], {}, prompt, h, onLine);
    } else {
      r = await runProc(await which('claude'), [...flags, '--append-system-prompt', system], { cwd: room.cwd || os.homedir() }, prompt, h, onLine);
    }
    if (h.error) throw new Error(h.error);
    if (final == null && !text) throw new Error((r.err || r.out || `exit ${r.code}`).trim().split('\n').slice(-3).join(' ').slice(0, 300));
    return { text: (final ?? text).trim(), cost };
  }

  async function askCodex(p, system, prompt, h, room) {
    const write = p.role === 'builder' && room.allowEdits;
    const full = `${system}\n\n---\n\n${prompt}`;
    let r, text;
    if (p.host) {
      const cmd = `${rpath}; cd ${p.cwd ? sq(p.cwd) : '~'} 2>/dev/null; f=$(mktemp); codex exec --skip-git-repo-check -s ${write ? 'workspace-write' : 'read-only'} -o "$f" - >/dev/null 2>"$f.err"; cat "$f"; [ -s "$f" ] || tail -3 "$f.err" >&2; rm -f "$f" "$f.err"`;
      r = await runProc('ssh', [...sshArgs(p.host), cmd], {}, full, h);
      text = r.out;
    } else {
      const outFile = path.join(os.tmpdir(), `agenthub-codex-${process.pid}-${Date.now()}.txt`);
      r = await runProc(await which('codex'), ['exec', '--skip-git-repo-check', '-C', room.cwd || os.homedir(), '-s', write ? 'workspace-write' : 'read-only', '-o', outFile, '-'], {}, full, h);
      try { text = fs.readFileSync(outFile, 'utf8'); fs.unlinkSync(outFile); } catch { text = ''; }
    }
    if (!text.trim()) throw new Error((r.err || `codex exit ${r.code}`).trim().split('\n').slice(-3).join(' ').slice(0, 300));
    return { text: text.trim(), cost: 0 };
  }

  async function askAgy(p, system, prompt, h, room) {
    const write = p.role === 'builder' && room.allowEdits;
    const full = `${system}\n\n---\n\n${prompt}`;
    const flags = ['--output-format', 'json', '--mode', write ? 'accept-edits' : 'plan'];
    if (p.model) flags.push('--model', p.model);
    let r;
    if (p.host) {
      const cmd = `${rpath}; cd ${p.cwd ? sq(p.cwd) : '~'} 2>/dev/null; agy ${flags.map(sq).join(' ')} -p "$(echo ${b64(full)} | base64 -d)"`;
      r = await runProc('ssh', [...sshArgs(p.host), cmd], {}, '', h);
    } else {
      r = await runProc(await which('agy'), [...flags, '-p', full], { cwd: room.cwd || os.homedir() }, '', h);
    }
    let j = null;
    try { j = JSON.parse(r.out.trim().split('\n').filter(l => l.trim().startsWith('{')).pop()); } catch {}
    if (!j || j.status !== 'SUCCESS') throw new Error((j?.error || j?.status || r.err || r.out || `agy exit ${r.code}`).toString().trim().split('\n').slice(-3).join(' ').slice(0, 300));
    return { text: String(j.response || '').trim(), cost: 0 };
  }

  // Cursor Agent CLI (cursor-agent -p). Read-only roles run in "ask" mode; only a builder that may edit
  // gets the agent mode, with command approval forced inside Cursor's sandbox.
  async function askCursor(p, system, prompt, h, room) {
    const write = p.role === 'builder' && room.allowEdits;
    const full = `${system}\n\n---\n\n${prompt}`;
    const flags = ['--output-format', 'json', '--trust', ...(write ? ['--force', '--sandbox', 'enabled'] : ['--mode', 'ask'])];
    if (p.model) flags.push('--model', p.model);
    let r;
    if (p.host) {
      const cmd = `${rpath}; cd ${p.cwd ? sq(p.cwd) : '~'} 2>/dev/null; cursor-agent ${flags.map(sq).join(' ')} -p "$(echo ${b64(full)} | base64 -d)"`;
      r = await runProc('ssh', [...sshArgs(p.host), cmd], {}, '', h);
    } else {
      r = await runProc(await which('cursor-agent'), [...flags, '-p', full], { cwd: room.cwd || os.homedir() }, '', h);
    }
    let j = null;
    try { j = JSON.parse(r.out.trim().split('\n').filter(l => l.trim().startsWith('{')).pop()); } catch {}
    if (!j || j.is_error || j.subtype !== 'success') throw new Error((j?.result || j?.error || r.err || r.out || `cursor-agent exit ${r.code}`).toString().trim().split('\n').slice(-3).join(' ').slice(0, 300));
    return { text: String(j.result || '').trim(), cost: 0 };
  }

  const ADAPTERS = { ollama: askOllama, claude: askClaude, codex: askCodex, agy: askAgy, cursor: askCursor };

  // ---------- room state ----------
  const roomFile = id => path.join(dataDir, 'rooms', `${id}.json`);
  function save(room) {
    fs.mkdirSync(path.dirname(roomFile(room.id)), { recursive: true });
    const { ctl: _c, ...plain } = room;
    fs.writeFileSync(roomFile(room.id), JSON.stringify(plain));
  }
  function load(id) { try { return JSON.parse(fs.readFileSync(roomFile(id), 'utf8')); } catch { return null; } }

  function getRoom(cfg) {
    let room = rooms.get(cfg.id);
    if (!room) {
      const saved = load(cfg.id);
      room = { ...cfg, messages: saved?.messages || [], status: 'idle', cost: saved?.cost || 0, ctl: null };
      rooms.set(cfg.id, room);
    }
    Object.assign(room, { verify: cfg.verify || '', name: cfg.name, mode: cfg.mode, task: cfg.task, cwd: cfg.cwd ? cfg.cwd.replace(/^~(?=\/|$)/, os.homedir()) : '', rounds: cfg.rounds, allowEdits: cfg.allowEdits, interject: cfg.interject !== false, participants: cfg.participants });
    return room;
  }

  let seq = 0;
  const emitMsg = (room, msg) => send('room:msg', { id: room.id, msg });
  function addMsg(room, msg) {
    const m = { id: `${Date.now().toString(36)}${(seq++).toString(36)}`, ts: Date.now(), tools: [], ...msg };
    room.messages.push(m); emitMsg(room, m);
    return m;
  }
  function setStatus(room, status, detail = '') {
    room.status = status;
    send('room:status', { id: room.id, status, detail, cost: room.cost });
    if (status === 'done') notify(room.id, `🤝 ${room.name}`, detail || 'Finished');
    if (status === 'error') notify(room.id, `⚠️ ${room.name}`, detail);
  }

  const who = p => `${p.name}${p.role && p.role !== 'member' ? ` (${p.role})` : ''}`;
  function transcript(room, { exclude, max = MAX_TRANSCRIPT } = {}) {
    let out = '';
    for (let i = room.messages.length - 1; i >= 0; i--) {
      const m = room.messages[i];
      if (m.status === 'error' || m.kind === 'note' || m.id === exclude || !m.text) continue;
      const line = `[${m.from}${m.role && m.role !== 'member' && m.role !== 'user' ? ` · ${m.role}` : ''}]\n${m.text}\n\n`;
      if (out.length + line.length > max) { out = '[…earlier messages omitted…]\n\n' + out; break; }
      out = line + out;
    }
    return out.trim();
  }

  const ROLE_TEXT = {
    debater: 'Give your own well-reasoned answer. In later rounds, read the others critically: point out mistakes, keep what is right, and improve your answer.',
    synthesizer: 'You also write the final synthesis when the discussion ends.',
    planner: 'Turn the task into a short, concrete, numbered plan the builder can follow. Do not write the code yourself.',
    builder: 'Implement the plan by editing files in the workspace. Keep changes minimal. Finish with a short summary of what you changed (file by file).',
    reviewer: 'Review the builder’s work against the task and plan. Your first line must be exactly "APPROVED" or "CHANGES REQUESTED". Then give concise, specific feedback.',
    member: 'Contribute where you add value. You may hand off by writing @Name of another participant.',
    voice: 'This is a free conversation between the agents: build on what the others said, bring your own ideas, and disagree when you do. Speak only for yourself.',
  };
  function systemPrompt(room, p) {
    const roster = room.participants.map(x => `- ${who(x)}: ${x.kind}${x.model ? ' ' + x.model : ''}${x.host ? ' @' + x.host : ''}`).join('\n');
    return [
      `You are "${p.name}", one of several AI agents collaborating in a room called "${room.name}", coordinated by Agent Hub.`,
      `Participants:\n${roster}`,
      `Your role: ${p.role || 'member'}. ${ROLE_TEXT[p.role] || ROLE_TEXT.member}${p.synth ? ' ' + ROLE_TEXT.synthesizer : ''}`,
      p.persona ? `Your character in this room: ${String(p.persona).slice(0, 400)}. Stay in it.` : '',
      room.cwd && !p.host ? `Shared workspace folder: ${room.cwd}` : '',
      'Be concise and concrete. Answer in the same language as the task.',
    ].filter(Boolean).join('\n\n');
  }

  async function speak(room, p, prompt, { clean } = {}) {
    if (room.ctl?.stopped) throw new Error('stopped');
    const msg = addMsg(room, { from: p.name, pid: p.id, role: p.role, kind: 'agent', status: 'streaming', text: '' });
    let last = 0;
    const h = {
      delta: t => { msg.text = t; const now = Date.now(); if (now - last > 120) { last = now; emitMsg(room, msg); } },
      tool: t => { msg.tools.push(t); emitMsg(room, msg); },
    };
    room.ctl.active.add(h);
    try {
      const ask = ADAPTERS[p.kind];
      if (!ask) throw new Error(`no headless adapter for ${p.kind}`);
      if (p.host && p.kind !== 'ollama' && await detectOs(p.host) === 'windows') throw new Error('Windows servers can join rooms only with Ollama for now');
      const r = await ask(p, systemPrompt(room, p), prompt, h, room);
      Object.assign(msg, { text: clean ? clean(r.text, msg) : r.text, cost: r.cost, status: 'done' });
      room.cost += r.cost || 0;
      return r.text;
    } catch (e) {
      Object.assign(msg, { status: 'error', text: msg.text || '', error: room.ctl?.stopped ? 'stopped' : String(e.message || e) });
      throw e;
    } finally {
      room.ctl.active.delete(h);
      emitMsg(room, msg); save(room);
      send('room:status', { id: room.id, status: room.status, cost: room.cost });
    }
  }

  // Ask several participants in parallel; failures don't stop the others.
  async function all(room, list, promptFor) {
    const out = await Promise.allSettled(list.map(p => speak(room, p, promptFor(p))));
    return list.map((p, i) => ({ p, text: out[i].status === 'fulfilled' ? out[i].value : null }));
  }

  // ---------- workspace snapshot (so text-only reviewers can see what changed) ----------
  function snapshot(dir) {
    const map = new Map();
    if (!dir || !fs.existsSync(dir)) return map;
    (function walk(d, depth) {
      if (depth > 6 || map.size > 3000) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (/^(\.git|node_modules|\.venv|venv|dist|build|__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.next|\.cache)$/.test(e.name)) continue;
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f, depth + 1);
        else if (e.isFile()) { const st = fs.statSync(f); map.set(f, `${st.mtimeMs}:${st.size}`); }
      }
    })(dir, 0);
    return map;
  }
  function changedFiles(dir, before) {
    const after = snapshot(dir);
    const changed = [...after.keys()].filter(f => before.get(f) !== after.get(f));
    let out = '', budget = 9000;
    for (const f of changed.slice(0, 15)) {
      let body = ''; try { body = fs.readFileSync(f, 'utf8'); } catch {}
      if (/\u0000/.test(body)) body = '(binary)';
      const piece = `--- ${path.relative(dir, f)} ---\n${body.slice(0, Math.max(400, Math.floor(budget / Math.max(1, changed.length))))}\n`;
      budget -= piece.length; out += piece;
      if (budget <= 0) break;
    }
    return { list: changed.map(f => path.relative(dir, f)), text: out };
  }

  function verifyRun(room) {
    return new Promise(res => {
      const proc = spawn(shell, ['-l', '-c', room.verify], { cwd: room.cwd || os.homedir() });
      let out = '';
      const add = d => { out = (out + d).slice(-65536); };   // keep only the tail of noisy output
      const t = setTimeout(() => { try { proc.kill(); } catch {} add('\n[timed out after 180s]'); }, 180000);
      const handle = { abort: () => { try { proc.kill(); } catch {} } };
      room.ctl.active.add(handle);
      proc.stdout.on('data', add); proc.stderr.on('data', add);
      proc.on('close', code => {
        clearTimeout(t); room.ctl.active.delete(handle);
        res({ ok: code === 0, code, out: out.trim().split('\n').slice(-40).join('\n').slice(-3500) });
      });
    });
  }

  // ---------- orchestrators ----------
  async function roundtable(room) {
    const ps = room.participants;
    const R = Math.max(1, Math.min(4, Number(room.rounds) || 2));
    let answers = await all(room, ps, () => `TASK:\n${room.task}\n\nGive your independent answer.`);
    for (let r = 2; r <= R; r++) {
      const prev = answers;
      answers = await all(room, ps, p => {
        const mine = prev.find(a => a.p.id === p.id)?.text || '(you had no answer)';
        const others = prev.filter(a => a.p.id !== p.id && a.text).map(a => `[${who(a.p)}]\n${a.text}`).join('\n\n');
        return `TASK:\n${room.task}\n\nRound ${r} of ${R}. The other participants answered:\n\n${others || '(nobody else answered)'}\n\nYour previous answer:\n${mine}\n\nBriefly critique the others (what is wrong or missing, what you agree with), then give your improved answer.`;
      });
      answers = answers.map(a => a.text ? a : prev.find(x => x.p.id === a.p.id));
    }
    const synth = ps.find(p => p.synth) || ps[0];
    const text = await speak(room, synth, `TASK:\n${room.task}\n\nDiscussion so far:\n\n${transcript(room)}\n\nWrite the final answer for the user: merge the best points, resolve disagreements, and briefly note any that remain.`);
    return text;
  }

  async function build(room) {
    const ps = room.participants;
    const planner = ps.find(p => p.role === 'planner');
    const builder = ps.find(p => p.role === 'builder');
    const reviewers = ps.filter(p => p.role === 'reviewer');
    if (!builder) throw new Error('Build mode needs a builder (Claude Code or Codex)');
    const N = Math.max(1, Math.min(5, Number(room.rounds) || 3));
    const plan = planner ? await speak(room, planner, `TASK:\n${room.task}\n\nWrite the plan.`) : room.task;
    let feedback = '';
    for (let i = 1; i <= N; i++) {
      const before = snapshot(room.cwd);
      const summary = await speak(room, builder, `TASK:\n${room.task}\n\nPLAN:\n${plan}\n\n${feedback ? `REVIEW FEEDBACK TO ADDRESS (iteration ${i}):\n${feedback}\n\n` : ''}${room.allowEdits ? 'Make the changes in the workspace now.' : 'Edits are disabled for this room: describe exactly what you would change (diffs).'}`);
      const ch = changedFiles(room.cwd, before);
      if (ch.list.length) addMsg(room, { from: 'Agent Hub', kind: 'note', status: 'done', text: `Changed files: ${ch.list.join(', ')}` });
      // verify command: an objective result, run by Agent Hub itself
      let check = null;
      if (room.verify) {
        check = await verifyRun(room);
        addMsg(room, { from: 'Agent Hub', kind: 'check', status: 'done', ok: check.ok, text: `${check.ok ? '✅' : '❌'} $ ${room.verify}  (exit ${check.code})\n${check.out}` });
        save(room);
      }
      if (!reviewers.length) {
        if (!check || check.ok) return summary;
        feedback = `The verify command failed:\n${check.out}`;
        if (i === N) return `⏹ Stopped after ${N} iterations; the verify command still fails.\n\n${check.out}`;
        continue;
      }
      const checkText = check ? `VERIFY COMMAND (run by Agent Hub): $ ${room.verify}\nexit code ${check.code} — ${check.ok ? 'PASSED' : 'FAILED'}\n${check.out}\n\n` : '';
      const reviews = await all(room, reviewers, () => `TASK:\n${room.task}\n\nPLAN:\n${plan}\n\nBUILDER SUMMARY:\n${summary}\n\n${checkText}${ch.text ? `CHANGED FILES (current content):\n${ch.text}` : '(no file changes detected)'}\n\nReview it now.${check && !check.ok ? ' The verify command FAILED, so you must request changes.' : ''}`);
      const failed = reviews.filter(r => !r.text);
      if (failed.length) throw new Error(`review failed for ${failed.map(r => r.p.name).join(', ')}, so nothing was approved`);
      const answered = reviews;
      const blocking = answered.filter(r => !/^\s*\**\s*APPROVED/i.test(r.text));
      if (check && !check.ok) blocking.push({ p: { name: 'Agent Hub' }, text: `The verify command failed (exit ${check.code}):\n${check.out}` });
      if (!blocking.length) return `✅ Approved after ${i} iteration${i > 1 ? 's' : ''}.\n\n${summary}`;
      feedback = blocking.map(r => `[${r.p.name}]\n${r.text}`).join('\n\n');
      if (i === N) return `⏹ Stopped after ${N} iterations without full approval. Open feedback:\n\n${feedback}`;
    }
  }

  async function chat(room, userText) {
    const ps = room.participants;
    // names may contain @ or . (e.g. agy@devbox): match longest names first and blank them out so shorter names don't match inside
    const mentions = t => {
      let s = String(t).toLowerCase();
      const found = [];
      for (const p of [...ps].sort((a, b) => b.name.length - a.name.length)) {
        const key = '@' + p.name.toLowerCase();
        const i = s.indexOf(key);
        if (i >= 0) { found.push([i, p]); s = s.slice(0, i) + ' '.repeat(key.length) + s.slice(i + key.length); }
      }
      return found.sort((a, b) => a[0] - b[0]).map(x => x[1]);
    };
    let queue = mentions(userText);
    if (!queue.length) queue = [...ps];
    let hops = 0, last = '';
    while (queue.length && hops < 8) {
      const p = queue.shift(); hops++;
      last = await speak(room, p, `Conversation so far:\n\n${transcript(room)}\n\nReply as ${p.name}. If someone else should continue, mention them with @Name.`);
      for (const m of mentions(last)) if (m.id !== p.id && !queue.includes(m)) queue.push(m);
    }
    return last;
  }

  // A listener is asked whether something cannot wait. Nothing is shown unless it speaks up.
  async function interjection(room, p, prompt) {
    if (room.ctl?.stopped) return null;
    const h = { delta() {}, tool() {} };
    room.ctl.active.add(h);
    try {
      const r = await ADAPTERS[p.kind](p, systemPrompt(room, p), prompt, h, room);
      room.cost += r.cost || 0;
      return Talk.parseInterjection(r.text);
    } catch { return null; } finally { room.ctl.active.delete(h); }
  }

  // Free talk: the agents run the conversation themselves. Each turn ends with "NEXT: @Name" (who
  // continues) or "NEXT: END". It stops at the turn limit, or when two speakers in a row say END.
  async function talk(room) {
    const ps = room.participants;
    const N = Math.max(2, Math.min(40, Number(room.rounds) || 12));
    const lastUser = [...room.messages].reverse().find(m => m.kind === 'user');
    let p = ps.find(x => new RegExp('@' + x.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])', 'i').test(lastUser?.text || '')) || ps[0];
    let endVotes = 0, failures = 0, turns = 0, why = `the limit of ${N} turns`, pressed = false;
    const needEnd = Math.min(2, ps.length);
    while (turns < N) {
      turns++;
      let parsed = null;
      const others = ps.filter(x => x.id !== p.id).map(x => '@' + x.name).join(', ');
      const prompt = `SETUP / TOPIC:\n${room.task}\n\nConversation so far:\n\n${transcript(room, { max: 40000 }) || '(nothing yet — you open)'}\n\n`
        + `Turn ${turns} of at most ${N}. Continue as ${p.name}: add the next piece (a few paragraphs at most), move things forward, do not repeat or summarize what is already there.`
        + ` Messages from "You" are the user steering the conversation: follow them.`
        + (pressed ? ' Others interjected right after the last turn (see the end of the conversation). Deal with that first: make the fix or revision they asked for, or say briefly why not, then continue.' : '')
        + `${turns >= N - 1 ? ' The turn limit is close: bring it to a close.' : ''}`
        + `\n\nEnd with one last line, exactly "NEXT: @Name" to choose who continues (${others || 'nobody else'}), or "NEXT: END" if it is complete${endVotes ? ' (the previous speaker proposed to end; agree only if you do)' : ''}.`;
      try {
        await speak(room, p, prompt, { clean: (text, msg) => { parsed = Talk.parseNext(text, ps, p); if (parsed.end) msg.next = 'END'; else if (parsed.next) msg.next = parsed.next.name; return parsed.text || text; } });
        failures = 0;
      } catch (e) {
        if (room.ctl.stopped) throw e;
        if (++failures >= ps.length) throw new Error(`every participant failed in a row (last: ${String(e.message || e).slice(0, 120)})`);
      }
      // The others were listening: anyone with something that cannot wait (a mistake, an objection, a
      // change they want) speaks up now, and whoever they address answers before the talk moves on.
      let target = null; pressed = false;
      if (room.interject && parsed && !parsed.end && ps.length > 1 && turns < N && !room.ctl.stopped) {
        send('room:status', { id: room.id, status: room.status, detail: 'the others are reading…', cost: room.cost });
        const said = (await Promise.all(ps.filter(x => x.id !== p.id).map(async o => ({ o, text: await interjection(room, o,
          `SETUP / TOPIC:\n${room.task}\n\nConversation so far:\n\n${transcript(room, { max: 40000 })}\n\n`
          + `${p.name} just spoke and you were listening. Is there something that cannot wait: a mistake to correct, an objection, or a concrete change you want ${p.name} or someone else to make?`
          + ` If so, interject now in at most four sentences, starting with @Name of who should act. If not, reply with exactly PASS.`
          + ` Do not interject to agree, praise, or to continue the piece yourself: your own turn will come.`) })))).filter(x => x.text);
        if (room.ctl.stopped) throw new Error('stopped');
        for (const x of said) addMsg(room, { from: x.o.name, pid: x.o.id, role: x.o.role, kind: 'agent', status: 'done', text: x.text, interject: true });
        if (said.length) { pressed = true; target = Talk.addressed(said[0].text, ps, said[0].o) || p; save(room); }
      }
      if (parsed?.end) { if (++endVotes >= needEnd) { why = 'the agents agreed it was complete'; break; } } else endVotes = 0;
      p = target || (parsed && !parsed.end && parsed.next) || Talk.after(ps, p);
    }
    let saved = '';
    if (room.cwd && fs.existsSync(room.cwd)) {
      try { const f = path.join(room.cwd, Talk.fileName(room.name)); fs.writeFileSync(f, Talk.toMarkdown(room)); saved = f; } catch {}
    }
    const note = `Ended after ${turns} turn${turns > 1 ? 's' : ''}: ${why}.${saved ? ` Saved to ${path.basename(saved)}.` : ''} Run again to continue, or write a message to steer it.`;
    addMsg(room, { from: 'Agent Hub', kind: 'note', status: 'done', text: note });
    return note;
  }

  // ---------- public API ----------
  async function run(cfg, userText) {
    const room = getRoom(cfg);
    if (room.status === 'running') {
      if (userText) addMsg(room, { from: 'You', role: 'user', kind: 'user', status: 'done', text: userText });
      return;
    }
    room.ctl = { stopped: false, active: new Set() };
    let finish; room.running = new Promise(r => (finish = r));
    setStatus(room, 'running');
    try {
      let final;
      if (room.mode === 'chat') {
        const text = userText || room.task;
        addMsg(room, { from: 'You', role: 'user', kind: 'user', status: 'done', text });
        final = await chat(room, text);
      } else if (room.mode === 'talk') {
        // the transcript carries the conversation, so running again simply continues it
        if (userText) addMsg(room, { from: 'You', role: 'user', kind: 'user', status: 'done', text: userText });
        else if (!room.messages.some(m => m.kind === 'agent')) addMsg(room, { from: 'You', role: 'user', kind: 'user', status: 'done', text: room.task });
        final = await talk(room);
      } else {
        if (userText) addMsg(room, { from: 'You', role: 'user', kind: 'user', status: 'done', text: userText });
        else addMsg(room, { from: 'You', role: 'user', kind: 'user', status: 'done', text: room.task });
        if (userText) room.task = `${room.task}\n\nUser follow-up: ${userText}`;
        final = room.mode === 'build' ? await build(room) : await roundtable(room);
      }
      room.final = final;
      setStatus(room, 'done', String(final || '').split('\n').find(l => l.trim())?.slice(0, 140) || 'Finished');
    } catch (e) {
      if (room.ctl.stopped) setStatus(room, 'stopped');
      else setStatus(room, 'error', String(e.message || e).slice(0, 200));
    } finally {
      save(room);
      finish();
    }
  }

  function stop(id) {
    const room = rooms.get(id);
    if (!room?.ctl) return;
    room.ctl.stopped = true;
    for (const h of room.ctl.active) try { h.abort?.(); } catch {}
  }

  // The room's tile was closed: stop its run and drop it from memory (the saved transcript stays on disk).
  async function release(id) {
    const room = rooms.get(id);
    if (!room) return true;
    stop(id);
    await room.running;
    if (rooms.get(id) === room) rooms.delete(id);
    return true;
  }

  function history(cfg) {
    const room = getRoom(cfg);
    return { messages: room.messages, status: room.status, cost: room.cost };
  }

  // Stop the current run and wait for it to unwind before wiping, so it cannot write stale
  // messages or status into the cleared room.
  async function clear(cfg) {
    const room = getRoom(cfg);
    stop(cfg.id);
    await room.running;
    room.messages = []; room.cost = 0; room.status = 'idle';
    save(room);
    send('room:status', { id: room.id, status: 'idle', cost: 0 });
    return true;
  }

  function dispose() {
    for (const id of rooms.keys()) stop(id);
    for (const t of tunnels.values()) try { t.proc?.kill(); } catch {}
  }

  return { run, stop, release, history, clear, ollamaModels, startOllama, dispose };
};
