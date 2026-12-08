// Agent Hub — main process
// 로컬/SSH 터미널(pty)과 웹 세션을 관리하고, 훅 + 출력 휴리스틱으로 상태를 추적한다.
const { app, BrowserWindow, ipcMain, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const pty = require('node-pty');
const createCollab = require('./collab');
const createUsage = require('./usage');

const HOOK_PORT = Number(process.env.AGENT_HUB_PORT || 47777);
const SHELL = process.env.SHELL || '/bin/zsh';

let win = null;
const ptys = new Map();   // id -> pty
const meta = new Map();   // id -> { state, lastOut, lastIn, workStart, buf, hookSeen }

// ---------- 세션 정의 저장 ----------
const storeFile = () => path.join(app.getPath('userData'), 'sessions.json');
function loadSessions() {
  try { return JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { return []; }
}
function saveSessions(list) {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  fs.writeFileSync(storeFile(), JSON.stringify(list, null, 2));
}

// ---------- ~/.ssh/config 호스트 ----------
// [{ alias, hostname, user }]  — 같은 alias가 여러 번 있으면 ssh처럼 첫 번째가 이김
function sshHosts() {
  try {
    const txt = fs.readFileSync(path.join(os.homedir(), '.ssh', 'config'), 'utf8');
    const out = new Map();
    let cur = [];
    for (const raw of txt.split('\n')) {
      const line = raw.trim();
      const m = line.match(/^(\w+)\s+(.+)$/);
      if (!m) continue;
      const key = m[1].toLowerCase(), val = m[2].trim();
      if (key === 'host' || key === 'match') {
        cur = key === 'host' ? val.split(/\s+/).filter(h => !/[*?!]/.test(h)) : [];
        cur = cur.filter(a => !out.has(a));
        cur.forEach(a => out.set(a, { alias: a, hostname: a, user: os.userInfo().username }));
      } else if (key === 'hostname') cur.forEach(a => (out.get(a).hostname = val));
      else if (key === 'user') cur.forEach(a => (out.get(a).user = val));
    }
    return [...out.values()];
  } catch { return []; }
}

// ---------- Claude Code 훅 설정 (상태를 허브로 POST) ----------
function hookCmd(ev) {
  return `curl -s -m 2 -X POST --data-binary @- "http://127.0.0.1:\${AGENT_HUB_PORT:-${HOOK_PORT}}/hook?sid=\${AGENT_HUB_SESSION}&ev=${ev}" >/dev/null 2>&1 || true`;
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

function agentCommand(s, remote) {
  switch (s.agent) {
    case 'claude':
      // 로컬/원격 모두 base64로 넘겨서 따옴표 지옥과 원격 파일 배포를 피한다
      return remote
        ? `claude --settings \\"\\$(echo ${hookB64} | base64 -d)\\"`
        : `claude --settings '${hooksFile()}'`;
    case 'codex': return 'codex';
    case 'agy': return 'agy';
    case 'ollama': return `ollama run ${String(s.model || 'llama3.2').replace(/[^\w.:\/-]/g, '')}`;
    case 'custom': return s.command || '';
    default: return '';
  }
}

function slug(s) { return (s.name || s.id).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || s.id; }
const safeName = n => String(n).replace(/[^\w.@:-]/g, '');

// 연결 재사용: 한 번 인증하면 같은 호스트의 다른 세션/탐색은 즉시 붙음
const CTL = ['-o', 'ControlMaster=auto', '-o', 'ControlPath=~/.ssh/agenthub-%C', '-o', 'ControlPersist=10m'];
// 원격 비대화형 셸은 ~/.local/bin 등을 PATH에 안 넣는 경우가 많다
const RPATH = 'export PATH=$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/bin:/usr/local/bin:$PATH';

// 원격: ssh -t + 역방향 포워딩(-R)으로 원격의 훅이 로컬 허브에 닿게 한다.
function sshLine(s) {
  const env = `export AGENT_HUB_SESSION=${s.id} AGENT_HUB_PORT=${HOOK_PORT}`;
  const cd = s.cwd ? `cd ${s.cwd} 2>/dev/null; ` : '';
  let remote;
  if (s.attach) {
    // 이미 원격에 떠 있는 tmux 세션에 붙기
    remote = `${RPATH}; tmux attach -t "${safeName(s.attach)}"`;
  } else {
    const agent = agentCommand(s, true);                                   // tmux 안쪽용(이스케이프)
    const plain = agent.replace(/\\"/g, '"').replace(/\\\$/g, '$');       // 바깥 셸용
    const runPlain = `${plain ? plain + '; ' : ''}exec $SHELL -l`;
    if (s.tmux) {
      // tmux 서버가 이미 떠 있으면 클라이언트 env가 안 넘어가므로 안쪽에서 다시 export
      const inner = `${env}; ${RPATH}; ${agent ? agent + '; ' : ''}exec \\$SHELL -l`;
      // tmux가 없는 서버(예: 41)면 그냥 실행
      remote = `${env}; ${RPATH}; ${cd}if command -v tmux >/dev/null 2>&1; then tmux new -A -s hub-${slug(s)} "${inner}"; else ${runPlain}; fi`;
    } else {
      remote = `${env}; ${RPATH}; ${cd}${runPlain}`;
    }
  }
  const opts = ['-t', '-o', 'ServerAliveInterval=30', ...CTL, '-R', `${HOOK_PORT}:127.0.0.1:${HOOK_PORT}`].join(' ');
  return `ssh ${opts} ${s.host} '${remote}'`;
}

// ---------- 서버 탐색: tmux 세션 + 실행 중인 에이전트 ----------
const PROBE = String.raw`
export PATH=$HOME/.local/bin:$HOME/.npm-global/bin:/usr/local/bin:$PATH
echo "@INFO|$(id -un)|$(hostname)|$(command -v tmux)|$(command -v claude)|$(command -v codex)|$(command -v agy)|$(command -v curl)|$(command -v ollama)"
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
  intmux=0; tr '\0' '\n' < /proc/$p/environ 2>/dev/null | grep -q '^TMUX=' && intmux=1
  echo "@P|$p|$tty|$et|$intmux|$cwd|$args"
done
`;

function probeAlias(alias) {
  return new Promise(resolve => {
    const { spawn } = require('child_process');
    const p = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', ...CTL, alias, 'sh -s'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => p.kill(), 15000);
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('close', code => {
      clearTimeout(t);
      const r = { alias, ok: code === 0 || out.includes('@INFO'), error: '', tmux: [], procs: [] };
      if (!r.ok) r.error = (err.trim().split('\n').pop() || `exit ${code}`).slice(0, 160);
      for (const line of out.split('\n')) {
        const f = line.split('|');
        if (f[0] === '@INFO') Object.assign(r, { user: f[1], host: f[2], hasTmux: !!f[3], has: { claude: !!f[4], codex: !!f[5], agy: !!f[6], ollama: !!f[8] }, hasCurl: !!f[7], ollamaModels: [] });
        if (f[0] === '@OL') r.ollamaModels = f[1].split(',').filter(Boolean);
        if (f[0] === '@S') r.tmux.push({ name: f[1], attached: Number(f[2]), cmd: f[3], cwd: f[4], activity: Number(f[5]) });
        if (f[0] === '@P') r.procs.push({ pid: f[1], tty: f[2], etime: f[3], inTmux: f[4] === '1', cwd: f[5], args: f.slice(6).join('|') });
      }
      resolve(r);
    });
    p.stdin.end(PROBE);
  });
}

// ---------- 상태 ----------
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

// 알림 문구 (렌더러에서 언어를 받음; 기본 영어)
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
ipcMain.on('lang', (_e, l) => { LANG = l === 'ko' ? 'ko' : 'en'; });

// ---------- 협업 룸 ----------
let collab = null;
ipcMain.handle('room:run', (_e, { cfg, text }) => { collab.run(cfg, text); return true; });
ipcMain.handle('room:stop', (_e, id) => { collab.stop(id); return true; });
ipcMain.handle('room:history', (_e, cfg) => collab.history(cfg));
ipcMain.handle('room:clear', (_e, cfg) => collab.clear(cfg));
ipcMain.handle('ollama:models', (_e, where) => collab.ollamaModels(where));
ipcMain.handle('ollama:start', (_e, where) => collab.startOllama(where));
let usage = null;
ipcMain.handle('usage:probe', (_e, targets) => Promise.all(targets.map(tg => usage.probe(tg))));

function notify(id, title, body) {
  if (!Notification.isSupported()) return;
  if (win?.isFocused() && win?.webContents && meta.get(id)?.focused) return;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => { win?.show(); win?.focus(); win?.webContents.send('focus-session', id); });
  n.show();
}

function updateBadge() {
  const waiting = [...meta.values()].filter(m => m.state === 'waiting').length;
  if (process.platform === 'darwin') app.dock?.setBadge(waiting ? String(waiting) : '');
}

const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>]/g;
// TUI는 공백 대신 커서 이동(ESC[nC)을 쓰므로 공백으로 바꾼 뒤 나머지 ANSI 제거
const clean = s => s.replace(/\x1b\[(\d*)C/g, (_, n) => ' '.repeat(Number(n || 1))).replace(/\x1b\[\d*;?\d*H/g, '\n').replace(ANSI, '');
// 사람이 손봐야 하는 문제 (로그인 만료, 크레딧/한도)
const ATTN_PATTERNS = /(Loginexpired|Pleaserun\/login|Notloggedin|outofcredits|Usagelimitreached|Ratelimitreached|Invalidapikey)/i;
const ATTN_LABEL = s => /login/i.test(s) ? 'Login expired — run /login' : /credit|limit/i.test(s) ? 'Out of credits / usage limit' : 'API key error';
// 공백을 다 지운 문자열에서 검사 (TUI마다 공백을 그리는 방식이 달라서)
const WAIT_PATTERNS = /([›❯]\d+\.|entercontinue|escskip|Entertoconfirm|Esctocancel|trustthisfolder|Doyoutrust|Doyouwantto|Wouldyouliketo|Allow(this|command|once)|Approve|\[y\/n\]|\(y\/n\)|PressEntertocontinue|don'taskagain|Waitingfor(your)?(approval|input))/i;

// 출력 휴리스틱: 출력이 흐르면 working, 멈추면 패턴으로 waiting / 그 외 idle
setInterval(() => {
  const now = Date.now();
  for (const [id, m] of meta) {
    if (!ptys.has(id)) continue;
    const quiet = now - m.lastOut;
    if (m.state !== 'working' && m.state !== 'idle') continue;
    // 출력이 멈춘 뒤 한 번만 화면 패턴 검사
    if (quiet > 900 && m.checkedAt !== m.lastOut) {
      m.checkedAt = m.lastOut;
      const flat = clean(m.buf).slice(-2500).replace(/\s+/g, '');
      const attn = flat.match(ATTN_PATTERNS);
      if (attn) { setState(id, 'waiting', `⚠️ ${ATTN_LABEL(attn[0])}`); continue; }
      if (WAIT_PATTERNS.test(flat)) { setState(id, 'waiting', m.lastTool && m.hookWorking ? `${m.lastTool} — permission request` : 'Prompt / confirmation detected'); continue; }
    }
    // 일하는 동안엔 스피너 등 출력이 계속 나온다. 훅이 '작업 중'이라 해도 화면이 오래 멈추면 대기로 본다.
    if (m.state === 'working' && quiet > (m.hookWorking ? 15000 : 5000)) { m.hookWorking = false; setState(id, 'idle'); }
  }
}, 500);

// ---------- 훅 서버 ----------
function startHookServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/hook') {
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
        else if (ev === 'Stop') { m.hookWorking = false; setState(id, 'idle', 'Response finished'); }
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
function startPty(s, cols, rows) {
  stopPty(s.id);
  const cwd = s.kind === 'local' && s.cwd ? s.cwd.replace(/^~/, os.homedir()) : os.homedir();
  // 명령을 셸에 '타이핑'하면 macOS canonical 입력 한도(1024B)에 잘리므로 -c 로 직접 실행하고,
  // 끝나면 같은 자리에서 셸로 떨어지게 한다. (-i 라서 .zshrc의 claude/codex 함수도 그대로 동작)
  const line = s.kind === 'ssh' ? sshLine(s) : agentCommand(s, false);
  const args = line ? ['-l', '-i', '-c', `${line}; exec ${SHELL} -l -i`] : ['-l', '-i'];
  const p = pty.spawn(SHELL, args, {
    name: 'xterm-256color', cols: cols || 100, rows: rows || 30,
    cwd: fs.existsSync(cwd) ? cwd : os.homedir(),
    env: { ...process.env, AGENT_HUB_SESSION: s.id, AGENT_HUB_PORT: String(HOOK_PORT), TERM: 'xterm-256color', COLORTERM: 'truecolor' },
  });
  ptys.set(s.id, p);
  const m = { state: 'starting', lastOut: Date.now(), lastIn: 0, workStart: 0, buf: '', hookSeen: false, focused: false };
  meta.set(s.id, m);
  win?.webContents.send('status', { id: s.id, state: 'starting' });

  p.onData(data => {
    win?.webContents.send('pty:data', { id: s.id, data });
    const now = Date.now();
    m.lastOut = now;
    m.buf = (m.buf + data).slice(-6000);
    const isEcho = now - m.lastIn < 150 && data.length < 64;
    // waiting은 출력(화면 갱신)으로 풀지 않는다: 사용자 입력이나 훅만 해제.
    // 훅이 붙은 세션은 working도 훅/입력 기준으로만 판단.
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
  const p = ptys.get(id);
  if (p) { ptys.delete(id); try { p.kill(); } catch {} }
  meta.delete(id);
}

// ---------- IPC ----------
ipcMain.handle('init', () => ({ sessions: loadSessions(), hosts: sshHosts(), port: HOOK_PORT, home: os.homedir() }));
// 같은 서버(HostName)의 모든 계정을 동시에 탐색
ipcMain.handle('remote:probe', async (_e, hostname) => {
  const seen = new Set();
  const aliases = sshHosts().filter(h => h.hostname === hostname && !seen.has(h.user) && seen.add(h.user));
  return Promise.all(aliases.map(h => probeAlias(h.alias)));
});
ipcMain.handle('sessions:save', (_e, list) => { saveSessions(list); return true; });
ipcMain.on('pty:start', (_e, { session, cols, rows }) => startPty(session, cols, rows));
ipcMain.on('pty:stop', (_e, id) => { stopPty(id); win?.webContents.send('status', { id, state: 'stopped' }); updateBadge(); });
ipcMain.on('pty:write', (_e, { id, data, broadcast }) => {
  const p = ptys.get(id); if (!p) return;
  const m = meta.get(id);
  if (m) {
    m.lastIn = Date.now();
    if (/[\r\n]/.test(data)) { m.buf = ''; if (m.state === 'waiting' || m.state === 'idle') setState(id, 'working'); }
  }
  if (broadcast) {
    // 붙여넣기 모드로 보낸 뒤 Enter를 따로 보내야 TUI들이 확실히 제출한다
    p.write('\x1b[200~' + data + '\x1b[201~');
    setTimeout(() => p.write('\r'), 120);
  } else p.write(data);
});
ipcMain.on('pty:resize', (_e, { id, cols, rows }) => { try { ptys.get(id)?.resize(cols, rows); } catch {} });
ipcMain.on('focus', (_e, id) => { for (const [k, m] of meta) m.focused = k === id; });
ipcMain.handle('debug:screen', (_e, id) => { const m = meta.get(id); return m && { state: m.state, hookSeen: m.hookSeen, hookWorking: m.hookWorking, clean: clean(m.buf).slice(-1200) }; });
ipcMain.handle('hook-snippet', () => JSON.stringify(hookSettings, null, 2));

// ---------- 앱 ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 950, minWidth: 900, minHeight: 600,
    title: 'Agent Hub', backgroundColor: '#0e1014',
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 16 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), webviewTag: true, contextIsolation: true },
  });
  win.loadFile('index.html');
  win.on('closed', () => { win = null; });
}

// 테스트/분리 실행용: 별도 userData (기존 세션 목록과 안 섞이게)
if (process.env.AGENT_HUB_USERDATA) app.setPath('userData', process.env.AGENT_HUB_USERDATA);

app.whenReady().then(() => {
  hooksFile();   // 직접 입력 명령에서도 --settings 로 쓸 수 있게 미리 만들어 둠
  collab = createCollab({
    send: (ch, p) => win?.webContents.send(ch, p),
    notify: (id, title, body) => notify(id, title, body),
    shell: SHELL, ctl: CTL, rpath: RPATH, dataDir: app.getPath('userData'),
  });
  usage = createUsage({ shell: SHELL, ctl: CTL, rpath: RPATH });
  startHookServer();
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => {
  for (const id of [...ptys.keys()]) stopPty(id);
  collab?.dispose();
  app.quit();
});
