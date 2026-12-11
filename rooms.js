// Agent Hub — collaboration rooms (renderer side). The engine lives in collab.js (main process).
const KIND_COLOR = { claude: '#d97757', codex: '#10a37f', agy: '#8ab4f8', cursor: '#b9bec9', ollama: '#d4d4d4' };
const KIND_LABEL = { claude: 'Claude Code', codex: 'Codex', agy: 'agy', cursor: 'Cursor', ollama: 'Ollama' };
const MODE_LABEL = { roundtable: '🗣 Roundtable', build: '🛠 Build loop', chat: '💬 Group chat', talk: '🎭 Free talk' };
const MODE_HELP = {
  roundtable: 'Everyone answers on their own, then reads the others and revises. One participant (★) writes the final answer.',
  build: 'Planner writes a plan → builder edits the workspace → reviewers reply APPROVED or CHANGES REQUESTED. Repeats up to “Rounds” times.',
  chat: 'A group chat. Everyone replies in turn; @Name hands the turn to a specific agent.',
  talk: 'The agents run the conversation themselves: each one adds a piece and picks who goes next, until they agree it is done or the turn limit is reached. Give each a character if you like. You can drop in a message at any time.',
};
const ROLES = { roundtable: ['debater'], build: ['planner', 'builder', 'reviewer'], chat: ['member'], talk: ['voice'] };
const roomMsgs = new Map();   // room id -> Map(msg id -> msg)

const roomCfg = s => ({ verify: s.verify, id: s.id, name: s.name, mode: s.mode, task: s.task, cwd: s.cwd, rounds: s.rounds, allowEdits: s.allowEdits, interject: s.interject, participants: s.participants });
const roomMeta = s => `${t(MODE_LABEL[s.mode] || s.mode)} · ${s.participants.map(p => p.name).join(', ')}`;

function roomPreview(id) {
  const msgs = [...(roomMsgs.get(id)?.values() || [])].filter(m => m.text && m.kind !== 'note');
  const last = msgs[msgs.length - 1];
  return last ? `[${last.from}]\n${last.text.replace(/\*\*/g, '').slice(-900)}` : '';
}

// minimal, safe markdown: **bold**, `code`, ```blocks```
const md = s => esc(s)
  .replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, c) => `<pre class="m-code">${c}</pre>`)
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');

// ---------- tile ----------
function createRoomView(s, v, body) {
  body.classList.add('room-body');
  body.innerHTML = `
    <div class="room">
      <div class="room-bar">
        <span class="mode-badge">${esc(t(MODE_LABEL[s.mode]))}</span>
        ${s.participants.map(p => `<span class="pchip" style="--c:${KIND_COLOR[p.kind]}" title="${esc(KIND_LABEL[p.kind] + (p.model ? ' ' + p.model : '') + (p.host ? ' @' + p.host : ' (local)'))}"><i></i>${esc(p.name)}${p.role && !['member', 'debater'].includes(p.role) ? `<small>${esc(t(p.role))}</small>` : ''}${p.synth && s.mode === 'roundtable' ? ' ★' : ''}</span>`).join('')}
        <span class="spacer"></span>
        <span class="room-cost muted"></span>
        <button class="sm room-run">${esc(t('▶ Run'))}</button>
        <button class="sm ghost room-clear" title="${esc(t('Clear transcript'))}">⌫</button>
      </div>
      <div class="room-log"></div>
      <div class="room-compose">
        <textarea rows="1" placeholder="${esc(t(s.mode === 'chat' ? 'Message the room… (@Name to address one agent)' : 'Add guidance for the agents… (sent with the next run)'))}"></textarea>
        <button class="primary sm room-send">${esc(t('Send'))}</button>
      </div>
    </div>`;
  v.room = { log: body.querySelector('.room-log'), run: body.querySelector('.room-run'), cost: body.querySelector('.room-cost') };
  roomMsgs.set(s.id, new Map());
  status.set(s.id, { state: 'idle' });

  v.room.run.onclick = () => status.get(s.id)?.state === 'working' ? window.hub.roomStop(s.id) : runRoom(s);
  body.querySelector('.room-clear').onclick = async () => {
    if (!confirm(t('Clear this room’s transcript?'))) return;
    v.room.clearing = true;
    await window.hub.roomClear(roomCfg(s));
    v.room.clearing = false;
    roomMsgs.get(s.id).clear(); v.room.log.innerHTML = ''; inbox.delete(s.id); render();
  };
  const ta = body.querySelector('textarea');
  autoGrow(ta);
  const send = () => { const text = ta.value.trim(); if (!text) return; ta.value = ''; ta.style.height = 'auto'; roomPost(s, text); };
  body.querySelector('.room-send').onclick = send;
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });

  window.hub.roomHistory(roomCfg(s)).then(h => {
    for (const m of h.messages) upsertMsg(s.id, m);
    setRoomCost(s.id, h.cost);
  });
}

function runRoom(s) { window.hub.roomRun(roomCfg(s)); }
function roomPost(s, text) { window.hub.roomRun(roomCfg(s), text); inbox.delete(s.id); renderInbox(); }

function setRoomCost(id, cost) {
  const v = views.get(id); if (!v?.room) return;
  // Claude Code reports what the tokens would cost at API prices; on a subscription nothing extra is billed.
  v.room.cost.textContent = cost ? `≈ $${cost.toFixed(2)} ${t('API equiv.')}` : '';
  v.room.cost.title = cost ? t('Estimate at API prices, reported by Claude Code. On a subscription plan this is not charged; it only shows how much usage the room consumed.') : '';
}

function upsertMsg(id, m) {
  const v = views.get(id); if (!v?.room) return;
  roomMsgs.get(id).set(m.id, m);
  const log = v.room.log;
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  let node = log.querySelector(`[data-mid="${m.id}"]`);
  if (!node) {
    node = el('div', `msg ${m.kind || 'agent'}`);
    node.dataset.mid = m.id;
    log.appendChild(node);
  }
  const s = sessions.find(x => x.id === id);
  const p = s?.participants.find(x => x.id === m.pid);
  node.style.setProperty('--c', p ? KIND_COLOR[p.kind] : m.kind === 'user' ? 'var(--accent)' : 'var(--muted)');
  node.classList.toggle('streaming', m.status === 'streaming');
  node.classList.toggle('error', m.status === 'error');
  if (m.kind === 'note') { node.innerHTML = `<div class="m-note">${esc(m.text)}</div>`; }
  else if (m.kind === 'check') { node.style.setProperty('--c', m.ok ? 'var(--working)' : 'var(--dead)'); node.innerHTML = `<pre class="m-check">${esc(m.text)}</pre>`; }
  else node.innerHTML = `
    <div class="m-head"><i></i><b>${esc(m.from)}</b>${m.role && !['member', 'user', 'debater', 'voice'].includes(m.role) ? `<span class="m-role">${esc(t(m.role))}</span>` : ''}${m.interject ? `<span class="m-next cut">${esc(t('interjects'))}</span>` : ''}${m.next ? `<span class="m-next">→ ${esc(m.next === 'END' ? t('proposes to end') : m.next)}</span>` : ''}
      ${m.status === 'streaming' ? `<span class="m-live">${esc(t('thinking…'))}</span>` : ''}<span class="spacer"></span>
      ${m.cost ? `<span class="muted" title="${esc(t('Estimate at API prices, reported by Claude Code. On a subscription plan this is not charged; it only shows how much usage the room consumed.'))}">≈ $${m.cost.toFixed(3)}</span>` : ''}<span class="muted">${new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
    ${m.tools?.length ? `<div class="m-tools">${m.tools.slice(-6).map(x => `<span>⚙ ${esc(x)}</span>`).join('')}</div>` : ''}
    <div class="m-body">${md(m.text || '')}</div>
    ${m.error ? `<div class="m-err">⚠️ ${esc(m.error)}</div>` : ''}`;
  if (nearBottom) log.scrollTop = log.scrollHeight;
}

window.hub.on('room:msg', ({ id, msg }) => { if (views.get(id)?.room?.clearing) return; upsertMsg(id, msg); if (inbox.has(id)) schedulePreview(id); });
window.hub.on('room:status', ({ id, status: st, detail, cost }) => {
  const v = views.get(id); if (!v?.room) return;
  setRoomCost(id, cost);
  if (st === 'running' && status.get(id)?.state === 'working') return;
  const state = st === 'running' ? 'working' : st === 'error' ? 'waiting' : st === 'stopped' ? 'stopped' : 'idle';
  const prev = status.get(id)?.state;
  status.set(id, { ...(status.get(id) || {}), state, detail });
  v.room.run.textContent = state === 'working' ? t('■ Stop') : t('▶ Run');
  v.room.run.classList.toggle('stop', state === 'working');
  if (st === 'done' && prev === 'working') inbox.set(id, { kind: 'done', detail: `🤝 ${t('Finished')}`, ts: Date.now() });
  else if (st === 'error') { inbox.set(id, { kind: 'waiting', detail: `⚠️ ${detail}`, ts: Date.now() }); follow(id); }
  else if (st === 'running') inbox.delete(id);
  render();
});

// ---------- dialog ----------
const rdlg = $('#room-dlg'), rform = $('#room-form');
let rmode = 'roundtable', plist = [];
const ollamaCache = new Map();

function whereOptions(sel) {
  return `<option value="local"${!sel ? ' selected' : ''}>${esc(t('This Mac'))}</option>` +
    hosts.map(h => `<option value="${esc(h.alias)}"${sel === h.alias ? ' selected' : ''}>${esc(h.alias)} (${esc(h.user)}@${esc(shortHost(h.hostname))})</option>`).join('');
}

function defaultName(p) {
  const base = p.kind === 'ollama' ? (p.model || 'Ollama').split(':')[0] : KIND_LABEL[p.kind].split(' ')[0];
  const at = p.host ? '@' + shortHost(hostOf(p.host)?.hostname || p.host) : '';
  let name = (base + at).replace(/\s+/g, '');
  let n = 2;
  while (plist.some(o => o !== p && o.name === name)) name = `${base}${at}-${n++}`;
  return name;
}

function assignRoles() {
  plist.forEach((p, i) => {
    if (rmode === 'roundtable') { p.role = 'debater'; p.synth = p.synth ?? i === 0; }
    else if (rmode === 'chat') p.role = 'member';
    else if (rmode === 'talk') p.role = 'voice';
    else if (!ROLES.build.includes(p.role)) p.role = plist.length === 1 ? 'builder' : i === 0 && plist.length > 2 ? 'planner' : i === (plist.length > 2 ? 1 : 0) ? 'builder' : 'reviewer';
  });
  if (rmode === 'roundtable' && !plist.some(p => p.synth) && plist[0]) plist[0].synth = true;
}

async function ollamaModelsFor(where) {
  if (!ollamaCache.has(where)) ollamaCache.set(where, window.hub.ollamaModels(where));
  return ollamaCache.get(where);
}

function renderPlist() {
  const box = $('#plist');
  box.innerHTML = '';
  plist.forEach((p, i) => {
    const row = el('div', 'prow');
    row.style.setProperty('--c', KIND_COLOR[p.kind]);
    row.innerHTML = `<i></i>
      <select data-f="kind">${Object.entries(KIND_LABEL).map(([k, l]) => `<option value="${k}"${p.kind === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <select data-f="host">${whereOptions(p.host)}</select>
      ${p.kind === 'ollama' ? `<select data-f="model"><option>${esc(t('Loading models…'))}</option></select>` : `<input data-f="model" placeholder="${esc(t('default model'))}" value="${esc(p.model || '')}">`}
      <input data-f="name" value="${esc(p.name)}" class="pname">
      ${rmode === 'build' ? `<select data-f="role">${ROLES.build.map(r => `<option value="${r}"${p.role === r ? ' selected' : ''}>${esc(t(r))}</option>`).join('')}</select>` : ''}
      ${rmode === 'talk' ? `<input data-f="persona" class="ppersona" placeholder="${esc(t('character or stance (optional)'))}" value="${esc(p.persona || '')}">` : ''}
      ${rmode === 'roundtable' ? `<label class="synth" title="${esc(t('Writes the final answer'))}"><input type="radio" name="synth" ${p.synth ? 'checked' : ''}>★</label>` : ''}
      <button type="button" class="ic" data-del title="${esc(t('Remove'))}">✕</button>`;
    row.querySelectorAll('[data-f]').forEach(inp => inp.onchange = () => {
      const f = inp.dataset.f;
      const auto = p.name === defaultName(p);
      p[f] = f === 'host' ? (inp.value === 'local' ? null : inp.value) : inp.value;
      if (f === 'kind') p.model = '';
      if (f !== 'name' && auto) p.name = defaultName(p);
      if (f === 'kind' || f === 'host') renderPlist(); else if (f !== 'name') row.querySelector('.pname').value = p.name;
    });
    row.querySelector('.synth input')?.addEventListener('change', () => { plist.forEach(o => (o.synth = o === p)); });
    row.querySelector('[data-del]').onclick = () => { plist.splice(i, 1); assignRoles(); renderPlist(); };
    if (p.kind === 'ollama') {
      const sel = row.querySelector('select[data-f="model"]');
      ollamaModelsFor(p.host || 'local').then(r => {
        if (!r.ok) { sel.innerHTML = `<option value="">${esc(r.error === 'not-running' ? t('Ollama not running') : r.error)}</option>`; return; }
        sel.innerHTML = r.models.map(m => `<option value="${esc(m.name)}"${m.name === p.model ? ' selected' : ''}>${esc(m.name)}${m.cloud ? ' ☁' : ''}</option>`).join('');
        if (!p.model || !r.models.some(m => m.name === p.model)) { const auto = p.name === defaultName(p); p.model = r.models[0]?.name || ''; if (auto) { p.name = defaultName(p); row.querySelector('.pname').value = p.name; } }
      });
    }
    box.appendChild(row);
  });
}

function syncMode() {
  rform.querySelectorAll('#mode-seg button').forEach(b => b.classList.toggle('active', b.dataset.mode === rmode));
  $('#mode-help').textContent = t(MODE_HELP[rmode]);
  rform.querySelectorAll('.only-build').forEach(n => (n.hidden = rmode !== 'build'));
  rform.querySelectorAll('.only-talk').forEach(n => (n.hidden = rmode !== 'talk'));
  rform.rounds.closest('label').hidden = rmode === 'chat';
  const talk = rmode === 'talk';
  rform.rounds.max = talk ? 40 : 5; rform.rounds.min = talk ? 2 : 1;
  rform.rounds.value = talk ? 12 : rmode === 'build' ? 3 : 2;
  rform.rounds.closest('label').querySelector('span').textContent = t(talk ? 'Max turns' : 'Rounds');
  assignRoles(); renderPlist();
}
rform.querySelectorAll('#mode-seg button').forEach(b => b.onclick = () => { rmode = b.dataset.mode; plist.forEach(p => { p.role = ''; }); syncMode(); });
$('#p-add').onclick = () => {
  const p = { id: uid(), kind: 'ollama', host: null, model: '', role: '' };
  p.name = defaultName(p); plist.push(p); assignRoles(); renderPlist();
};
let editingRoomId = null;
function openRoomDialog(existing) {
  rform.reset(); ollamaCache.clear();
  editingRoomId = existing?.kind === 'room' ? existing.id : null;
  const e = editingRoomId ? existing : null;
  rmode = e?.mode || 'roundtable';
  plist = e ? e.participants.map(p => ({ ...p })) : [{ id: uid(), kind: 'claude', host: null, model: '' }, { id: uid(), kind: 'agy', host: null, model: '' }];
  if (!e) plist.forEach(p => (p.name = defaultName(p)));
  $('#room-dlg-title').dataset.i18n = e ? 'Edit room' : '🤝 New room';
  $('#room-dlg-ok').dataset.i18n = e ? 'Save' : 'Create & start';
  syncMode();
  if (e) {
    rform.name.value = e.name || ''; rform.task.value = e.task || ''; rform.cwd.value = e.cwd || '';
    rform.rounds.value = e.rounds || 2; rform.allowEdits.checked = !!e.allowEdits; rform.interject.checked = e.interject !== false; rform.verify.value = e.verify || '';
  }
  applyStaticI18n(rdlg); rdlg.showModal(); rform.name.focus();
}
$('#room-btn').onclick = () => openRoomDialog();

rdlg.addEventListener('close', () => {
  if (rdlg.returnValue !== 'ok') return;
  const f = rform;
  const task = f.task.value.trim();
  if (rmode !== 'chat' && !task) return alert(t('Describe the task first'));
  if (!plist.length) return alert(t('Add at least one participant'));
  if (plist.some(p => p.kind === 'ollama' && !p.model)) return alert(t('Pick a model for every Ollama participant'));
  if (rmode === 'build' && !plist.some(p => p.role === 'builder')) return alert(t('Build mode needs a builder'));
  if (rmode === 'build' && plist.some(p => p.role === 'builder' && (p.kind === 'ollama' || p.host))) return alert(t('The builder must be a local Claude Code, Codex, agy or Cursor (it edits the workspace)'));
  const s = {
    id: editingRoomId || uid(), kind: 'room', mode: rmode, task, cwd: f.cwd.value.trim(), verify: rmode === 'build' ? f.verify.value.trim() : '', rounds: Number(f.rounds.value) || 2, interject: f.interject.checked, allowEdits: f.allowEdits.checked,
    participants: plist.map(p => ({ ...p })),
    name: f.name.value.trim() || `${t(MODE_LABEL[rmode]).replace(/^\S+\s/, '')} · ${task.slice(0, 24) || plist.map(p => p.name).join(', ')}`,
  };
  if (editingRoomId) {
    // Rebuild the tile in place with the new settings; the transcript is kept by the engine.
    const old = sessions.find(x => x.id === editingRoomId);
    Object.assign(old, s);
    persist();
    const v = views.get(old.id), next = v?.tile.nextSibling;
    v?.tile.remove(); views.delete(old.id); roomMsgs.delete(old.id);
    createTile(old, { autostart: false });
    if (next) $('#tiles').insertBefore(views.get(old.id).tile, next);
    applyLayout(); render();
    return;
  }
  const go = () => { addSession(s); if (task) runRoom(s); };
  if (rmode === 'build' && f.worktree.checked) return withWorktree(s, s.cwd, s.name).then(ok => ok && go());
  go();
});
