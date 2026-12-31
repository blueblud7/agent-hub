// Agent Hub — renderer
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const AGENT_LABEL = { ...Object.fromEntries(Agents.LIST.map(a => [a.id, a.label])), agy: 'agy', shell: 'Shell', custom: 'Custom' };
// Two-letter mark in the agent's colour: the one visual handle for "which agent is this" everywhere.
const agentOf = s => s.kind === 'room' ? 'room' : s.kind === 'web' ? 'web' : s.agent;
function badge(id, cls = '') {
  const a = Agents.get(id) || Agents.get('custom');
  return `<span class="badge ${cls}" style="--c:${a.color}" title="${esc(a.label)}">${esc(a.mark)}</span>`;
}
let pluginErrors = [];
const STATE_KEY = { starting: 'Starting', working: 'Working', waiting: 'Needs input', idle: 'Idle', exited: 'Exited', stopped: 'Stopped', web: 'Web' };
const stateLabel = st => t(STATE_KEY[st] || st);

// ---------- themes ----------
const ANSI_DARK = { black: '#1d1f24', red: '#e06c75', green: '#98c379', yellow: '#e5c07b', blue: '#61afef', magenta: '#c678dd', cyan: '#56b6c2', white: '#c8ccd4',
  brightBlack: '#5c6370', brightRed: '#ef8a91', brightGreen: '#b5e08e', brightYellow: '#f0d197', brightBlue: '#84c2f5', brightMagenta: '#d69be6', brightCyan: '#7fd0db', brightWhite: '#ffffff' };
const THEMES = {
  claude:    { label: 'Claude',     accent: '#d97757', term: { ...ANSI_DARK, background: '#1c1714', foreground: '#ece2d6', cursor: '#d97757', selectionBackground: '#d9775744' } },
  codex:     { label: 'Codex',      accent: '#10a37f', term: { ...ANSI_DARK, background: '#0a100d', foreground: '#d2eadb', cursor: '#10a37f', selectionBackground: '#10a37f44', green: '#3ccf91' } },
  agy:       { label: 'Antigravity',accent: '#8ab4f8', term: { ...ANSI_DARK, background: '#0f1222', foreground: '#dce3ff', cursor: '#8ab4f8', selectionBackground: '#8ab4f844', blue: '#8ab4f8', magenta: '#b39dfa' } },
  ocean:     { label: 'Ocean',      accent: '#4fb3d9', term: { ...ANSI_DARK, background: '#0b1620', foreground: '#cfe3ef', cursor: '#4fb3d9', selectionBackground: '#4fb3d944' } },
  dracula:   { label: 'Dracula',    accent: '#bd93f9', term: { background: '#282a36', foreground: '#f8f8f2', cursor: '#ff79c6', selectionBackground: '#44475a', black: '#21222c', red: '#ff5555', green: '#50fa7b', yellow: '#f1fa8c', blue: '#bd93f9', magenta: '#ff79c6', cyan: '#8be9fd', white: '#f8f8f2', brightBlack: '#6272a4', brightRed: '#ff6e6e', brightGreen: '#69ff94', brightYellow: '#ffffa5', brightBlue: '#d6acff', brightMagenta: '#ff92df', brightCyan: '#a4ffff', brightWhite: '#ffffff' } },
  solarized: { label: 'Solarized',  accent: '#b58900', term: { background: '#002b36', foreground: '#93a1a1', cursor: '#b58900', selectionBackground: '#073642', black: '#073642', red: '#dc322f', green: '#859900', yellow: '#b58900', blue: '#268bd2', magenta: '#d33682', cyan: '#2aa198', white: '#eee8d5', brightBlack: '#586e75', brightRed: '#cb4b16', brightGreen: '#93a1a1', brightYellow: '#839496', brightBlue: '#839496', brightMagenta: '#6c71c4', brightCyan: '#93a1a1', brightWhite: '#fdf6e3' } },
  forest:    { label: 'Forest',     accent: '#a3be8c', term: { ...ANSI_DARK, background: '#141a14', foreground: '#d8e0cc', cursor: '#a3be8c', selectionBackground: '#a3be8c33' } },
  rose:      { label: 'Rose',       accent: '#eb6f92', term: { ...ANSI_DARK, background: '#191724', foreground: '#e0def4', cursor: '#eb6f92', selectionBackground: '#eb6f9233', red: '#eb6f92', yellow: '#f6c177', cyan: '#9ccfd8', magenta: '#c4a7e7' } },
  paper:     { label: 'Paper (light)', accent: '#c2410c', light: true, term: { background: '#f7f5ef', foreground: '#2b2b2b', cursor: '#c2410c', cursorAccent: '#f7f5ef', selectionBackground: '#c2410c33', black: '#2b2b2b', red: '#b42318', green: '#2f7d32', yellow: '#9a6700', blue: '#1d4ed8', magenta: '#8e24aa', cyan: '#0e7490', white: '#6b6b6b', brightBlack: '#555', brightRed: '#d92d20', brightGreen: '#3b9a3f', brightYellow: '#b07d00', brightBlue: '#2563eb', brightMagenta: '#a42fc1', brightCyan: '#0891b2', brightWhite: '#333' } },
  ollama:    { label: 'Ollama',     accent: '#e8e8e8', term: { ...ANSI_DARK, background: '#121212', foreground: '#e6e6e6', cursor: '#ffffff', selectionBackground: '#ffffff30' } },
  mono:      { label: 'Mono',       accent: '#a0a4ab', term: { ...ANSI_DARK, background: '#000000', foreground: '#c0c0c0', cursor: '#ffffff', selectionBackground: '#ffffff33' } },
};
const AGENT_THEME = { claude: 'claude', codex: 'codex', agy: 'agy', ollama: 'ollama', shell: 'ocean', custom: 'mono' };
// In light mode a session without a theme of its own gets a light terminal in its agent's color.
const LIGHT_MQ = window.matchMedia('(prefers-color-scheme: light)');
const themeOf = s => {
  const base = THEMES[AGENT_THEME[s.agent]] || THEMES.ocean;
  if (THEMES[s.theme]) return THEMES[s.theme];
  if (!LIGHT_MQ.matches) return base;
  const accent = { '#e8e8e8': '#3a4250', '#a0a4ab': '#5c6676', '#8ab4f8': '#2f6fd6' }[base.accent] || base.accent;
  return { label: base.label, accent, light: true, term: { ...THEMES.paper.term, background: '#fbfaf7', cursor: accent, cursorAccent: '#fbfaf7', selectionBackground: accent + '33' } };
};
LIGHT_MQ.addEventListener('change', () => { for (const s of sessions) applyTheme(s); });

// alias for t() where a loop variable named t shadows it
const tr = (s, v) => t(s, v);
// translate state details sent by the main process (English) into the current language
function detailText(d) {
  if (!d) return '';
  const m = /^(.*) — permission request$/.exec(d);
  if (m) return t('{t} — permission request', { t: m[1] });
  return t(d);
}

const SETTINGS = { fontSize: 12.5, notifications: true, tmuxDefault: true, worktreeDefault: false, autoUpdateCheck: true, autoStart: true, resumeLocal: true, appearance: 'system' };
let sessions = [];
let hosts = [];          // [{ alias, hostname, user }]
const hostOf = alias => hosts.find(h => h.alias === alias);
const shortHost = hn => hn === 'local' ? 'Mac' : /^\d+\.\d+\.\d+\.(\d+)$/.test(hn) ? '.' + hn.split('.').pop() : hn;
// where a discovered session opens: a server account, or this Mac
const whereOf = r => r.alias === 'local' ? { kind: 'local' } : { kind: 'ssh', host: r.alias };
const sameWhere = (s, r) => r.alias === 'local' ? s.kind === 'local' : s.kind === 'ssh' && s.host === r.alias;
const views = new Map();   // id -> { tile, term, fit, webview, running }
const status = new Map();  // id -> { state, detail, hook }
const inbox = new Map();   // id -> { kind: 'waiting'|'done', detail, ts }
let layout = localStorage.getItem('layout') || 'grid';
let focusedId = null;
let lastTypedAt = 0;
let autoFollow = localStorage.getItem('autoFollow') === '1';

const uid = () => Math.random().toString(36).slice(2, 8);
const persist = () => window.hub.saveSessions(sessions);
// sessions and rooms with a folder on this machine can show their git changes
const canReview = s => (s.kind === 'local' || s.kind === 'room') && !!s.cwd;
const isTerm = s => s.kind === 'local' || s.kind === 'ssh';
const canBrowse = s => (isTerm(s) && s.os !== 'windows') || (s.kind === 'room' && !!s.cwd);

// ---------- init ----------
(async function init() {
  // restore saved sessions only after rooms.js / usage-ui.js have loaded
  if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r));
  const info = await window.hub.init();
  Object.assign(SETTINGS, info.settings);
  // plug-in agents from the data folder's agents/ directory
  pluginErrors = info.agentPlugins?.errors || [];
  for (const def of info.agentPlugins?.defs || []) {
    const a = Agents.register(def).agent; if (!a) continue;
    AGENT_LABEL[a.id] = a.label;
    const opt = new Option(a.label, a.id); form.agent.insertBefore(opt, form.agent.querySelector('option[value="shell"]'));
  }
  sessions = info.sessions;
  hosts = info.hosts;
  $('#hosts').innerHTML = hosts.map(h => `<option value="${esc(h.alias)}">${esc(h.user)}@${esc(h.hostname)}</option>`).join('');
  $('#f-theme').innerHTML = `<option value="">${esc(t('Agent default'))}</option>` + Object.entries(THEMES).map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join('');
  $('#foot').textContent = `127.0.0.1:${info.port}`;
  for (const s of sessions) createTile(s, { autostart: false });
  // reconnect what was open last time (staggered so several SSH logins don't start at once)
  sessions.filter(isTerm).forEach((s, i) => { const v = views.get(s.id); if (v) v.restored = true; if (SETTINGS.autoStart) setTimeout(() => !views.get(s.id)?.running && startSession(s.id), 400 + i * 500); });
  focusedId = sessions[0]?.id || null;
  $('#auto-follow').checked = autoFollow;
  setLang(LANG);
  applyLayout();
  render();
})();

// ---------- tiles ----------
function createTile(s, { autostart }) {
  const tile = el('div', 'tile');
  tile.dataset.id = s.id;
  tile.innerHTML = `
    <div class="tile-head">
      <span class="dot"></span>${badge(agentOf(s))}
      <span class="t-name">${esc(s.name)}</span>
      <span class="t-meta">${esc(metaLabel(s))}</span>
      <span class="chip hook-chip" hidden>hook</span>
      <span class="spacer"></span>
      ${isTerm(s) ? '<button class="ic" data-act="theme" data-i18n-title="Theme">🎨</button><button class="ic" data-act="restart" data-i18n-title="Restart">↻</button>' : '<button class="ic" data-act="reload" data-i18n-title="Reload">↻</button>'}
      ${canBrowse(s) ? '<button class="ic" data-act="files" data-i18n-title="Files">🗂</button>' : ''}
      ${canReview(s) ? '<button class="ic" data-act="changes" data-i18n-title="Changes">⎇</button>' : ''}
      <button class="ic" data-act="edit" data-i18n-title="Edit">✎</button>
      <button class="ic" data-act="max" data-i18n-title="Maximize">⤢</button>
      <button class="ic" data-act="close" data-i18n-title="Close session">✕</button>
    </div>
    <div class="tile-body"></div>`;
  const body = tile.querySelector('.tile-body');
  const v = { tile, running: false };
  views.set(s.id, v);

  if (isTerm(s)) {
    const term = new Terminal({
      fontFamily: '"SF Mono", Menlo, "D2Coding", monospace', fontSize: SETTINGS.fontSize, lineHeight: 1.15,
      cursorBlink: true, allowProposedApi: true, scrollback: 5000, macOptionIsMeta: true,
      linkHandler: { activate: (e, uri) => openTermLink(uri, e) },
      theme: themeOf(s).term,
    });
    const fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon.WebLinksAddon((e, uri) => openTermLink(uri, e)));
    term.open(body);
    term.onData(d => { lastTypedAt = Date.now(); window.hub.write(s.id, d); });
    term.textarea?.addEventListener('focus', () => setFocus(s.id, { fromUser: true }));
    Object.assign(v, { term, fit });
    new ResizeObserver(() => refit(s.id)).observe(body);

    const overlay = el('div', 'overlay', `<button class="primary" data-i18n="▶ Start">${t('▶ Start')}</button><div class="ov-sub">${esc(startHint(s))}</div>`);
    overlay.querySelector('button').onclick = () => startSession(s.id);
    body.appendChild(overlay);
    v.overlay = overlay;
    status.set(s.id, { state: 'stopped' });
    if (autostart) requestAnimationFrame(() => startSession(s.id));
  } else if (s.kind === 'room') {
    createRoomView(s, v, body);
  } else {
    const wv = document.createElement('webview');
    wv.setAttribute('src', s.url);
    wv.setAttribute('partition', 'persist:agenthub');
    wv.setAttribute('allowpopups', '');
    body.appendChild(wv);
    v.webview = wv;
    wv.addEventListener('page-title-updated', e => {
      tile.querySelector('.t-meta').textContent = `${metaLabel(s)} · ${e.title}`.slice(0, 80);
    });
    wv.addEventListener('focus', () => setFocus(s.id, { fromUser: true }));
    status.set(s.id, { state: 'web' });
  }

  tile.addEventListener('mousedown', () => setFocus(s.id, { fromUser: true }));
  tile.querySelector('.tile-head').addEventListener('dblclick', () => toggleMax(s.id));
  tile.querySelectorAll('[data-act]').forEach(b => b.onclick = e => {
    e.stopPropagation();
    const act = b.dataset.act;
    if (act === 'restart') startSession(s.id);
    if (act === 'reload') s.kind === 'room' ? runRoom(s) : v.webview?.reload();
    if (act === 'max') toggleMax(s.id);
    if (act === 'theme') themeMenu(s, b);
    if (act === 'changes') openChanges(s);
    if (act === 'files') openFiles(s);
    if (act === 'edit') s.kind === 'room' ? openRoomDialog(s) : openDialog(s);
    if (act === 'close') removeSession(s.id);
  });
  $('#tiles').appendChild(tile);
  applyStaticI18n(tile);
  applyTheme(s);
}

function applyTheme(s) {
  const v = views.get(s.id); if (!v) return;
  const t = themeOf(s);
  v.tile.style.setProperty('--t-accent', t.accent);
  v.tile.style.setProperty('--t-bg', t.term.background);
  v.tile.classList.toggle('light', !!t.light);
  if (v.term) v.term.options.theme = t.term;
}

function themeMenu(s, anchor) {
  document.querySelector('.theme-pop')?.remove();
  const pop = el('div', 'theme-pop');
  const cur = s.theme || AGENT_THEME[s.agent];
  pop.innerHTML = Object.entries(THEMES).map(([k, t]) =>
    `<button data-k="${k}" class="${k === cur ? 'on' : ''}"><span class="sw" style="background:${t.term.background};border-color:${t.accent}"><i style="background:${t.accent}"></i></span>${esc(t.label)}</button>`).join('');
  const r = anchor.getBoundingClientRect();
  Object.assign(pop.style, { top: r.bottom + 4 + 'px', left: Math.min(r.left - 120, innerWidth - 200) + 'px' });
  pop.onclick = e => {
    const k = e.target.closest('button')?.dataset.k; if (!k) return;
    s.theme = k; persist(); applyTheme(s); renderSidebar(); pop.remove();
  };
  document.body.appendChild(pop);
  setTimeout(() => document.addEventListener('mousedown', function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('mousedown', off); } }), 0);
}

function metaLabel(s) {
  if (s.kind === 'web') return t('Web') + ' · ' + new URL(s.url).host;
  if (s.kind === 'room') return roomMeta(s);
  const h = hostOf(s.host);
  const where = s.kind === 'ssh' ? `${h ? h.user + '@' + shortHost(h.hostname) : s.host}${s.os === 'windows' ? ' · Windows' : s.attach ? ' · tmux:' + s.attach : s.tmux ? ' · tmux' : ''}` : s.attach ? 'local · tmux:' + s.attach : s.tmux ? 'local · tmux' : 'local';
  return `${AGENT_LABEL[s.agent] || s.agent}${s.model ? ' ' + s.model : ''}${s.resume ? ' ↻' : ''} · ${where}${s.cwd ? ' · ' + s.cwd : ''}`;
}
function startHint(s) {
  if (s.kind !== 'ssh') return t('Run {a}', { a: AGENT_LABEL[s.agent] });
  if (s.os === 'windows') return `ssh ${s.host}` + t(' → PowerShell (Windows, no tmux)');
  return `ssh ${s.host}` + (s.attach ? t(' → attach to tmux session "{n}"', { n: s.attach }) : s.tmux ? t(' → run in tmux / reattach') : '');
}

function startSession(id) {
  const s = sessions.find(x => x.id === id); const v = views.get(id);
  if (!s || !v?.term) return;
  v.overlay.hidden = true;
  v.term.reset();
  v.fit.fit();
  // first start after reopening the app: a local Claude picks up its last conversation in that folder
  window.hub.start(v.restored && SETTINGS.resumeLocal ? { ...s, continueLast: true } : s, v.term.cols, v.term.rows);
  v.restored = false;
  v.running = true;
  v.term.focus();
  renderTargets();
}

function refit(id) {
  const v = views.get(id);
  if (!v?.fit || v.tile.offsetParent === null) return;
  try {
    v.fit.fit();
    clearTimeout(v.rt);
    v.rt = setTimeout(() => window.hub.resize(id, v.term.cols, v.term.rows), 60);
  } catch {}
}

function removeSession(id) {
  const s = sessions.find(x => x.id === id);
  if (!confirm(t('Close "{n}"?', { n: s?.name }) + (s?.kind === 'ssh' && (s.tmux || s.attach) ? '\n' + t('(The remote tmux session keeps running on the server)') : ''))) return;
  if (s?.kind === 'room') { window.hub.roomRelease(id); roomMsgs.delete(id); } else window.hub.stop(id);
  const v = views.get(id);
  v?.term?.dispose();
  v?.tile.remove();
  views.delete(id); status.delete(id); inbox.delete(id);
  sessions = sessions.filter(x => x.id !== id);
  persist();
  if (focusedId === id) focusedId = sessions[0]?.id || null;
  applyLayout(); render();
}

// ---------- focus / layout ----------
function setFocus(id, { fromUser = false, reveal = false } = {}) {
  if (!views.has(id)) return;
  const changed = focusedId !== id;
  focusedId = id;
  window.hub.focus(id);
  for (const [k, v] of views) v.tile.classList.toggle('focused', k === id);
  if (layout === 'focus' && changed) applyLayout();
  if (reveal) {
    const v = views.get(id);
    v.tile.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    v.tile.classList.remove('flash'); void v.tile.offsetWidth; v.tile.classList.add('flash');
    if (!fromUser) v.term?.focus();
  }
  if (fromUser && inbox.get(id)?.kind === 'done') { inbox.delete(id); renderInbox(); }
  renderSidebar();
}

function toggleMax(id) {
  layout = layout === 'focus' && focusedId === id ? 'grid' : 'focus';
  focusedId = id;
  localStorage.setItem('layout', layout);
  applyLayout(); render();
}

function applyLayout() {
  const tiles = $('#tiles');
  tiles.dataset.layout = layout;
  const n = sessions.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  tiles.style.setProperty('--cols', cols);
  for (const [id, v] of views) {
    v.tile.hidden = layout === 'focus' && id !== focusedId;
    v.tile.classList.toggle('focused', id === focusedId);
  }
  document.querySelectorAll('.layout-switch button').forEach(b => b.classList.toggle('active', b.dataset.layout === layout));
  $('#empty').hidden = n > 0;
  requestAnimationFrame(() => { for (const id of views.keys()) refit(id); });
}

document.querySelectorAll('.layout-switch button').forEach(b => b.onclick = () => {
  layout = b.dataset.layout; localStorage.setItem('layout', layout); applyLayout();
});
$('#auto-follow').onchange = e => { autoFollow = e.target.checked; localStorage.setItem('autoFollow', autoFollow ? '1' : '0'); };

// ---------- state events ----------
window.hub.on('pty:data', ({ id, data }) => {
  const v = views.get(id);
  // xterm parses asynchronously: refresh the card preview once parsing is done
  v?.term?.write(data, () => { if (inbox.has(id)) schedulePreview(id); });
});
window.hub.on('pty:exit', ({ id, exitCode }) => {
  const v = views.get(id); if (!v) return;
  v.running = false;
  v.term?.write(`\r\n\x1b[90m${t('[process exited: {c}] press ↻ to restart', { c: exitCode })}\x1b[0m\r\n`);
});
window.hub.on('hook', ({ id }) => {
  const st = status.get(id); if (st) st.hook = true;
  const chip = views.get(id)?.tile.querySelector('.hook-chip'); if (chip) chip.hidden = false;
});
window.hub.on('status', ({ id, state, detail }) => {
  if (!views.has(id)) return;   // a late event for a session that was just closed
  const old = status.get(id) || {};
  const prev = old.state;
  const now = Date.now();
  const st = { ...old, state, detail };
  if (state === 'starting') st.startedAt = now;
  if (state === 'working' && prev !== 'working') st.workSince = now;
  status.set(id, st);

  if (state === 'waiting') {
    inbox.set(id, { kind: 'waiting', detail, ts: now });
    follow(id);
  } else if (state === 'idle' && prev === 'working' && views.get(id)?.term) {
    // A turn that ends with a question in prose ("Should I also…?") needs the user even without a menu.
    // The answer can reach the screen a moment after the Stop hook, so look a few times.
    const term = views.get(id).term;
    const turn = st.workSince;
    const look = () => term.write('', () => {
      const cur = status.get(id);
      if (cur?.state !== 'idle' || cur.workSince !== turn || inbox.get(id)?.detail?.startsWith('❓')) return;
      const q = Screen.findQuestion(screenLines(term, 80));
      if (!q) return;
      const watching = focusedId === id && document.hasFocus() && Date.now() - lastTypedAt < 15000;
      inbox.set(id, { kind: 'waiting', detail: `❓ ${q}`, ts: Date.now() });
      if (!watching) { follow(id); window.hub.notify(id, `❓ ${sessions.find(s => s.id === id)?.name || ''}`, q); }
      render();
    });
    [300, 1500, 4000].forEach(ms => setTimeout(look, ms));
    const meaningful = st.hook || (now - (st.startedAt || 0) > 15000 && now - (st.workSince || now) > 8000);
    const watching = focusedId === id && document.hasFocus() && now - lastTypedAt < 60000;
    if (meaningful && !watching) inbox.set(id, { kind: 'done', detail, ts: now });
  } else if (state === 'idle' && prev === 'working') {
    // the first idle after start and short bursts don't count as 'finished'
    const meaningful = st.hook || (now - (st.startedAt || 0) > 15000 && now - (st.workSince || now) > 8000);
    const watching = focusedId === id && document.hasFocus() && now - lastTypedAt < 60000;
    if (meaningful && !watching)
      inbox.set(id, { kind: 'done', detail, ts: Date.now() });
  } else if (['working', 'starting', 'stopped', 'exited'].includes(state)) {
    inbox.delete(id);
  }
  render();
});
window.hub.on('focus-session', id => { if (layout !== 'focus') layout = 'focus'; setFocus(id, { reveal: true }); applyLayout(); });

// Auto-follow: never steal focus while the user typed in the last 4 s
function follow(id) {
  if (!autoFollow || focusedId === id) return;
  if (Date.now() - lastTypedAt < 4000) return;
  setFocus(id, { reveal: true });
}

// ---------- render ----------
function render() { renderSidebar(); renderInbox(); renderTargets(); renderTiles(); }

function renderTiles() {
  for (const [id, v] of views) {
    const st = status.get(id)?.state || 'stopped';
    v.tile.dataset.state = st;
    v.tile.querySelector('.dot').title = stateLabel(st);
  }
}

function renderSidebar() {
  const list = $('#session-list');
  list.innerHTML = '';
  const groupOf = s => s.kind === 'web' ? '~web' : s.kind === 'local' ? '~local' : s.kind === 'room' ? '~rooms' : (h => h ? h.hostname : s.host)(hostOf(s.host));
  const groupName = g => g === '~web' ? t('Web') : g === '~local' ? t('Local') : g === '~rooms' ? t('Rooms') : t('Server {h}', { h: shortHost(g) });
  let lastGroup = null;
  const ordered = [...sessions].map((s, i) => [s, i]).sort((a, b) => {
    const ga = groupOf(a[0]), gb = groupOf(b[0]);
    const rank = g => g === '~rooms' ? 0 : g === '~local' ? 1 : g === '~web' ? 3 : 2;
    return rank(ga) - rank(gb) || ga.localeCompare(gb) || a[1] - b[1];
  });
  ordered.forEach(([s, i]) => {
    const g = groupOf(s);
    if (g !== lastGroup) { list.appendChild(el('li', 'g-head', esc(groupName(g)))); lastGroup = g; }
    const st = status.get(s.id)?.state || 'stopped';
    const li = el('li', `s-item ${s.id === focusedId ? 'active' : ''}`);
    li.dataset.state = st;
    li.style.setProperty('--t-accent', themeOf(s).accent);
    li.innerHTML = `<span class="dot"></span>${badge(agentOf(s))}
      <span class="s-text"><span class="s-name">${esc(s.name)}</span>
      <span class="s-sub">${esc(s.kind === 'web' ? new URL(s.url).host : s.kind === 'room' ? roomMeta(s) : (AGENT_LABEL[s.agent] + (s.kind === 'ssh' ? ' · ' + (hostOf(s.host)?.user || s.host) : '')))}</span></span>
      <span class="s-state">${esc(stateLabel(st))}</span>${i < 9 ? `<kbd>⌘${i + 1}</kbd>` : ''}`;
    li.onclick = () => setFocus(s.id, { reveal: true });
    list.appendChild(li);
  });
  const counts = { working: 0, waiting: 0 };
  for (const st of status.values()) if (st.state in counts) counts[st.state]++;
  $('#summary').innerHTML = `<span class="pill working">${t('● {n} working', { n: counts.working })}</span><span class="pill waiting">${t('● {n} waiting', { n: counts.waiting })}</span>`;
}

function renderTargets() {
  const box = $('#bc-targets');
  const prev = new Set([...box.querySelectorAll('input:checked')].map(i => i.value));
  const seen = new Set([...box.querySelectorAll('input:not([disabled])')].map(i => i.value));
  const terms = sessions.filter(isTerm);
  box.innerHTML = terms.length ? `<span class="bc-label">${t('Send to')}</span>` : '';
  for (const s of terms) {
    const running = views.get(s.id)?.running;
    const lab = el('label', 'tgt' + (running ? '' : ' off'));
    // newly started agent sessions are checked by default; after that keep the user's choice
    const checked = seen.has(s.id) ? prev.has(s.id) : s.agent !== 'shell';
    lab.innerHTML = `<input type="checkbox" value="${s.id}" ${checked ? 'checked' : ''} ${running ? '' : 'disabled'}> ${esc(s.name)}`;
    box.appendChild(lab);
  }
  $('#broadcast').hidden = terms.length === 0;
}

// ---------- inbox cards ----------
function screenLines(term, max) {
  const b = term.buffer.active, out = [];
  for (let y = Math.max(0, b.length - max); y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? '');
  return out;
}
// Read to the very bottom (below the cursor) so the input box and status lines can be trimmed.
function tailLines(id, n = 14) {
  const term = views.get(id)?.term; if (!term) return roomPreview(id);
  return Screen.previewTail(screenLines(term, n + 40), n);
}
// The selection menu currently on screen, as { opts, cur } (see lib/screen.js).
function parseMenu(id) {
  const term = views.get(id)?.term; if (!term) return null;
  return Screen.parseMenu(screenLines(term, 41));
}

async function chooseOption(id, idx) {
  const m = parseMenu(id); if (!m || !(idx >= 0 && idx < m.opts.length)) return;   // never press keys for an option that is not on screen
  const delta = idx - m.cur;
  const key = delta > 0 ? '\x1b[B' : '\x1b[A';
  for (let i = 0; i < Math.abs(delta); i++) { window.hub.write(id, key); await new Promise(r => setTimeout(r, 70)); }
  await new Promise(r => setTimeout(r, 90));
  window.hub.write(id, '\r');
  inbox.delete(id); renderInbox();
}

function renderQuick(card, id) {
  const box = card.querySelector('.c-opts'); if (!box) return;
  if (!views.get(id)?.term || inbox.get(id)?.detail?.startsWith('❓')) { box.innerHTML = ''; return; }   // rooms and prose questions: reply box only   // room cards only take text replies
  const m = parseMenu(id);
  const sig = m ? m.opts.join('|') + '#' + m.cur : '';
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = '';
  if (!m) { box.innerHTML = '<button class="q yes" data-k="enter" title="Enter">↵ Enter</button>'; }
  else m.opts.forEach((o, i) => {
    const neg = /^(\d+\.\s*)?(no|아니|exit|cancel|deny|reject)/i.test(o) || /\bno\b.*\(esc\)/i.test(o);
    const btn = el('button', 'q opt' + (neg ? ' no' : i === 0 || /^(\d+\.\s*)?yes/i.test(o) ? ' yes' : '') + (i === m.cur ? ' cur' : ''));
    btn.textContent = o.length > 46 ? o.slice(0, 44) + '…' : o;
    btn.title = o + (i === m.cur ? t(' (current)') : '');
    btn.onclick = () => chooseOption(id, i);
    box.appendChild(btn);
  });
  box.querySelector('[data-k="enter"]')?.addEventListener('click', () => { window.hub.write(id, '\r'); inbox.delete(id); renderInbox(); });
}

const previewTimers = new Map();
function schedulePreview(id) {
  if (previewTimers.has(id)) return;
  previewTimers.set(id, setTimeout(() => {
    previewTimers.delete(id);
    const pre = document.querySelector(`.card[data-id="${id}"] pre`);
    if (!pre) return;
    // Leave the text alone while it is being selected (so it can be copied), and when nothing changed.
    const sel = window.getSelection();
    const selecting = pre.matches(':active') || (sel && !sel.isCollapsed && pre.contains(sel.anchorNode));
    const text = tailLines(id);
    if (!selecting && pre.textContent !== text) { pre.textContent = text; pre.scrollTop = pre.scrollHeight; }
    if (selecting) setTimeout(() => schedulePreview(id), 1500);   // catch up once the selection is gone
    renderQuick(pre.closest('.card'), id);
  }, 250));
}

function renderInbox() {
  const cards = $('#cards');
  const items = [...inbox.entries()].sort((a, b) => (a[1].kind === b[1].kind ? a[1].ts - b[1].ts : a[1].kind === 'waiting' ? -1 : 1));
  $('#inbox-count').textContent = items.length;
  $('#inbox-count').dataset.hot = items.some(([, x]) => x.kind === 'waiting') ? '1' : '';
  $('#inbox-empty').hidden = items.length > 0;

  // reuse existing cards so a half-typed reply is not lost
  const keep = new Set(items.map(([id]) => id));
  cards.querySelectorAll('.card').forEach(c => { if (!keep.has(c.dataset.id)) c.remove(); });

  items.forEach(([id, item], idx) => {
    const s = sessions.find(x => x.id === id); if (!s) return;
    let card = cards.querySelector(`.card[data-id="${id}"]`);
    if (!card || card.dataset.kind !== item.kind) {
      card?.remove();
      card = buildCard(s, item);
    }
    card.querySelector('.c-detail').textContent = detailText(item.detail) || t(item.kind === 'waiting' ? 'Needs your input' : 'Finished');
    card.querySelector('.c-time').textContent = ago(item.ts);
    if (cards.children[idx] !== card) cards.insertBefore(card, cards.children[idx] || null);
    const tv = views.get(id)?.term;
    if (tv) tv.write('', () => schedulePreview(id)); else schedulePreview(id);
  });
}

function buildCard(s, item) {
  const card = el('div', `card ${item.kind}`);
  card.style.setProperty('--t-accent', themeOf(s).accent);
  card.dataset.id = s.id;
  card.dataset.kind = item.kind;
  const quick = item.kind === 'waiting'
    ? `<div class="c-opts"></div><button class="q no" data-key="\x1b" title="${t('Cancel (Esc)')}">Esc</button>`
    : `<button class="q" data-dismiss>${t('Got it')}</button>`;
  card.innerHTML = `
    <div class="c-head">
      <span class="dot"></span>${badge(agentOf(s))}
      <span class="c-name">${esc(s.name)}</span>
      <span class="c-agent">${esc(AGENT_LABEL[s.agent] || '')}${s.kind === 'ssh' ? ' @ ' + esc(metaLabel(s).split(' · ')[1] || s.host) : ''}</span>
      <span class="spacer"></span><span class="c-time"></span>
    </div>
    <div class="c-detail"></div>
    <div class="c-prewrap"><pre class="c-preview"></pre><button type="button" class="c-copy sm">${esc(t('Copy'))}</button></div>
    <div class="c-quick">${quick}<span class="spacer"></span><button class="q ghost" data-open title="${t('Open this session')}">${t('Open →')}</button></div>
    <div class="c-reply">
      <textarea rows="1" placeholder="${t(item.kind === 'waiting' ? 'Reply…' : 'Next instruction…')}  ${t('(↵ send, ⇧↵ newline)')}"></textarea>
    </div>`;
  card.querySelectorAll('[data-key]').forEach(b => b.onclick = () => {
    window.hub.write(s.id, b.dataset.key);
    inbox.delete(s.id); renderInbox();
  });
  card.querySelector('[data-dismiss]')?.addEventListener('click', () => { inbox.delete(s.id); renderInbox(); });
  card.querySelector('[data-open]').onclick = () => openSession(s.id);
  if (item.kind === 'done' && canReview(s)) window.hub.gitInfo(s.cwd).then(i => {
    if (!i.repo || (!i.dirty && !s.git)) return;
    const b = el('button', 'q', esc(t('Review changes')));
    b.onclick = () => openChanges(s);
    card.querySelector('.c-quick').insertBefore(b, card.querySelector('.c-quick .spacer'));
  });
  // A plain click opens the session; dragging to select text does not.
  card.querySelector('.c-preview').onclick = () => { if (window.getSelection().isCollapsed) openSession(s.id); };
  card.querySelector('.c-copy').onclick = e => {
    e.stopPropagation();
    window.hub.copyText(card.querySelector('.c-preview').textContent);
    e.currentTarget.textContent = t('Copied'); setTimeout(() => { const b = card.querySelector('.c-copy'); if (b) b.textContent = t('Copy'); }, 1200);
  };
  const ta = card.querySelector('textarea');
  autoGrow(ta);
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      const text = ta.value.trim(); if (!text) return;
      if (s.kind === 'room') roomPost(s, text); else window.hub.write(s.id, text, true);
      ta.value = '';
      inbox.delete(s.id); renderInbox();
    }
  });
  return card;
}

function openSession(id) {
  if (layout === 'grid' && sessions.length > 4) layout = 'focus';
  setFocus(id, { reveal: true });
  applyLayout();
  views.get(id)?.term?.focus();
}

function agoMs(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 60 ? t('{n}m ago', { n: m }) : m < 1440 ? t('{n}h ago', { n: Math.round(m / 60) }) : t('{n}d ago', { n: Math.round(m / 1440) });
}
function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  return s < 60 ? t('{n}s ago', { n: s }) : t('{n}m ago', { n: Math.round(s / 60) });
}
setInterval(() => document.querySelectorAll('.card').forEach(c => {
  const it = inbox.get(c.dataset.id); if (it) c.querySelector('.c-time').textContent = ago(it.ts);
}), 15000);

function autoGrow(ta) {
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; });
}

// ---------- broadcast ----------
autoGrow($('#bc-input'));
function broadcast() {
  const text = $('#bc-input').value.trim(); if (!text) return;
  const ids = [...document.querySelectorAll('#bc-targets input:checked')].map(i => i.value);
  if (!ids.length) return;
  ids.forEach(id => window.hub.write(id, text, true));
  $('#bc-input').value = ''; $('#bc-input').style.height = 'auto';
}
$('#bc-send').onclick = broadcast;
$('#bc-input').addEventListener('keydown', e => { if (e.key === 'Enter' && e.metaKey) { e.preventDefault(); broadcast(); } });

// ---------- shortcuts ----------
window.addEventListener('keydown', e => {
  if (!e.metaKey) return;
  if (/^[1-9]$/.test(e.key)) {
    const s = sessions[Number(e.key) - 1];
    if (s) { e.preventDefault(); openSession(s.id); }
  } else if (e.key === ']') {
    e.preventDefault();
    const first = $('#cards .card textarea'); first?.focus();
    first?.closest('.card')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } else if (e.key === 'n' || e.key === 't') { e.preventDefault(); openDialog(); }
}, true);

// ---------- new-session dialog ----------
const dlg = $('#dlg'), form = $('#dlg-form');
let kind = 'local';
function syncDialog() {
  form.querySelectorAll('#kind-seg button').forEach(b => b.classList.toggle('active', b.dataset.kind === kind));
  const agent = form.agent.value, preset = form.preset.value;
  form.querySelectorAll('.only').forEach(n => {
    const c = n.classList;
    let show = true;
    if (c.contains('term')) show = kind !== 'web';
    if (c.contains('ssh')) show = kind === 'ssh';
    if (c.contains('web')) show = kind === 'web';
    if (c.contains('localonly')) show = kind === 'local' && !(editingId && sessions.find(x => x.id === editingId)?.kind === 'local');
    if (c.contains('custom')) show = kind !== 'web' && agent === 'custom';
    if (c.contains('ollama')) show = kind !== 'web' && agent === 'ollama';
    if (c.contains('url')) show = kind === 'web' && preset === 'custom';
    n.hidden = !show;
  });
}
form.querySelectorAll('#kind-seg button').forEach(b => b.onclick = () => { kind = b.dataset.kind; syncDialog(); });
form.agent.onchange = () => { syncDialog(); if (form.agent.value === 'ollama') fillOllamaModels(); };
form.preset.onchange = syncDialog;
form.host.addEventListener('change', () => { if (form.agent.value === 'ollama') fillOllamaModels(); });
async function fillOllamaModels() {
  const where = kind === 'ssh' ? form.host.value.trim() : 'local';
  const sel = form.model, note = $('#ollama-note');
  sel.innerHTML = `<option>${esc(t('Loading models…'))}</option>`; note.textContent = '';
  const r = await window.hub.ollamaModels(where);
  if (r.ok) {
    sel.innerHTML = r.models.map(m => `<option value="${esc(m.name)}">${esc(m.name)}${m.cloud ? ' ☁' : ''}</option>`).join('') || `<option value="">${esc(t('No models installed'))}</option>`;
  } else {
    sel.innerHTML = `<option value="">—</option>`;
    note.innerHTML = r.error === 'not-running' ? `${esc(t('Ollama is not running there.'))} <button type="button" class="sm" id="ollama-start">${esc(t('Start Ollama'))}</button>` : esc(r.error);
    $('#ollama-start')?.addEventListener('click', async () => { note.textContent = t('Starting…'); const s = await window.hub.ollamaStart(where); s.ok ? fillOllamaModels() : (note.textContent = s.error); });
  }
}
let editingId = null;
function setLabel(el, key) { el.dataset.i18n = key; el.textContent = t(key); }
function openDialog(existing) {
  form.reset();
  form.tmux.checked = SETTINGS.tmuxDefault; form.worktree.checked = SETTINGS.worktreeDefault;
  editingId = existing?.id || null;
  kind = existing?.kind || 'local';
  setLabel($('#dlg-title'), existing ? 'Edit session' : 'New session');
  setLabel($('#dlg-ok'), existing ? 'Save' : 'Add');
  if (existing) {
    form.name.value = existing.name || '';
    if (existing.kind === 'web') {
      const opt = [...form.preset.options].find(o => o.value === existing.url);
      form.preset.value = opt ? existing.url : 'custom';
      form.url.value = opt ? '' : existing.url;
    } else {
      form.agent.value = existing.agent || 'claude';
      form.command.value = existing.command || '';
      form.cwd.value = existing.cwd || '';
      form.theme.value = existing.theme || '';
      if (existing.kind === 'ssh') form.host.value = existing.host || '';
      form.tmux.checked = existing.kind === 'ssh' ? existing.tmux !== false : !!existing.tmux;
    }
  }
  syncDialog();
  if (existing?.agent === 'ollama') fillOllamaModels().then(() => { form.model.value = existing.model || ''; });
  dlg.showModal(); form.name.focus();
}
$('#add-btn').onclick = openDialog; $('#empty-add').onclick = openDialog;

dlg.addEventListener('close', () => {
  if (dlg.returnValue !== 'ok') return;
  const f = form;
  const s = { id: uid(), kind };
  if (kind === 'web') {
    s.url = f.preset.value === 'custom' ? f.url.value.trim() : f.preset.value;
    if (!/^https?:\/\//.test(s.url)) return alert(t('That URL does not look right'));
    s.name = f.name.value.trim() || f.preset.selectedOptions[0].textContent;
  } else {
    s.agent = f.agent.value;
    s.command = f.command.value.trim();
    if (s.agent === 'ollama') { s.model = f.model.value; if (!s.model) return alert(t('Pick a model')); }
    s.cwd = f.cwd.value.trim();
    if (kind === 'ssh') {
      s.host = f.host.value.trim();
      if (!s.host) return alert(t('Enter a host'));
    }
    s.tmux = f.tmux.checked;
    s.name = f.name.value.trim() || `${s.agent === 'ollama' ? s.model : AGENT_LABEL[s.agent]}${kind === 'ssh' ? '@' + s.host : ''}`;
    if (f.theme.value) s.theme = f.theme.value;
  }
  if (editingId) return applyEdit(sessions.find(x => x.id === editingId), s);
  if (kind === 'local' && f.worktree.checked) return withWorktree(s, s.cwd, s.name).then(ok => ok && addSession(s));
  addSession(s);
});

// Save edits to a session. Name and theme apply at once; launch settings apply on the next (re)start.
const LAUNCH_KEYS = ['agent', 'command', 'cwd', 'host', 'tmux', 'model', 'url'];
function applyEdit(old, n) {
  if (!old) return;
  if (old.kind !== n.kind) {
    // Local ↔ SSH ↔ Web: the tile itself changes (terminal or web view), so rebuild it in place.
    if (isTerm(old)) window.hub.stop(old.id);
    const v = views.get(old.id), next = v?.tile.nextSibling;
    v?.term?.dispose(); v?.tile.remove();
    views.delete(old.id); status.delete(old.id); inbox.delete(old.id);
    for (const k of Object.keys(old)) if (k !== 'id') delete old[k];
    Object.assign(old, n, { id: old.id });
    persist();
    createTile(old, { autostart: true });
    if (next) $('#tiles').insertBefore(views.get(old.id).tile, next);
    applyLayout(); render();
    return;
  }
  // a server session's tmux name used to follow its name: pin it so a rename keeps reattaching to the same tmux
  if (old.kind === 'ssh' && !old.tmuxName && !old.attach) old.tmuxName = 'hub-' + slugify(old);
  const launchChanged = LAUNCH_KEYS.some(k => (old[k] ?? '') !== (n[k] ?? ''));
  if (old.host !== n.host || old.cwd !== n.cwd) delete old.resume;     // a resumed conversation belongs to its folder
  for (const k of [...LAUNCH_KEYS, 'name', 'theme']) { if (n[k] === undefined || n[k] === '') delete old[k]; else old[k] = n[k]; }
  persist();
  const v = views.get(old.id);
  if (v) {
    v.tile.querySelector('.t-name').textContent = old.name;
    v.tile.querySelector('.tile-head .badge').outerHTML = badge(agentOf(old));
    v.tile.querySelector('.t-meta').textContent = metaLabel(old);
    applyTheme(old);
    if (old.kind === 'web' && v.webview && launchChanged) v.webview.setAttribute('src', old.url);
    if (v.overlay) v.overlay.querySelector('.ov-sub').textContent = startHint(old);
  }
  render();
  if (launchChanged && isTerm(old) && v?.running && confirm(t('Restart this session now to apply the changes?'))) startSession(old.id);
}

// A link clicked in a terminal: a small menu at the pointer. The browser is first because that is
// where you are already signed in; a tile keeps the page next to the sessions; Copy gives the whole
// link even when the terminal wrapped it over several lines. ⌘-click opens the browser at once.
function openLinkTile(uri) {
  const have = sessions.find(s => s.kind === 'web' && s.url === uri);
  if (have) return setFocus(have.id, { fromUser: true, reveal: true });
  let name; try { name = /^https:\/\/claude\.ai\/(artifact|artifacts|public\/artifacts|code\/artifact)\//i.test(uri) ? t('Artifact') : new URL(uri).host; } catch { return; }
  addSession({ id: uid(), kind: 'web', url: uri, name });
}
function closeLinkMenu() { document.querySelector('.link-pop')?.remove(); }
function openTermLink(uri, e) {
  if (!/^https?:\/\//i.test(uri)) return;
  if (e?.metaKey || e?.ctrlKey) return void window.open(uri);
  closeLinkMenu();
  const pop = el('div', 'link-pop');
  pop.innerHTML = `<div class="link-url" title="${esc(uri)}">${esc(uri.length > 64 ? uri.slice(0, 44) + '…' + uri.slice(-18) : uri)}</div>
    <button type="button" data-a="browser">${esc(t('Open in browser'))}<kbd>⌘ click</kbd></button>
    <button type="button" data-a="tile">${esc(t('Open as a tile here'))}</button>
    <button type="button" data-a="copy">${esc(t('Copy link'))}</button>`;
  document.body.appendChild(pop);
  const x = e?.clientX ?? innerWidth / 2, y = e?.clientY ?? innerHeight / 2, b = pop.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(x, innerWidth - b.width - 8)) + 'px';
  pop.style.top = Math.max(8, Math.min(y + 10, innerHeight - b.height - 8)) + 'px';
  pop.querySelectorAll('button').forEach(btn => btn.onclick = () => {
    const a = btn.dataset.a;
    if (a === 'copy') { window.hub.copyText(uri); btn.textContent = t('Copied'); return setTimeout(closeLinkMenu, 600); }
    closeLinkMenu();
    a === 'tile' ? openLinkTile(uri) : window.open(uri);
  });
  pop.querySelector('button').focus();
}
window.addEventListener('mousedown', e => { if (!e.target.closest('.link-pop')) closeLinkMenu(); }, true);
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeLinkMenu(); }, true);
function addSession(s) {
  if (s.kind === 'ssh' && !s.os) window.hub.sshOs(s.host).then(os => {
    if (os !== 'windows') return;
    s.os = 'windows'; persist();
    const v = views.get(s.id);
    if (v) { v.tile.querySelector('.t-meta').textContent = metaLabel(s); if (v.overlay) v.overlay.querySelector('.ov-sub').textContent = startHint(s); }
  });
  sessions.push(s);
  persist();
  createTile(s, { autostart: true });
  focusedId = s.id;
  applyLayout(); render();
}

// ---------- server discovery ----------
const disc = $('#disc');
function renderServerButtons() {
  const servers = [...new Set(hosts.map(h => h.hostname))];
  $('#disc-servers').innerHTML = servers.map(hn => {
    const accts = hosts.filter(h => h.hostname === hn).map(h => h.alias);
    return `<div class="srv-card" data-hn="${esc(hn)}"><button type="button" class="srv-scan" data-hn="${esc(hn)}" title="${esc(t('Scan this server'))}"><b>${esc(shortHost(hn))}</b> <span>${esc(hn)}${SshConfig.isTailscale(hn) ? ' · Tailscale' : ''}</span></button>
      ${accts.map(a => `<div class="srv-acct"><span>${esc(a)}</span><button type="button" class="ic" data-edit="${esc(a)}" title="${esc(t('Edit'))}">✎</button><button type="button" class="ic" data-del="${esc(a)}" title="${esc(t('Remove from ssh config'))}">🗑</button></div>`).join('')}</div>`;
  }).join('') || `<div class="muted">${t('No hosts in ~/.ssh/config')}</div>`;
  $('#disc-servers').insertAdjacentHTML('afterbegin', `<div class="srv-card" data-hn="local"><button type="button" class="srv-scan" data-hn="local" title="${esc(t('tmux sessions and agents running on this Mac'))}"><b>${esc(t('This Mac'))}</b> <span>local</span></button></div>`);
  const box = $('#disc-servers');
  box.querySelectorAll('.srv-scan').forEach(b => b.onclick = () => probe(b.dataset.hn));
  box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openServerForm(b.dataset.edit));
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => removeServer(b.dataset.del));
}
async function removeServer(alias) {
  const hn = hosts.find(h => h.alias === alias)?.hostname;
  const used = sessions.filter(s => s.kind === 'ssh' && s.host === alias).length;
  if (!confirm(t('Remove "{n}" from ~/.ssh/config?', { n: alias }) + (used ? '\n' + t('{n} session(s) here use it and will stop connecting.', { n: used }) : '') + '\n' + t('A backup is saved as config.agenthub-bak.'))) return;
  const x = await window.hub.sshRemove(alias);
  if (!x.ok) return alert(t(x.error));
  hosts = x.hosts; refreshHostList(); renderServerButtons();
  if ($('#disc-servers .srv-card.active')?.dataset.hn === hn || !hosts.some(h => h.hostname === hn)) $('#disc-results').innerHTML = '';
  if (hosts.some(h => h.hostname === hn) && $('#disc-results').children.length) probe(hn);
}
function openDiscovery(preHost) {
  renderServerButtons();
  $('#srv-form').hidden = true;
  $('#disc-results').innerHTML = `<div class="muted">${t('Pick a server to scan every account on it for tmux sessions and running agents.')}</div>`;
  disc.showModal();
  if (preHost) probe(preHost);
}
$('#disc-btn').onclick = () => openDiscovery();

// ---------- key setup / password login (open a local terminal; the user types the password there) ----------
async function openKeySetup(alias, hostname) {
  const command = await window.hub.sshKeySetup(alias);
  if (!command) return;
  addSession({ id: uid(), kind: 'local', agent: 'custom', name: `key setup · ${alias}`,
    command: `${command} && echo && echo ${JSON.stringify(t('✅ Key login is set up. Go back to Discover servers and pick {h}.', { h: hostname }))}` });
  disc.close();
}
async function openPasswordLogin(alias) {
  const command = await window.hub.sshPasswordLogin(alias);
  if (!command) return;
  addSession({ id: uid(), kind: 'local', agent: 'custom', name: `login · ${alias}`, command });
  disc.close();
}

// ---------- add a server ----------
const srvVals = () => Object.fromEntries([...document.querySelectorAll('#srv-form [data-k]')].map(i => [i.dataset.k, i.value.trim()]));
function srvPreview() {
  const r = SshConfig.hostBlock(srvVals(), hosts.filter(h => h.alias !== srvEditing));
  $('#srv-preview').textContent = r.block ? r.block.trim() : '';
  $('#srv-msg').textContent = r.error && srvVals().alias ? t(r.error) : '';
  $('#srv-save').disabled = !r.block;
}
document.querySelectorAll('#srv-form [data-k]').forEach(i => i.addEventListener('input', srvPreview));
let srvEditing = null;     // alias being edited, or null when adding
const refreshHostList = () => { $('#hosts').innerHTML = hosts.map(h => `<option value="${esc(h.alias)}">${esc(h.user)}@${esc(h.hostname)}</option>`).join(''); };
function openServerForm(alias) {
  const f = $('#srv-form');
  srvEditing = alias || null;
  f.hidden = false;
  const h = alias ? hosts.find(x => x.alias === alias) : null;
  const vals = h ? { alias: h.alias, hostname: h.hostname, user: h.user, port: h.port && h.port !== 22 ? h.port : '', identityFile: h.identityFile || '' } : { user: hosts[0]?.user || '' };
  f.querySelectorAll('[data-k]').forEach(i => (i.value = vals[i.dataset.k] ?? ''));
  $('#srv-save').textContent = t(srvEditing ? 'Save changes' : 'Add to ~/.ssh/config');
  srvPreview(); f.querySelector('[data-k="alias"]').focus(); f.scrollIntoView({ block: 'nearest' });
}
$('#srv-add-btn').onclick = () => { const f = $('#srv-form'); if (!f.hidden && !srvEditing) { f.hidden = true; return; } openServerForm(null); };
$('#srv-cancel').onclick = () => { $('#srv-form').hidden = true; };
$('#srv-save').onclick = async () => {
  const msg = $('#srv-msg');
  const was = srvEditing;
  const r = was ? await window.hub.sshUpdate(was, srvVals()) : await window.hub.sshAdd(srvVals());
  if (!r.ok) { msg.textContent = t(r.error); return; }
  hosts = r.hosts;
  if (was && was !== r.alias) { sessions.forEach(s => { if (s.kind === 'ssh' && s.host === was) s.host = r.alias; }); persist(); render(); }   // sessions follow a rename
  srvEditing = null;
  refreshHostList();
  renderServerButtons();
  $('#srv-form').hidden = true;
  const added = hosts.find(h => h.alias === r.alias);
  const box = $('#disc-results');
  box.innerHTML = `<div class="muted">${esc(t('Added {n}. Testing key login…', { n: r.alias }))}</div>`;
  const test = await window.hub.sshTest(r.alias);
  if (test.ok) { probe(added.hostname); return; }
  const why = { auth: t('Key login is not set up on this server yet.'), hostkey: t('The server’s host key changed. Check it before connecting (this can mean someone is intercepting).'), network: t('Could not reach the server.') }[test.reason] || t('Connection failed: {e}', { e: test.error });
  box.innerHTML = `<div class="srv-result"><b>${esc(r.alias)}</b> <span class="muted">${esc(added.user)}@${esc(added.hostname)}</span><div class="err">${esc(why)}</div><div class="muted small">${esc(test.error || '')}</div>
    ${test.reason === 'auth' ? `<button class="primary sm" id="srv-keysetup">${esc(t('Set up key login'))}</button> <span class="muted small">${esc(t('Opens a terminal running ssh-copy-id; you type the server password there once.'))}</span>` : ''}
    ${test.reason === 'auth' ? `<button class="sm" id="srv-pwlogin">${esc(t('Log in with password'))}</button>` : ''}
    <button class="sm" id="srv-retest">${esc(t('Test again'))}</button></div>`;
  $('#srv-keysetup')?.addEventListener('click', () => openKeySetup(r.alias, added.hostname));
  $('#srv-pwlogin')?.addEventListener('click', () => openPasswordLogin(r.alias));
  $('#srv-retest').onclick = async () => { const x = await window.hub.sshTest(r.alias); if (x.ok) probe(added.hostname); else $('#srv-retest').textContent = t('Still failing: {e}', { e: x.error }).slice(0, 80); };
};
$('#disc-close').onclick = () => disc.close();

async function probe(hn) {
  $('#disc-servers').querySelectorAll('.srv-card').forEach(b => b.classList.toggle('active', b.dataset.hn === hn));
  const box = $('#disc-results');
  box.innerHTML = `<div class="muted">${esc(t('Scanning {h}… (key auth only; accounts that need a password are skipped)', { h: hn }))}</div>`;
  const results = await window.hub.probe(hn);
  box.innerHTML = '';
  const ts = results.find(r => r.tailscale)?.tailscale;
  if (ts && !SshConfig.isTailscale(hn)) {
    const tip = el('div', 'ts-tip');
    tip.innerHTML = `<span>${esc(t('This server is on Tailscale ({ip}). Switch to that address and it stays reachable when you leave this network.', { ip: ts }))}</span><button class="sm">${esc(t('Use Tailscale address'))}</button>`;
    tip.querySelector('button').onclick = async () => {
      if (!confirm(t('Change the address of {n} in ~/.ssh/config from {a} to {b}?', { n: results.map(r => r.alias).join(', '), a: hn, b: ts }) + '\n' + t('A backup is saved as config.agenthub-bak.'))) return;
      const x = await window.hub.sshTailscale(hn, ts);
      if (!x.ok) return alert(t(x.error));
      hosts = x.hosts; refreshHostList(); renderServerButtons(); render(); probe(ts);
    };
    box.appendChild(tip);
  }
  for (const r of results) {
    const sec = el('section', 'acct');
    const tools = r.ok ? (r.os === 'windows' ? '<span class="tool on">windows</span>' : '') + ['claude', 'codex', 'agy', 'ollama'].map(a => `<span class="tool ${r.has?.[a] ? 'on' : ''}">${a}</span>`).join('') + ['gemini', 'opencode', 'cursor', 'muse', ...Agents.plugins().map(a => a.id)].filter(a => r.has?.[a]).map(a => `<span class="tool on">${a}</span>`).join('') + `<span class="tool ${r.hasTmux ? 'on' : ''}">tmux</span>` : '';
    sec.innerHTML = `<div class="acct-head"><b>${esc(r.alias)}</b><button type="button" class="ic" data-srv="edit" title="${esc(tr('Edit'))}">✎</button><button type="button" class="ic" data-srv="del" title="${esc(tr('Remove from ssh config'))}">🗑</button><span class="muted">${esc(r.user || '')}@${esc(hn)}</span>${tools}<span class="spacer"></span>
      ${r.ok ? `<span class="new-btns">${t('New:')} ${['claude', 'codex', 'agy', 'gemini', 'opencode', 'cursor', 'muse', ...Agents.plugins().map(a => a.id), 'shell'].filter(a => a === 'shell' || r.has?.[a]).map(a => `<button type="button" data-new="${a}">${AGENT_LABEL[a]}</button>`).join('')}</span>` : ''}</div>`;
    if (r.alias === 'local') { sec.querySelectorAll('[data-srv]').forEach(b => b.remove()); sec.querySelector('.acct-head b').textContent = t('This Mac'); }
    else sec.querySelector('[data-srv="edit"]').onclick = () => openServerForm(r.alias);
    if (r.alias !== 'local') sec.querySelector('[data-srv="del"]').onclick = () => removeServer(r.alias);
    if (!r.ok) {
      const err = el('div', 'err', esc(t('Connection failed: {e}', { e: r.error })));
      if (/No route to host/i.test(r.error)) {
        const tip = el('div', 'acct-fix');
        tip.innerHTML = `<span class="muted small">${esc(t('If the server is up, macOS may be blocking Agent Hub from the local network: allow it under Privacy & Security → Local Network, then try again.'))}</span><button class="sm">${esc(t('Open Local Network settings'))}</button>`;
        tip.querySelector('button').onclick = () => window.hub.openLocalNetwork();
        err.appendChild(tip);
      }
      if (SshConfig.classifyError(r.error) === 'auth') {
        const btns = el('div', 'acct-fix');
        btns.innerHTML = `<button class="primary sm">${esc(t('Set up key login'))}</button><button class="sm">${esc(t('Log in with password'))}</button>
          <span class="muted small">${esc(t('Both open a terminal where you type the server password once. Agent Hub never sees or stores it.'))}</span>`;
        const [kb, pb] = btns.querySelectorAll('button');
        kb.onclick = () => openKeySetup(r.alias, hn);
        pb.onclick = () => openPasswordLogin(r.alias);
        err.appendChild(btns);
      }
      sec.appendChild(err);
    }
    if (r.ok && r.os === 'windows') sec.appendChild(el('div', 'muted small win-note', esc(t('Windows server: sessions run in PowerShell without tmux, so they end when Agent Hub closes. Server-side usage and room participants (except Ollama) are not supported yet.'))));
    const rows = el('div', 'rows');
    for (const t of r.tmux) {
      const open = sessions.some(s => sameWhere(s, r) && (s.attach || (s.kind === 'ssh' ? s.tmux !== false : s.tmux)) && (s.attach === t.name || (s.tmuxName || 'hub-' + slugify(s)) === t.name));
      const row = el('div', 'row');
      row.innerHTML = `<span class="kind tmux">tmux</span><b>${esc(t.name)}</b><span class="muted">${esc(t.cmd)} · ${esc(t.cwd)}${t.attached ? esc(tr(' · {n} attached', { n: t.attached })) : ''}</span><span class="spacer"></span>
        ${open ? `<span class="muted">${tr('Open')}</span>` : `<button type="button" class="primary sm">${tr('Attach')}</button>`}`;
      row.querySelector('button')?.addEventListener('click', () => {
        const agent = /claude/.test(t.cmd) ? 'claude' : /codex/.test(t.cmd) ? 'codex' : /agy/.test(t.cmd) ? 'agy' : (/claude|codex|agy/.exec(t.name)?.[0] || 'shell');
        addSession({ id: uid(), ...whereOf(r), attach: t.name, agent, name: `${t.name} · ${shortHost(hn)}` });
        disc.close();
      });
      rows.appendChild(row);
    }
    for (const p of r.procs) {
      if (p.inTmux) continue; // processes inside tmux are reachable through the tmux session above
      const agent = /(^|\/)codex/.test(p.args) ? 'codex' : /(^|\/)agy/.test(p.args) ? 'agy' : 'claude';
      const folder = p.cwd.split('/').filter(Boolean).pop() || '~';
      const row = el('div', 'row');
      row.innerHTML = `<span class="kind bare">${esc(p.tty)}</span><b>${esc(folder)}</b><span class="muted" title="${esc(p.cwd)}">${esc(p.args.slice(0, 40))} · ${esc(t('{t} running', { t: p.etime }))}</span><span class="spacer"></span>
        <span class="muted small" title="${t('Owned by another terminal outside tmux, so its screen can’t be taken over')}">${t('Can’t attach')}</span>
        ${agent === 'claude' && (r.convos || []).some(c => c.cwd === p.cwd) ? `<button type="button" class="sm primary" data-resume>${esc(t('Resume here ▾'))}</button>` : ''}
        <button type="button" class="sm" data-new>${esc(t('New {a} here', { a: AGENT_LABEL[agent] }))}</button>`;
      row.querySelector('[data-new]').onclick = () => {
        addSession({ id: uid(), ...whereOf(r), agent, cwd: p.cwd, tmux: !!r.hasTmux, name: `${folder} · ${shortHost(hn)}` });
        disc.close();
      };
      rows.appendChild(row);
      // Resume: list this folder's recent conversations; open the chosen one with `claude --resume <id>` in tmux.
      const rb = row.querySelector('[data-resume]');
      if (rb) {
        const panel = el('div', 'resume-panel');
        panel.hidden = true;
        const convos = r.convos.filter(c => c.cwd === p.cwd);
        // The desktop app's own sessions are never stopped from here: that would break the session in the app.
        const stopRow = p.desktop
          ? `<div class="muted small resume-note">${esc(t('Started by the Claude desktop app, so it keeps running. Pick a conversation that is not in use.'))}</div>`
          : `<label class="check small"><input type="checkbox" checked> ${esc(t('Stop the original process ({tty}) first — two processes writing one conversation can conflict', { tty: p.tty }))}</label>`;
        const whoHas = c => c.open.desktop ? t('the Claude desktop app') : t('another process (pid {pid})', { pid: c.open.pid });
        panel.innerHTML = stopRow +
          convos.map((c, i) => `<button type="button" class="convo${c.open ? ' in-use' : ''}" data-cid="${esc(c.id)}"><span>↻ ${esc(c.title || c.id.slice(0, 8))}</span><span class="muted small">${c.open ? `<span class="chip-use" title="${esc(t('Open in {who} right now', { who: whoHas(c) }))}">${esc(t('In use'))}</span> ` : ''}${esc(agoMs(c.mtime))}${i === 0 ? ' · ' + esc(t('most recent')) : ''}</span></button>`).join('');
        rb.onclick = () => { panel.hidden = !panel.hidden; };
        panel.querySelectorAll('[data-cid]').forEach(b => b.onclick = async () => {
          const c = convos.find(x => x.id === b.dataset.cid);
          const stop = !!panel.querySelector('input')?.checked;
          // In use, and stopping this row's process would not free it → ask before opening it twice.
          if (c.open && !(stop && c.open.rowPid === String(p.pid)) &&
              !confirm(t('This conversation is open in {who} right now. Opening it here as well can mix up the two. Open it anyway?', { who: whoHas(c) }))) return;
          if (stop) {
            b.disabled = true;
            const ok = await window.hub.remoteKill(r.alias, p.pid);
            if (!ok && !confirm(t('Could not stop the original process. Resume anyway?'))) { b.disabled = false; return; }
          }
          addSession({ id: uid(), ...whereOf(r), agent: 'claude', cwd: p.cwd, tmux: !!r.hasTmux, resume: c.id, name: `${(c.title || folder).slice(0, 24)} · ${shortHost(hn)}` });
          disc.close();
        });
        rows.appendChild(panel);
      }
    }
    if (r.ollamaModels?.length) {
      const row = el('div', 'row ollama-row');
      row.innerHTML = `<span class="kind tmux">ollama</span><span class="muted">${esc(t('Models'))}:</span>` + r.ollamaModels.map(m => `<button type="button" class="sm" data-om="${esc(m)}">${esc(m)}</button>`).join('');
      row.querySelectorAll('[data-om]').forEach(b => b.onclick = () => {
        addSession({ id: uid(), ...whereOf(r), agent: 'ollama', model: b.dataset.om, tmux: !!r.hasTmux, name: `${b.dataset.om} · ${shortHost(hn)}` });
        disc.close();
      });
      rows.appendChild(row);
    }
    if (r.ok && !rows.children.length) rows.appendChild(el('div', 'muted', t('No tmux sessions or agents running')));
    sec.appendChild(rows);
    sec.querySelectorAll('[data-new]').forEach(b => b.onclick = () => {
      const agent = b.dataset.new;
      addSession({ id: uid(), ...whereOf(r), agent, tmux: !!r.hasTmux, os: r.os === 'windows' ? 'windows' : undefined, name: `${AGENT_LABEL[agent]} · ${r.alias}` });
      disc.close();
    });
    box.appendChild(sec);
  }
}
const slugify = s => (s.name || s.id).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || s.id;


// ---------- language ----------
function setLang(lang) {
  LANG = lang;
  try { localStorage.setItem('lang', lang); } catch {}
  window.hub.setLang(lang);
  applyStaticI18n();
  document.querySelectorAll('.lang-switch button').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
  $('#f-theme').innerHTML = `<option value="">${esc(t('Agent default'))}</option>` + Object.entries(THEMES).map(([k, th]) => `<option value="${k}">${esc(th.label)}</option>`).join('');
  for (const s of sessions) { const v = views.get(s.id); if (v?.overlay) v.overlay.querySelector('.ov-sub').textContent = startHint(s); }
  $('#cards').innerHTML = '';   // cards are rebuilt
  render();
  if (typeof renderUsage === 'function') renderUsage();
}
document.querySelectorAll('.lang-switch button').forEach(b => b.onclick = () => setLang(b.dataset.lang));
