// Agent Hub — main process
// Runs local/SSH terminals (pty) and tracks their state through Claude Code hooks plus output heuristics.
const { app, BrowserWindow, ipcMain, Notification, Menu, shell, nativeTheme, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const net = require('net');
const pty = require('node-pty');
const endPty = require('./lib/endpty');
const createCollab = require('./collab');
const createUsage = require('./usage');
const createUpdater = require('./updater');
const createMobile = require('./mobile');

const HOOK_PORT = Number(process.env.AGENT_HUB_PORT || 47777);
const SHELL = process.env.SHELL || '/bin/zsh';

let win = null;
const ptys = new Map();   // id -> pty
const meta = new Map();   // id -> { state, lastOut, lastIn, workStart, buf, hookSeen }

// ---------- saved session list ----------
const storeFile = () => path.join(app.getPath('userData'), 'sessions.json');
function loadSessions() {
  try { return JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { return []; }
}
function saveSessions(list) {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  // keep the previous list whenever it shrinks, so removed sessions can be brought back
  try { const prev = loadSessions(); if (prev.length > list.length) fs.writeFileSync(storeFile().replace(/\.json$/, '.prev.json'), JSON.stringify(prev, null, 2)); } catch {}
  fs.writeFileSync(storeFile(), JSON.stringify(list, null, 2));
}

// ---------- ~/.ssh/config hosts ----------
// [{ alias, hostname, user }] — like ssh, the first block for an alias wins
const SshConfig = require('./lib/sshconfig');
const Files = require('./lib/files');
const WinSsh = require('./lib/winssh');
const Agents = require('./lib/agents');
const GitFlow = require('./lib/gitflow');
const ClaudeSessions = require('./lib/claude-sessions');
// AGENT_HUB_SSH_CONFIG points a test instance at another config file (passed to ssh with -F).
const SSH_CONFIG = process.env.AGENT_HUB_SSH_CONFIG || path.join(os.homedir(), '.ssh', 'config');
const SSH_F = process.env.AGENT_HUB_SSH_CONFIG ? ['-F', SSH_CONFIG] : [];
function sshHosts() {
  try { return SshConfig.parse(fs.readFileSync(SSH_CONFIG, 'utf8'), os.userInfo().username); } catch { return []; }
}

// Add a server: back up the config, then append a Host block (the user saw it in the preview).
function addSshHost(opts) {
  const r = SshConfig.hostBlock(opts, sshHosts());
  if (r.error) return { ok: false, error: r.error };
  fs.mkdirSync(path.dirname(SSH_CONFIG), { recursive: true, mode: 0o700 });
  if (fs.existsSync(SSH_CONFIG)) fs.copyFileSync(SSH_CONFIG, `${SSH_CONFIG}.agenthub-bak`);
  fs.appendFileSync(SSH_CONFIG, r.block, { mode: 0o600 });
  return { ok: true, alias: r.alias, hosts: sshHosts() };
}

// Edit or remove an entry (backup first). `fields` = null removes it.
function changeSshHost(alias, fields) {
  const text = fs.readFileSync(SSH_CONFIG, 'utf8');
  if (fields) {
    // moving to a Tailscale address: the server is the same machine, so keep using the host key recorded for the old address
    const old = sshHosts().find(h => h.alias === alias);
    if (old && SshConfig.isTailscale(fields.hostname) && !SshConfig.isTailscale(old.hostname)) fields = { ...fields, hostKeyAlias: old.hostname };
  }
  const r = fields ? SshConfig.updateHost(text, alias, fields, sshHosts()) : { text: SshConfig.removeHost(text, alias) };
  if (r.error) return { ok: false, error: r.error };
  if (r.text == null) return { ok: false, error: 'not found in your ssh config' };
  fs.copyFileSync(SSH_CONFIG, `${SSH_CONFIG}.agenthub-bak`);
  fs.writeFileSync(SSH_CONFIG, r.text, { mode: 0o600 });
  osCache.delete(alias);
  return { ok: true, alias: r.alias || alias, hosts: sshHosts() };
}

// Can we log in with a key? New servers' host keys are accepted on first use (accept-new).
function testSshHost(alias) {
  return new Promise(res => {
    if (!validHost(alias)) return res({ ok: false, reason: 'other', error: 'invalid host' });
    require('child_process').execFile('ssh', [...SSH_F, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=accept-new', '--', alias, 'echo agent-hub-ok'],
      { timeout: 15000 }, (err, out, errOut) => {
        if (String(out).includes('agent-hub-ok')) return res({ ok: true });
        const msg = String(errOut || err?.message || '').trim().split('\n').pop();
        res({ ok: false, reason: SshConfig.classifyError(errOut || err?.message), error: msg.slice(0, 200) });
      });
  });
}

// ---------- Claude Code hooks (POST state changes to the hub) ----------
// The hook reads its auth header from a 0600 file (`curl -H @file`), so the token never appears in
// argv or the environment, where other users on a shared server could see it with `ps`.
function hookCmd(ev) {
  const port = `\${AGENT_HUB_PORT:-${HOOK_PORT}}`;
  return `curl -s -m 2 -X POST -H @"$HOME/.agent-hub/hook-${port}" --data-binary @- "http://127.0.0.1:${port}/hook?sid=\${AGENT_HUB_SESSION}&ev=${ev}" >/dev/null 2>&1 || true`;
}

// ---------- hook auth token ----------
// One random token per profile, kept across restarts so tmux sessions that outlive the app keep working.
const crypto = require('crypto');
let TOKEN = '';
function loadToken() {
  const f = path.join(app.getPath('userData'), 'hook-token');
  try { TOKEN = fs.readFileSync(f, 'utf8').trim(); } catch {}
  if (!/^[a-f0-9]{64}$/.test(TOKEN)) {
    TOKEN = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, TOKEN, { mode: 0o600 });
  }
  const dir = path.join(os.homedir(), '.agent-hub');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, `hook-${HOOK_PORT}`), headerLine(), { mode: 0o600 });
}
// Each place gets its own token derived from the profile secret: "local", or the ssh host alias.
// A token only authenticates hooks for sessions running in that place, so an account on one
// server cannot forge events for sessions elsewhere.
const scopedToken = scope => crypto.createHmac('sha256', TOKEN).update(String(scope)).digest('hex');
const headerLine = (scope = 'local') => `X-Hub-Token: ${scopedToken(scope)}\n`;
function tokenOk(got, scope) {
  const a = Buffer.from(String(got || '')), b = Buffer.from(scopedToken(scope));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// Copy the header file to a server over stdin (never on the command line). Key auth only; if it
// fails the session still works, it just falls back to screen heuristics.
// ---------- server OS ----------
// Windows OpenSSH announces itself in the banner ("SSH-2.0-OpenSSH_for_Windows_9.5"), which the
// server sends before any login, so we can tell without a key. `ssh -G` resolves the alias.
const osCache = new Map();
function detectOs(alias) {
  if (osCache.has(alias)) return osCache.get(alias);
  const job = new Promise(res => {
    if (!validHost(alias)) return res('posix');
    require('child_process').execFile('ssh', [...SSH_F, '-G', '--', alias], { timeout: 5000 }, (err, out) => {
      const cfg = Object.fromEntries(String(out || '').split('\n').map(l => l.trim().split(/\s+/)).filter(x => x.length >= 2).map(([k, ...v]) => [k, v.join(' ')]));
      const sock = net.connect({ host: cfg.hostname || alias, port: Number(cfg.port) || 22, timeout: 4000 });
      let buf = '';
      const done = v => { try { sock.destroy(); } catch {} res(v); };
      sock.on('data', d => { buf += d; if (buf.includes('\n')) done(WinSsh.isWindowsBanner(buf.split('\n')[0]) ? 'windows' : 'posix'); });
      sock.on('timeout', () => done('posix'));
      sock.on('error', () => done('posix'));
    });
  });
  osCache.set(alias, job);
  job.then(v => { if (v === 'posix') setTimeout(() => osCache.delete(alias), 10 * 60 * 1000); });
  return job;
}

// Run a non-interactive script on a server: `sh -s` on Unix, a PowerShell stdin loader on Windows.
function remoteScript(host, os, script, { timeout = 15000 } = {}) {
  return new Promise(resolve => {
    const { spawn } = require('child_process');
    const p = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', ...CTL, '--', host, os === 'windows' ? WinSsh.stdinLoader() : 'sh -s'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { try { p.kill(); } catch {} }, timeout);
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(t); resolve({ code: -1, out, err: String(e.message) }); });
    p.on('close', code => { clearTimeout(t); resolve({ code, out: out.replace(/\r/g, ''), err }); });
    p.stdin.end(script);
  });
}

async function installRemoteHeader(host) {
  if (!validHost(host)) return false;
  if (await detectOs(host) === 'windows') {
    const r = await remoteScript(host, 'windows', WinSsh.setupScript({ port: HOOK_PORT, header: headerLine(host), hooksJson: JSON.stringify(hookSettings) }));
    return r.code === 0 && r.out.includes('ok');
  }
  return new Promise(res => {
    const { spawn } = require('child_process');
    const p = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', ...CTL, '--', host,
      `umask 077; mkdir -p ~/.agent-hub && cat > ~/.agent-hub/hook-${HOOK_PORT}`], { stdio: ['pipe', 'ignore', 'ignore'] });
    const t = setTimeout(() => { try { p.kill(); } catch {} res(false); }, 10000);
    p.on('close', code => { clearTimeout(t); res(code === 0); });
    p.on('error', () => { clearTimeout(t); res(false); });
    p.stdin.end(headerLine(host));
  });
}
const hookSettings = {
  hooks: Object.fromEntries(['Notification', 'Stop', 'UserPromptSubmit', 'PreToolUse'].map(ev => [
    ev, [{ hooks: [{ type: 'command', command: hookCmd(ev) }] }],
  ])),
};
const hookB64 = Buffer.from(JSON.stringify(hookSettings)).toString('base64');
function hooksFile() {
  const f = path.join(app.getPath('userData'), 'claude-hooks.json');
  if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== JSON.stringify(hookSettings, null, 2)) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(hookSettings, null, 2));
  }
  return f;
}

// Claude Code keeps one folder of conversations per working directory (path with non-alphanumerics → "-").
// Continue the last one only when no other program (another terminal, the Claude desktop app) has it open:
// two processes appending to one conversation can interleave.
const pidAlive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function claudeContinuePlan(cwd) {
  try {
    const real = fs.realpathSync(path.resolve(cwd || os.homedir()));
    return ClaudeSessions.continuePlan(os.homedir(), real, pidAlive);
  } catch { return { continue: false, reason: 'none' }; }
}
function agentCommand(s, remote) {
  switch (s.agent) {
    case 'claude': {
      let resume = /^[0-9a-f-]{36}$/i.test(s.resume || '') ? ` --resume ${s.resume}` : '';
      let note = '';
      if (!resume && !remote && s.continueLast) {
        const plan = claudeContinuePlan(s.cwd);
        if (plan.continue) resume = ` --resume ${plan.id}`;
        else if (plan.reason === 'open') note = `echo ${sq('Agent Hub: the last conversation in this folder is open in another program, so this is a new one.')}; sleep 2; `;   // Claude takes over the screen, so leave the line up briefly
      }
      // remote: pass the settings as base64 to avoid nested quoting and copying a file to the server
      return remote
        ? `claude${resume} --settings "$(echo ${hookB64} | base64 -d)"`
        : `${note}claude${resume} --settings ${sq(hooksFile())}`;
    }
    case 'codex': return 'codex';
    case 'agy': return 'agy';
    case 'ollama': return `ollama run ${String(s.model || 'llama3.2').replace(/[^\w.:\/-]/g, '')}`;
    case 'custom': return s.command || '';
    default: return Agents.get(s.agent)?.run || '';   // gemini, opencode, cursor-agent, muse…
  }
}

function slug(s) { return (s.name || s.id).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || s.id; }
const safeName = n => String(n).replace(/[^\w.@:-]/g, '');
// POSIX single-quote a value for a shell. Everything user- or server-supplied goes through this.
const sq = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
// "~/x" must stay expandable, so quote only the part after "~/"
const sqPath = p => /^~(\/|$)/.test(p) ? `"$HOME"${p.length > 1 ? sq(p.slice(1)) : ''}` : sq(p);
// ssh destinations from ~/.ssh/config or user input; refuse anything that could be read as an option
const validHost = h => /^[A-Za-z0-9_][A-Za-z0-9_.@:%\[\]-]*$/.test(String(h || ''));

// Connection sharing: authenticate once, later sessions and scans to the same host connect instantly
const CTL_PATH = 'ControlPath=~/.ssh/agenthub-%C';
const CTL = [...SSH_F, '-o', 'ControlMaster=auto', '-o', CTL_PATH, '-o', 'ControlPersist=10m'];
// Non-interactive remote shells often miss ~/.local/bin etc. in PATH
const RPATH = 'export PATH=$HOME/.local/bin:$HOME/.opencode/bin:$HOME/.npm-global/bin:$HOME/bin:/usr/local/bin:$PATH';

// Remote: ssh -t with a reverse forward (-R) so hooks on the server reach the hub on this machine.
// The remote command is built with sq()/sqPath() and then quoted once more for the local shell,
// so folder names, session names or tmux names can never break out of either shell.
// A session on this machine. With tmux it outlives the app and reopening reattaches, like a server session.
function localLine(s) {
  if (s.attach) return `tmux attach -t ${sq(safeName(s.attach))}`;
  const agent = agentCommand(s, false);
  if (!s.tmux) return agent;
  // a running tmux server does not inherit the client env, so export inside; -i keeps .zshrc wrappers
  const inner = `export AGENT_HUB_SESSION=${sq(s.id)} AGENT_HUB_PORT=${HOOK_PORT}; ${agent ? agent + '; ' : ''}exec ${SHELL} -l -i`;
  const name = sq(s.tmuxName ? safeName(s.tmuxName) : 'hub-' + slug(s));
  return `if command -v tmux >/dev/null 2>&1; then tmux new -A -s ${name} ${sq(`${SHELL} -l -i -c ${sq(inner)}`)}; else ${agent || ':'}; fi`;
}
function sshLine(s, os = 'posix') {
  if (!validHost(s.host)) throw new Error(`invalid ssh host: ${s.host}`);
  if (os === 'windows') {
    // PowerShell, no tmux (Windows has none): the session ends when the connection does.
    const remote = WinSsh.psInteractive(WinSsh.sessionScript({ id: s.id, port: HOOK_PORT, cwd: s.cwd, agent: s.agent, model: s.model, command: s.command, resume: s.resume, run: Agents.get(s.agent)?.run }));
    const opts = ['-t', '-o', 'ServerAliveInterval=30', ...CTL, '-R', `${HOOK_PORT}:127.0.0.1:${HOOK_PORT}`].join(' ');
    return `ssh ${opts} -- ${sq(s.host)} ${sq(remote)}`;
  }
  const env = `export AGENT_HUB_SESSION=${sq(s.id)} AGENT_HUB_PORT=${HOOK_PORT}`;
  // A folder that does not exist yet is created (you typed it to work there). If that fails, say so
  // and wait a moment so the message is seen before tmux or the agent takes over the screen.
  const q = s.cwd ? sqPath(s.cwd) : '';
  const cd = s.cwd ? `[ -d ${q} ] || mkdir -p -- ${q} 2>/dev/null; cd -- ${q} 2>/dev/null || { echo ${sq('Agent Hub: cannot open or create the folder ' + s.cwd + ' (starting in the home folder)')}; sleep 3; }; ` : '';
  let remote;
  if (s.attach) {
    // attach to a tmux session that already runs on the server
    remote = `${RPATH}; tmux attach -t ${sq(safeName(s.attach))}`;
  } else {
    const agent = agentCommand(s, true);
    const run = `${agent ? agent + '; ' : ''}exec $SHELL -l`;
    if (s.tmux) {
      // a running tmux server does not inherit the client env, so export again inside
      const inner = `${env}; ${RPATH}; ${run}`;
      // servers without tmux: just run it
      remote = `${env}; ${RPATH}; ${cd}if command -v tmux >/dev/null 2>&1; then tmux new -A -s ${sq(s.tmuxName ? safeName(s.tmuxName) : 'hub-' + slug(s))} ${sq(inner)}; else ${run}; fi`;
    } else {
      remote = `${env}; ${RPATH}; ${cd}${run}`;
    }
  }
  const opts = ['-t', '-o', 'ServerAliveInterval=30', ...CTL, '-R', `${HOOK_PORT}:127.0.0.1:${HOOK_PORT}`].join(' ');
  return `ssh ${opts} -- ${sq(s.host)} ${sq(remote)}`;
}

// ---------- server discovery: tmux sessions + running agents ----------
const LOCAL = 'local';   // pseudo-host for "This Mac" in discovery
const PROBE = String.raw`
export PATH=$HOME/.local/bin:$HOME/.npm-global/bin:/usr/local/bin:$PATH
echo "@INFO|$(id -un)|$(hostname)|$(command -v tmux)|$(command -v claude)|$(command -v codex)|$(command -v agy)|$(command -v curl)|$(command -v ollama)"
for c in gemini opencode cursor-agent muse; do command -v $c >/dev/null 2>&1 && echo "@HAS|$c"; done
command -v tailscale >/dev/null 2>&1 && echo "@TS|$(tailscale ip -4 2>/dev/null | head -1)"
command -v ollama >/dev/null && echo "@OL|$(ollama list 2>/dev/null | awk 'NR>1{print $1}' | grep -viE 'embed|bge-|minilm' | tr '\n' ',')"
tmux ls -F '@S|#{session_name}|#{session_attached}|#{pane_current_command}|#{pane_current_path}|#{session_activity}' 2>/dev/null
pids=$(pgrep -u "$(id -u)" -f '(^|/)(claude|codex|agy)( |$)' 2>/dev/null)
for p in $pids; do
  args=$(ps -o args= -p $p 2>/dev/null) || continue
  case "$args" in *app-server*|*claude_gateway*|"sh -c"*|*pgrep*|tmux*) continue;; esac
  pp=$(ps -o ppid= -p $p | tr -d ' ')
  case " $(echo $pids) " in *" $pp "*) continue;; esac
  tty=$(ps -o tty= -p $p | tr -d ' '); et=$(ps -o etime= -p $p | tr -d ' ')
  cwd=$(readlink /proc/$p/cwd 2>/dev/null)
  [ -z "$cwd" ] && cwd=$(lsof -a -p $p -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)   # macOS has no /proc
  intmux=0
  if [ -r /proc/$p/environ ]; then tr '\0' '\n' < /proc/$p/environ 2>/dev/null | grep -q '^TMUX=' && intmux=1
  else ps eww -o command= -p $p 2>/dev/null | grep -q ' TMUX=' && intmux=1; fi
  echo "@P|$p|$tty|$et|$intmux|$cwd|$args"
done
command -v python3 >/dev/null 2>&1 && python3 - <<'PYEOF' 2>/dev/null
# Recent Claude conversations for each folder a claude process runs in (title from the file head).
import os, re, json, glob, subprocess
cwds = set()
# ~/.claude/sessions/<pid>.json says which conversation each running claude has open
for f in glob.glob(os.path.expanduser('~/.claude/sessions/[0-9]*.json')):
    try:
        d = json.load(open(f)); pid = int(d['pid']); sid = str(d.get('sessionId', ''))
        if not re.match(r'^[0-9a-f-]{36}$', sid): continue
        os.kill(pid, 0)
        ps = subprocess.check_output(['ps', '-o', 'ppid=,args=', '-p', str(pid)]).decode(errors='ignore').strip().split(None, 1)
        if len(ps) < 2 or 'claude' not in ps[1]: continue
        if d.get('cwd'): cwds.add(d['cwd'])
        print('@O|%d|%s|%s|%s' % (pid, ps[0], sid, ps[1].replace('|', '/')[:300]))
    except Exception: pass
for d in glob.glob('/proc/[0-9]*'):
    try:
        if os.stat(d).st_uid != os.getuid(): continue
        argv = open(d + '/cmdline', 'rb').read().split(b'\0')
        if not argv or os.path.basename(argv[0].decode(errors='ignore')) != 'claude': continue
        cwds.add(os.readlink(d + '/cwd'))
    except Exception: pass
for cwd in sorted(cwds):
    pdir = os.path.expanduser('~/.claude/projects/' + re.sub(r'[^A-Za-z0-9-]', '-', cwd))
    files = sorted(glob.glob(pdir + '/*.jsonl'), key=os.path.getmtime, reverse=True)[:6]
    for f in files:
        title = ''
        try:
            with open(f, 'rb') as fh:
                for raw in fh.read(65536).split(b'\n')[:200]:
                    try: o = json.loads(raw)
                    except Exception: continue
                    if o.get('type') == 'custom-title': title = o.get('customTitle') or title; break
                    if o.get('type') == 'ai-title' and not title: title = o.get('aiTitle') or ''
                    if o.get('type') == 'user' and not title:
                        c = o.get('message', {}).get('content')
                        if isinstance(c, list): c = ' '.join(x.get('text', '') for x in c if isinstance(x, dict))
                        if isinstance(c, str) and not c.startswith('<'): title = c
        except Exception: pass
        title = ' '.join(str(title).split())[:80].replace('|', '/')
        print('@R|%s|%s|%d|%s' % (cwd, os.path.basename(f)[:-6], os.path.getmtime(f), title))
PYEOF
`;

function localScript(script, { timeout = 15000 } = {}) {
  return new Promise(resolve => {
    const p = require('child_process').spawn('sh', ['-s'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { try { p.kill(); } catch {} }, timeout);
    p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(t); resolve({ code: -1, out, err: String(e.message) }); });
    p.on('close', code => { clearTimeout(t); resolve({ code, out, err }); });
    p.stdin.end(script);
  });
}
async function probeAlias(alias) {
  const os = alias === LOCAL ? 'posix' : await detectOs(alias);
  // also look for plug-in agents' programs (names are validated to plain program names)
  const probe = PROBE.replace('gemini opencode cursor-agent muse', ['gemini', 'opencode', 'cursor-agent', 'muse', ...Agents.plugins().map(a => a.bin)].join(' '));
  const res = alias === LOCAL ? await localScript(probe) : await remoteScript(alias, os, os === 'windows' ? WinSsh.probeScript() : probe);
  const out = res.out;
  const r = { alias, os, ok: res.code === 0 || out.includes('@INFO'), error: '', tmux: [], procs: [] };
  if (!r.ok) r.error = (res.err.trim().split('\n').pop() || `exit ${res.code}`).slice(0, 160);
  for (const line of out.split('\n')) {
    const f = line.split('|');
    if (f[0] === '@INFO') Object.assign(r, { user: f[1], host: f[2], hasTmux: !!f[3], has: { claude: !!f[4], codex: !!f[5], agy: !!f[6], ollama: !!f[8] }, hasCurl: !!f[7], ollamaModels: [] });
    if (f[0] === '@OL') r.ollamaModels = (f[1] || '').split(',').filter(Boolean);
    if (f[0] === '@TS' && SshConfig.isTailscale(f[1])) r.tailscale = f[1];
    if (f[0] === '@HAS' && r.has) { const a = Agents.LIST.find(x => x.bin === f[1]); if (a) r.has[a.id] = true; }
    if (f[0] === '@R') (r.convos ||= []).push({ cwd: f[1], id: f[2], mtime: Number(f[3]) * 1000, title: f.slice(4).join('|') });
    if (f[0] === '@S') r.tmux.push({ name: f[1], attached: Number(f[2]), cmd: f[3], cwd: f[4], activity: Number(f[5]) });
    if (f[0] === '@P') { const args = f.slice(6).join('|'); r.procs.push({ pid: f[1], tty: f[2], etime: f[3], inTmux: f[4] === '1', cwd: f[5], args, desktop: ClaudeSessions.isDesktopArgs(args) }); }
    if (f[0] === '@O') (r.opens ||= []).push({ pid: f[1], ppid: f[2], sessionId: f[3], desktop: ClaudeSessions.isDesktopArgs(f.slice(4).join('|')) });
  }
  // mark conversations that a running process has open ("in use"), and whether that is the desktop app
  if (r.convos) r.convos = ClaudeSessions.annotate(r.convos, r.opens || [], r.procs);
  delete r.opens;
  return r;
}

// ---------- state ----------
function setState(id, state, detail = '') {
  const m = meta.get(id);
  if (!m || m.state === state) return;
  const prev = m.state;
  m.state = state;
  if (state === 'working') m.workStart = Date.now();
  win?.webContents.send('status', { id, state, detail });
  updateBadge();

  const s = loadSessions().find(x => x.id === id);
  const name = s?.name || id;
  const longWork = prev === 'working' && Date.now() - (m.workStart || 0) > 6000;
  if (state === 'waiting') notify(id, L('🟡 {n}: needs input', { n: name }), L(detail) || L('Waiting for your approval or answer'));
  else if (state === 'idle' && longWork) notify(id, L('✅ {n}: done', { n: name }), L(detail) || L('Check the result'));
}

// Notification text (language comes from the renderer; English by default)
let LANG = 'en';
const KO = {
  '🟡 {n}: needs input': '🟡 {n}: 입력 대기', 'Waiting for your approval or answer': '승인이나 답변을 기다리고 있어요',
  '✅ {n}: done': '✅ {n}: 작업 끝', 'Check the result': '결과를 확인하세요', 'Response finished': '응답 완료',
  'Prompt / confirmation detected': '권한/확인 프롬프트 감지',
  '⚠️ Login expired — run /login': '⚠️ 로그인 만료 — /login 필요', '⚠️ Out of credits / usage limit': '⚠️ 크레딧/사용 한도 초과', '⚠️ API key error': '⚠️ API 키 오류',
};
function L(s, vars) {
  if (!s) return s;
  let r = s;
  if (LANG === 'ko') {
    const pm = /^(.*) — permission request$/.exec(s);
    r = pm ? `${pm[1]} — 권한 요청` : (KO[s] || s);
  }
  if (vars) for (const k in vars) r = r.split('{' + k + '}').join(vars[k]);
  return r;
}
ipcMain.on('notify', (_e, { id, title, body }) => notify(id, String(title).slice(0, 120), String(body).slice(0, 240)));
ipcMain.on('lang', (_e, l) => { LANG = l === 'ko' ? 'ko' : 'en'; });

// ---------- rooms ----------
let collab = null;
ipcMain.handle('room:run', (_e, { cfg, text }) => { collab.run(cfg, text); return true; });
ipcMain.handle('room:stop', (_e, id) => { collab.stop(id); return true; });
ipcMain.handle('room:release', (_e, id) => collab.release(id));
ipcMain.handle('room:history', (_e, cfg) => collab.history(cfg));
ipcMain.handle('room:clear', (_e, cfg) => collab.clear(cfg));
ipcMain.handle('ollama:models', (_e, where) => collab.ollamaModels(where));
ipcMain.handle('ollama:start', (_e, where) => collab.startOllama(where));
let usage = null;

// ---------- self-update (git installs) ----------
let updater = null, lastUpdate = null, installed = null;
async function checkForUpdate() {
  // An update that is installed but not yet running stays "ready" until the next launch.
  lastUpdate = installed ? { state: 'ready', ...installed } : await updater.check();
  win?.webContents.send('update:status', lastUpdate);
  return lastUpdate;
}
function restartApp() {
  // Local ptys end with the app; server sessions keep running in tmux and reattach after the restart.
  for (const id of [...ptys.keys()]) stopPty(id);
  collab?.dispose();
  app.relaunch();
  app.exit(0);
}
ipcMain.handle('update:check', () => checkForUpdate());
ipcMain.handle('update:last', () => lastUpdate);
// Install now, keep running: the new code is used the next time Agent Hub starts.
ipcMain.handle('update:install', async () => {
  win?.webContents.send('update:status', { state: 'updating' });
  const r = await updater.apply();
  if (!r.ok) { lastUpdate = { ...(lastUpdate || {}), state: 'failed', error: r.error }; win?.webContents.send('update:status', lastUpdate); return r; }
  installed = { from: r.from, to: r.to };
  lastUpdate = { state: 'ready', ...installed };
  win?.webContents.send('update:status', lastUpdate);
  return r;
});
ipcMain.handle('update:restart', () => { setTimeout(restartApp, 300); return true; });

// ---------- about / menu ----------
const PKG = require('./package.json');
const REPO = 'https://github.com/blueblud7/agent-hub';
const LINKS = {
  github: REPO,
  tutorial: `${REPO}/blob/main/docs/TUTORIAL.ko.md`,
  issues: `${REPO}/issues`,
  releases: `${REPO}/releases`,
  license: `${REPO}/blob/main/LICENSE`,
};
function commitOf() {
  try { return require('child_process').execFileSync('git', ['-C', __dirname, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', timeout: 3000 }).trim(); } catch { return ''; }
}
ipcMain.handle('app:about', () => ({ packaged: app.isPackaged, name: PKG.productName, version: PKG.version, commit: commitOf(), electron: process.versions.electron, node: process.versions.node, links: LINKS }));
// only our own links leave the app
ipcMain.on('open:link', (_e, key) => {
  if (key === 'release') { const u = lastUpdate?.url; if (/^https:\/\/github\.com\/blueblud7\/agent-hub\/releases\/tag\/[\w.%-]+$/.test(u || '')) shell.openExternal(u); return; }
  if (LINKS[key]) shell.openExternal(LINKS[key]);
});

function buildMenu() {
  const send = ch => () => { win?.show(); win?.webContents.send(ch); };
  const template = [
    ...(process.platform === 'darwin' ? [{
      label: PKG.productName,
      submenu: [
        { label: `About ${PKG.productName}`, click: send('show:about') },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('show:settings') },
        { label: 'Check for Updates…', click: () => { win?.show(); checkForUpdate(); } },
        { type: 'separator' }, { role: 'services' }, { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
      ],
    }] : []),
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/', click: send('show:shortcuts') },
        { label: 'Tutorial (한국어)', click: () => shell.openExternal(LINKS.tutorial) },
        { type: 'separator' },
        { label: 'GitHub', click: () => shell.openExternal(LINKS.github) },
        { label: 'Release Notes', click: () => shell.openExternal(LINKS.releases) },
        { label: 'Report an Issue', click: () => shell.openExternal(LINKS.issues) },
        ...(process.platform === 'darwin' ? [] : [{ type: 'separator' }, { label: `About ${PKG.productName}`, click: send('show:about') }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
ipcMain.handle('usage:probe', (_e, targets) => Promise.all(targets.map(async tg =>
  tg.host && await detectOs(tg.host) === 'windows'
    ? { key: `${tg.kind}@${tg.host}`, kind: tg.kind, host: tg.host, ok: false, error: 'not supported on Windows servers yet' }
    : usage.probe(tg))));

function notify(id, title, body) {
  if (!Notification.isSupported() || !getSettings().notifications) return;
  if (win?.isFocused() && win?.webContents && meta.get(id)?.focused) return;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => { win?.show(); win?.focus(); win?.webContents.send('focus-session', id); });
  n.show();
}

function updateBadge() {
  const waiting = [...meta.values()].filter(m => m.state === 'waiting').length;
  if (process.platform === 'darwin') app.dock?.setBadge(waiting ? String(waiting) : '');
}

const Screen = require('./lib/screen');

// Output heuristic: output flowing → working; once it stops, screen patterns → waiting, else idle
setInterval(() => {
  const now = Date.now();
  for (const [id, m] of meta) {
    if (!ptys.has(id)) continue;
    const quiet = now - m.lastOut;
    if (m.state !== 'working' && m.state !== 'idle') continue;
    // check the screen once each time output goes quiet
    if (quiet > 900 && m.checkedAt !== m.lastOut) {
      m.checkedAt = m.lastOut;
      const d = Screen.detect(m.buf);
      if (d?.kind === 'attention') { setState(id, 'waiting', d.label); continue; }
      if (d?.kind === 'waiting') { setState(id, 'waiting', m.lastTool && m.hookWorking ? `${m.lastTool} — permission request` : 'Prompt / confirmation detected'); continue; }
    }
    // agents keep drawing (spinners) while busy, so a long-silent screen is idle even if a hook said 'working'
    if (m.state === 'working' && quiet > (m.hookWorking ? 15000 : 5000)) { m.hookWorking = false; setState(id, 'idle'); }
  }
}, 500).unref?.();   // don't keep a test process alive

// ---------- hook server ----------
function startHookServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/hook') {
      const sm = meta.get(url.searchParams.get('sid'));
      if (!sm || !tokenOk(req.headers['x-hub-token'], sm.scope)) { res.statusCode = 403; res.end(); req.resume(); return; }
      let body = '';
      req.on('data', c => (body += c));
      req.on('end', () => {
        res.end('ok');
        const id = url.searchParams.get('sid');
        const ev = url.searchParams.get('ev');
        const m = meta.get(id);
        if (!m) return;
        let payload = {};
        try { payload = JSON.parse(body); } catch {}
        m.hookSeen = true;
        if (process.env.AGENT_HUB_DEBUG) console.log('[hook]', ev, Object.keys(payload).join(','), JSON.stringify(payload).slice(0, 300));
        win?.webContents.send('hook', { id, ev });
        if (ev === 'Notification') { m.hookWorking = false; setState(id, 'waiting', payload.message || ''); }
        else if (ev === 'Stop') { m.hookWorking = false; m.buf = ''; setState(id, 'idle', 'Response finished'); }   // an answered prompt left in the buffer must not read as a new one
        else {
          m.hookWorking = true;
          if (ev === 'PreToolUse') {
            const ti = payload.tool_input || {};
            const arg = ti.file_path || ti.command || ti.url || ti.pattern || ti.description || '';
            m.lastTool = `${payload.tool_name || 'tool'}${arg ? ' · ' + String(arg).split('/').slice(-2).join('/').slice(0, 60) : ''}`;
          }
          setState(id, 'working');
        }
      });
    } else { res.statusCode = 404; res.end(); }
  });
  server.on('error', e => console.error('[hook server]', e.message));
  server.listen(HOOK_PORT, '127.0.0.1');
}

// ---------- pty ----------
const startGen = new Map();   // id -> generation; a newer start/stop cancels a start that is still awaiting
async function startPty(s, cols, rows) {
  stopPty(s.id);
  const gen = startGen.get(s.id);
  let remoteOs = 'posix';
  if (s.kind === 'ssh') {
    remoteOs = await detectOs(s.host);
    await installRemoteHeader(s.host);
    if (startGen.get(s.id) !== gen) return;   // stopped or restarted while we were connecting
  }
  const cwd = s.kind === 'local' && s.cwd ? s.cwd.replace(/^~/, os.homedir()) : os.homedir();
  if (s.kind === 'local' && s.cwd && !fs.existsSync(cwd)) { try { fs.mkdirSync(cwd, { recursive: true }); } catch {} }   // a new folder is created
  // Run the command with -c instead of typing it: typed input is cut at macOS's 1024-byte canonical
  // limit. Drop into a shell afterwards. (-i keeps .zshrc functions such as claude/codex wrappers.)
  let line;
  try { line = s.kind === 'ssh' ? sshLine(s, remoteOs) : localLine(s); }
  catch (e) { win?.webContents.send('status', { id: s.id, state: 'exited', detail: String(e.message || e) }); return; }
  const args = line ? ['-l', '-i', '-c', `${line}; exec ${SHELL} -l -i`] : ['-l', '-i'];
  const p = pty.spawn(SHELL, args, {
    name: 'xterm-256color', cols: cols || 100, rows: rows || 30,
    cwd: fs.existsSync(cwd) ? cwd : os.homedir(),
    env: { ...process.env, ...(process.env.LANG || process.env.LC_ALL || process.env.LC_CTYPE ? {} : { LANG: 'en_US.UTF-8' }), AGENT_HUB_SESSION: s.id, AGENT_HUB_PORT: String(HOOK_PORT), TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });
  ptys.set(s.id, p);
  const m = { state: 'starting', lastOut: Date.now(), lastIn: 0, workStart: 0, buf: '', hookSeen: false, focused: false, scope: s.kind === 'ssh' ? s.host : 'local' };
  meta.set(s.id, m);
  win?.webContents.send('status', { id: s.id, state: 'starting' });

  p.onData(data => {
    win?.webContents.send('pty:data', { id: s.id, data });
    const now = Date.now();
    m.lastOut = now;
    m.buf = (m.buf + data).slice(-6000);
    const isEcho = now - m.lastIn < 150 && data.length < 64;
    // 'waiting' is cleared only by input or a hook, never by redraws.
    // Sessions with hooks get 'working' from hooks/input only.
    const sticky = m.state === 'waiting' || m.state === 'starting' || m.hookSeen;
    if (!isEcho && !sticky && m.state !== 'working' && data.length > 8) setState(s.id, 'working');
  });
  p.onExit(({ exitCode }) => {
    if (ptys.get(s.id) !== p) return;
    ptys.delete(s.id);
    setState(s.id, 'exited', `exit ${exitCode}`);
    win?.webContents.send('pty:exit', { id: s.id, exitCode });
  });

  setTimeout(() => { if (m.state === 'starting') setState(s.id, 'working'); }, 300);
}

function stopPty(id) {
  startGen.set(id, (startGen.get(id) || 0) + 1);
  const p = ptys.get(id);
  if (p) { ptys.delete(id); endPty(p); }
  meta.delete(id);
}

// ---------- IPC ----------
// ---------- settings ----------
const SETTING_DEFAULTS = { fontSize: 12.5, notifications: true, tmuxDefault: true, worktreeDefault: false, autoUpdateCheck: true, autoStart: true, resumeLocal: true, appearance: 'system' };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = null;
function getSettings() {
  if (!settings) { settings = { ...SETTING_DEFAULTS }; try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch {} }
  return settings;
}
// 'system' follows macOS; the page reads it through prefers-color-scheme.
function applyAppearance(v) {
  nativeTheme.themeSource = ['light', 'dark'].includes(v) ? v : 'system';
  if (win && !win.isDestroyed()) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#0f131a' : '#f3f4f6');
}
ipcMain.handle('settings:set', (_e, { key, value }) => {
  if (!(key in SETTING_DEFAULTS) || typeof value !== typeof SETTING_DEFAULTS[key]) return false;
  if (key === 'appearance') { if (!['system', 'light', 'dark'].includes(value)) return false; applyAppearance(value); }
  getSettings()[key] = value;
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  return true;
});
// ---------- files: browse and preview a session's folder (read-only; this Mac or over SSH) ----------
const previewDir = () => path.join(app.getPath('temp'), 'agent-hub-preview');
const clearPreviews = () => { try { fs.rmSync(previewDir(), { recursive: true, force: true }); } catch {} };
app.on('will-quit', clearPreviews);
const filesWhere = async w => {
  if (!w || w.kind !== 'ssh') return { local: true };
  if (!validHost(w.host)) return { error: 'invalid host' };
  if (await detectOs(w.host) === 'windows') return { error: 'Files are not available on Windows servers yet' };
  return { host: w.host };
};
ipcMain.handle('files:list', async (_e, { where, dir }) => {
  const w = await filesWhere(where);
  if (w.error) return { ok: false, error: w.error };
  if (w.host) { const r = await remoteScript(w.host, 'posix', Files.listScript(dir)); return r.out.includes('@') ? Files.parseList(r.out) : { ok: false, error: (r.err.trim().split('\n').pop() || 'Connection failed').slice(0, 160) }; }
  try {
    const abs = fs.realpathSync(path.resolve(String(dir || '~').replace(/^~(?=\/|$)/, os.homedir())));
    const all = fs.readdirSync(abs, { withFileTypes: true });
    const entries = all.slice(0, Files.LIST_LIMIT).map(d => {
      let isDir = d.isDirectory();
      if (d.isSymbolicLink()) { try { isDir = fs.statSync(path.join(abs, d.name)).isDirectory(); } catch {} }
      return { name: d.name, dir: isDir };
    });
    return { ok: true, dir: abs, entries: Files.sort(entries), more: all.length > Files.LIST_LIMIT };
  } catch (e) { return { ok: false, error: e.code === 'ENOENT' ? 'No such folder' : String(e.message || e).slice(0, 160) }; }
});
// Create one new folder inside a folder the user is looking at (the folder picker's "New folder").
// Copy buttons go through the system clipboard directly (works even when the page is not focused).
ipcMain.on('clipboard:write', (_e, text) => clipboard.writeText(String(text ?? '').slice(0, 2000000)));
ipcMain.handle('files:mkdir', async (_e, { where, dir, name }) => {
  const w = await filesWhere(where);
  if (w.error) return { ok: false, error: w.error };
  name = String(name || '').trim();
  if (!name || name === '.' || name === '..' || name.length > 200 || /[\/\0\r\n]/.test(name)) return { ok: false, error: 'That folder name does not work' };
  const target = Files.join(String(dir), name);
  if (w.host) {
    const r = await remoteScript(w.host, 'posix', `mkdir -- ${Files.sq(target)} 2>&1 && echo "@OK"\n`);
    return r.out.includes('@OK') ? { ok: true, dir: target } : { ok: false, error: (r.out + r.err).trim().split('\n').pop().replace(/^mkdir: /, '').slice(0, 160) || 'Could not create the folder' };
  }
  try { fs.mkdirSync(target); return { ok: true, dir: target }; }
  catch (e) { return { ok: false, error: e.code === 'EEXIST' ? 'A file or folder with that name already exists' : String(e.message || e).slice(0, 160) }; }
});
ipcMain.handle('files:read', async (_e, { where, file }) => {
  const w = await filesWhere(where);
  if (w.error) return { ok: false, error: w.error };
  const name = path.basename(String(file)), limit = Files.limitFor(name);
  if (w.host) {
    const r = Files.parseRead((await remoteScript(w.host, 'posix', Files.readScript(file, limit), { timeout: 30000 })).out);
    if (!r.ok || r.type === 'dir') return r;
    const buf = Buffer.from(r.b64, 'base64'), out = Files.present(name, buf, r.size);
    if (out.type === 'pdf' || out.html) {   // the viewer needs a file: keep a private copy while the app runs
      clearPreviews();   // only one preview is open at a time
      fs.mkdirSync(previewDir(), { recursive: true, mode: 0o700 });
      const tmp = path.join(previewDir(), `${crypto.randomBytes(8).toString('hex')}.${out.html ? 'html' : 'pdf'}`);
      fs.writeFileSync(tmp, buf, { mode: 0o600 });
      out.url = require('url').pathToFileURL(tmp).href;
    }
    return out;
  }
  try {
    const st = fs.statSync(file);
    if (st.isDirectory()) return { ok: true, type: 'dir' };
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(Math.min(st.size, limit));
    try { fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); }
    const out = Files.present(name, buf, st.size);
    if (out.type === 'pdf' || out.html) out.url = require('url').pathToFileURL(fs.realpathSync(file)).href;   // opened in place, so relative assets load
    return out;
  } catch (e) { return { ok: false, error: 'Cannot read this file' }; }
});

// ---------- plug-in agents: <data folder>/agents/*.json ----------
const agentsDir = () => path.join(app.getPath('userData'), 'agents');
let agentPlugins = null;   // { defs: [raw JSON that registered], errors: [{ file, error }] }
function loadAgentPlugins() {
  agentPlugins = { defs: [], errors: [] };
  let files = [];
  try { files = fs.readdirSync(agentsDir()).filter(f => f.endsWith('.json')).sort(); } catch {}
  for (const f of files.slice(0, 50)) {
    try {
      const def = JSON.parse(fs.readFileSync(path.join(agentsDir(), f), 'utf8'));
      const r = Agents.register(def);
      if (r.error) agentPlugins.errors.push({ file: f, error: r.error }); else agentPlugins.defs.push(def);
    } catch (e) { agentPlugins.errors.push({ file: f, error: 'not valid JSON' }); }
  }
  return agentPlugins;
}
const AGENT_EXAMPLE = { id: 'my-agent', label: 'My Agent', run: 'my-agent', login: 'my-agent login', status: 'my-agent whoami', okPattern: 'logged in', mark: 'MA', color: '#8b5cf6' };
ipcMain.handle('agents:folder', () => {
  fs.mkdirSync(agentsDir(), { recursive: true });
  const sample = path.join(agentsDir(), 'example.json.sample');
  if (!fs.existsSync(sample)) fs.writeFileSync(sample, JSON.stringify(AGENT_EXAMPLE, null, 2) + '\n');
  shell.openPath(agentsDir());
  return agentsDir().replace(os.homedir(), '~');
});
ipcMain.handle('init', () => ({ sessions: loadSessions(), hosts: sshHosts(), port: HOOK_PORT, home: os.homedir(), settings: getSettings(), agentPlugins: agentPlugins || loadAgentPlugins() }));
// Scan every account configured for the same server (HostName) in parallel
// Stop a process the user chose in server discovery (their own account; pid must be numeric).
ipcMain.handle('remote:kill', (_e, { host, pid }) => new Promise(res => {
  if (!/^\d+$/.test(String(pid))) return res(false);
  if (host === LOCAL) {
    try {
      const args = require('child_process').execFileSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8' });
      if (ClaudeSessions.isDesktopArgs(args)) return res(false);      // the desktop app's own session
      process.kill(Number(pid)); return res(true);
    } catch { return res(false); }
  }
  if (!validHost(host)) return res(false);
  detectOs(host).then(os => os === 'windows'
    ? remoteScript(host, 'windows', `Stop-Process -Id ${Number(pid)} -ErrorAction Stop; 'ok'`).then(r => res(r.out.includes('ok')))
    : require('child_process').execFile('ssh', ['-o', 'BatchMode=yes', ...CTL, '--', host, `kill ${pid}`], { timeout: 10000 }, err => res(!err)));
}));
ipcMain.handle('ssh:os', (_e, alias) => detectOs(alias));

// ---------- phone inbox ----------
let mobile = null;
ipcMain.handle('mobile:status', async () => {
  const st = mobile.status();
  const QR = require('qrcode');
  for (const u of st.urls) u.qr = await QR.toDataURL(u.url, { margin: 1, width: 220, color: { dark: '#10141b', light: '#e7eaf0' } });
  return st;
});
ipcMain.handle('mobile:set', (_e, on) => { mobile.set(on); return true; });
ipcMain.handle('mobile:reset', () => { mobile.reset(); return true; });

// ---------- git workflow (local folders) ----------
const expand = p => String(p || '').replace(/^~(?=\/|$)/, os.homedir());
ipcMain.handle('git:info', (_e, cwd) => GitFlow.info(expand(cwd)));
ipcMain.handle('git:worktree', (_e, { cwd, name }) => GitFlow.createWorktree(expand(cwd), name));
ipcMain.handle('git:changes', (_e, { cwd, base }) => GitFlow.changes(expand(cwd), base));
ipcMain.handle('git:commit', (_e, { cwd, message }) => GitFlow.commit(expand(cwd), message));
ipcMain.handle('git:push', (_e, cwd) => GitFlow.push(expand(cwd)));
ipcMain.handle('git:pr', (_e, { cwd, base }) => GitFlow.pullRequest(expand(cwd), base));
// pull-request links only
ipcMain.on('open:pr', (_e, url) => { if (/^https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(String(url))) shell.openExternal(url); });

// ---------- agents & accounts (this machine) ----------
// For each known agent: is it installed, and does its own CLI say it is signed in?
const sh = (cmd, timeout = 20000) => new Promise(res => require('child_process').execFile(SHELL, ['-l', '-c', cmd], { timeout, maxBuffer: 1 << 20 },
  (err, out, errOut) => res({ code: err ? (err.code ?? 1) : 0, out: String(out) + String(errOut) })));
ipcMain.handle('accounts:status', () => Promise.all(Agents.LIST.map(async a => {
  const where = (await sh(`command -v ${a.bin}`, 8000)).out.trim().split('\n').filter(l => l.startsWith('/')).pop() || '';
  const r = { id: a.id, installed: !!where, path: where.replace(os.homedir(), '~'), state: 'unknown' };
  if (!where) return r;
  if (a.id === 'ollama') { r.state = (await collab.ollamaModels('local')).ok ? 'running' : 'stopped'; return r; }
  if (!a.status) return r;
  const s = await sh(`command ${a.status}`);
  r.state = a.ok(s.out) ? 'in' : 'out';
  r.weak = !!a.weak;                       // a credentials file exists; the token may still have expired
  if (a.note) Object.assign(r, a.note(s.out));
  return r;
})));
// Command for a local terminal that installs this Mac's public key on a server (the user types the password there).
ipcMain.handle('ssh:keysetup', async (_e, alias) => {
  if (!validHost(alias)) return null;
  const remoteOs = await detectOs(alias);
  if (remoteOs !== 'windows') return `ls ~/.ssh/id_*.pub >/dev/null 2>&1 || ssh-keygen -t ed25519; ssh-copy-id ${sq(alias)}`;
  const ids = await new Promise(r => require('child_process').execFile('ssh', [...SSH_F, '-G', '--', alias], { timeout: 5000 }, (e, out) =>
    r(String(out || '').split('\n').filter(l => l.startsWith('identityfile ')).map(l => l.slice(13).trim().replace(/^~/, os.homedir())))));
  const pub = [...ids, ...['id_ed25519', 'id_ecdsa', 'id_rsa'].map(n => path.join(os.homedir(), '.ssh', n))].map(f => f + '.pub').find(f => fs.existsSync(f));
  if (!pub) return `ssh-keygen -t ed25519 && echo && echo "Key created. Press 'Set up key login' again."`;
  return `ssh -t ${CTL.join(' ')} -- ${sq(alias)} ${sq(WinSsh.ps(WinSsh.keyInstallScript(fs.readFileSync(pub, 'utf8'))))}`;
});
// Log in once with a password; the connection is kept (ControlPersist) so scans and usage can reuse it.
ipcMain.handle('ssh:passwordlogin', (_e, alias) => validHost(alias)
  ? `ssh -M ${[...SSH_F, '-o', CTL_PATH, '-o', 'ControlPersist=4h'].join(' ')} -- ${sq(alias)} exit && echo && echo "✅ Connected. Agent Hub can use this connection for 4 hours — go back to Discover servers."`
  : null);
ipcMain.handle('ssh:add', (_e, opts) => { try { return addSshHost(opts); } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle('ssh:update', (_e, { alias, fields }) => { try { return changeSshHost(alias, fields); } catch (e) { return { ok: false, error: String(e.message || e) }; } });
// Point every account of one server at its Tailscale address (one backup, all-or-nothing).
ipcMain.handle('ssh:tailscale', (_e, { hostname, ip }) => {
  try {
    if (!SshConfig.isTailscale(ip)) return { ok: false, error: 'not a Tailscale address' };
    const before = fs.readFileSync(SSH_CONFIG, 'utf8');
    const targets = sshHosts().filter(h => h.hostname === hostname);
    for (const h of targets) {
      const r = changeSshHost(h.alias, { alias: h.alias, hostname: ip, user: h.user, port: h.port === 22 ? '' : h.port, identityFile: h.identityFile || '' });
      if (!r.ok) { fs.writeFileSync(SSH_CONFIG, before, { mode: 0o600 }); return r; }
    }
    fs.writeFileSync(`${SSH_CONFIG}.agenthub-bak`, before, { mode: 0o600 });
    return { ok: true, hosts: sshHosts(), changed: targets.map(h => h.alias) };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});
ipcMain.handle('ssh:remove', (_e, alias) => { try { return changeSshHost(alias, null); } catch (e) { return { ok: false, error: String(e.message || e) }; } });
// macOS asks once per app whether it may reach devices on the local network; without it LAN hosts fail with "No route to host".
ipcMain.on('open:localnetwork', () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork'));
ipcMain.handle('ssh:test', (_e, alias) => testSshHost(alias));
ipcMain.handle('ssh:hosts', () => sshHosts());
ipcMain.handle('remote:probe', async (_e, hostname) => {
  if (hostname === LOCAL) return [await probeAlias(LOCAL)];
  const seen = new Set();
  const aliases = sshHosts().filter(h => h.hostname === hostname && !seen.has(h.user) && seen.add(h.user));
  return Promise.all(aliases.map(h => probeAlias(h.alias)));
});
ipcMain.handle('sessions:save', (_e, list) => { saveSessions(list); return true; });
ipcMain.on('pty:start', (_e, { session, cols, rows }) => startPty(session, cols, rows));
ipcMain.on('pty:stop', (_e, id) => { stopPty(id); win?.webContents.send('status', { id, state: 'stopped' }); updateBadge(); });
ipcMain.on('pty:write', (_e, { id, data, broadcast }) => {
  const p = ptys.get(id); if (!p) return;
  if (process.env.AGENT_HUB_DEBUG) console.log('[write]', id, JSON.stringify(data).slice(0, 80), broadcast ? '(paste)' : '');
  const m = meta.get(id);
  if (m) {
    m.lastIn = Date.now();
    if (/[\r\n]/.test(data)) { m.buf = ''; if (m.state === 'waiting' || m.state === 'idle') setState(id, 'working'); }
  }
  if (broadcast) {
    // send as a bracketed paste, then Enter separately, so TUIs reliably submit it
    p.write('\x1b[200~' + data + '\x1b[201~');
    setTimeout(() => p.write('\r'), 120);
  } else p.write(data);
});
ipcMain.on('pty:resize', (_e, { id, cols, rows }) => { try { ptys.get(id)?.resize(cols, rows); } catch {} });
ipcMain.on('focus', (_e, id) => { for (const [k, m] of meta) m.focused = k === id; });
ipcMain.handle('debug:screen', (_e, id) => { const m = meta.get(id); return m && { state: m.state, hookSeen: m.hookSeen, hookWorking: m.hookWorking, clean: Screen.clean(m.buf).slice(-1200) }; });
ipcMain.handle('hook-snippet', () => JSON.stringify(hookSettings, null, 2));

// Embedded pages (web tiles, HTML/PDF previews) never get Node or a preload script.
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (_ev, prefs) => { delete prefs.preload; prefs.nodeIntegration = false; prefs.contextIsolation = true; prefs.sandbox = true; });
});

// ---------- app ----------
function createWindow() {
  applyAppearance(getSettings().appearance);
  win = new BrowserWindow({
    width: 1500, height: 950, minWidth: 900, minHeight: 600,
    title: 'Agent Hub', backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f131a' : '#f3f4f6',
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 16 },
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), webviewTag: true, contextIsolation: true },
  });
  win.loadFile('index.html');
  // The app is one page: nothing may navigate it away (e.g. a link in a previewed Markdown file).
  // Web links open in the default browser instead.
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('closed', () => { win = null; });
}

// Separate profile for tests or a second instance (keeps session lists apart)
// One data folder for every way of running (npm start or the built app), so sessions and settings follow.
app.setPath('userData', process.env.AGENT_HUB_USERDATA || path.join(app.getPath('appData'), 'agent-hub'));

// A built app started from Finder gets a minimal PATH (no Homebrew, no ~/.local/bin), so tools like
// `gh` or `ollama` would not be found. Take PATH from the user's login shell once at startup.
if (app.isPackaged) {
  try {
    // -i as well: many tools add themselves to PATH in ~/.zshrc; take the last line in case rc files print
    const p = require('child_process').execFileSync(SHELL, ['-l', '-i', '-c', 'printf "\\n%s" "$PATH"'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').pop();
    if (p.startsWith('/') && p.includes(':')) process.env.PATH = p;
  } catch {}
}

app.setName('Agent Hub');
// An unexpected error must not take every session down with a crash dialog: note it and carry on.
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, err => {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'error.log'), `${new Date().toISOString()} ${ev}: ${err?.stack || err}\n`); } catch {}
  console.error(ev, err);
});
// One instance per data folder: a second copy could not bind the hook port and would fight over sessions.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
app.whenReady().then(() => {
  buildMenu();
  if (process.platform === 'darwin') app.dock?.setIcon(path.join(__dirname, 'assets', 'icon.png'));
  loadToken();
  hooksFile();   // write it up front so custom commands can pass it to --settings too
  collab = createCollab({
    send: (ch, p) => win?.webContents.send(ch, p),
    notify: (id, title, body) => notify(id, title, body),
    shell: SHELL, ctl: CTL, sshF: SSH_F, rpath: RPATH, dataDir: app.getPath('userData'), detectOs,
  });
  usage = createUsage({ shell: SHELL, ctl: CTL, rpath: RPATH });
  updater = createUpdater({ dir: __dirname, shell: SHELL, version: PKG.version, repo: 'blueblud7/agent-hub' });
  mobile = createMobile({
    port: Number(process.env.AGENT_HUB_MOBILE_PORT || HOOK_PORT + 1), dataDir: app.getPath('userData'), lang: () => LANG,
    getState: () => win ? win.webContents.executeJavaScript('mobileState()') : Promise.resolve(null),
    answer: msg => win ? win.webContents.executeJavaScript(`mobileAnswer(${JSON.stringify(msg)})`) : Promise.resolve(),
  });
  if (!process.env.AGENT_HUB_NO_UPDATE_CHECK) {
    setTimeout(() => { if (getSettings().autoUpdateCheck) checkForUpdate(); }, 8000);
    setInterval(() => { if (getSettings().autoUpdateCheck) checkForUpdate(); }, 6 * 3600 * 1000).unref?.();
  }
  startHookServer();
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => {
  for (const id of [...ptys.keys()]) stopPty(id);
  collab?.dispose();
  mobile?.close();
  app.quit();
});
