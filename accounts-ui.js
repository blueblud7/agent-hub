// Agent Hub — agents & accounts: which agent CLIs are installed and signed in, with a Log in button
// that runs the CLI's own login command in a terminal tile (here or on a server).
let acctRows = null;

function acctStateLabel(r) {
  if (!r.installed) return ['off', t('Not installed')];
  if (r.state === 'in') {
    const days = r.expires ? Math.ceil((new Date(r.expires) - Date.now()) / 86400000) : null;
    if (days != null && days <= 3) return ['warn', t('Signed in · expires in {n}d', { n: Math.max(0, days) })];
    return r.weak ? ['off', t('Signed in (not verified)')] : ['ok', t('Signed in')];
  }
  if (r.state === 'out') return ['warn', t('Signed out')];
  if (r.state === 'running') return ['ok', t('Running')];
  if (r.state === 'stopped') return ['off', t('Not running')];
  return ['off', t('Installed')];
}

function openLogin(agent, host) {
  const command = `command ${agent.login}`;
  if (host) addSession({ id: uid(), kind: 'ssh', host, agent: 'custom', command: agent.login, tmux: false, name: `${t('Log in')} · ${agent.label} @ ${host}` });
  else addSession({ id: uid(), kind: 'local', agent: 'custom', command, name: `${t('Log in')} · ${agent.label}` });
  $('#accounts').close();
}

function renderAccounts() {
  renderPluginErrors();
  const host = $('#acct-where').value === 'local' ? null : $('#acct-where').value;
  const list = $('#acct-list');
  list.innerHTML = '';
  for (const a of Agents.LIST) {
    const r = host ? null : acctRows?.find(x => x.id === a.id);
    const [cls, label] = host ? ['off', ''] : r ? acctStateLabel(r) : ['off', t('checking…')];
    const row = el('div', 'acct-row');
    row.innerHTML = `${badge(a.id, 'lg')}<div class="acct-main"><b>${esc(a.label)}</b><span class="muted small mono">${esc(host ? a.login || a.run : r?.path || a.bin)}</span></div>
      <span class="pill-state ${cls}">${esc(label)}</span>
      ${a.id === 'ollama' ? (!host && r?.installed && r.state === 'stopped' ? `<button class="sm" data-act="start">${esc(t('Start Ollama'))}</button>` : '<span class="acct-none"></span>')
        : a.login && (host || r?.installed) ? `<button class="sm ${!host && r?.state === 'out' ? 'primary' : ''}" data-act="login">${esc(!host && r?.state === 'in' ? t('Log in again') : t('Log in'))}</button>` : '<span class="acct-none"></span>'}`;
    row.querySelector('[data-act="login"]')?.addEventListener('click', () => openLogin(a, host));
    row.querySelector('[data-act="start"]')?.addEventListener('click', async e => { e.target.disabled = true; await window.hub.ollamaStart('local'); refreshAccounts(); });
    if (a.loginHint && (host || r?.installed)) row.appendChild(el('div', 'muted small acct-hint', esc(t(a.loginHint))));
    list.appendChild(row);
  }
}

async function refreshAccounts() {
  acctRows = await window.hub.accounts();
  if ($('#accounts').open) renderAccounts();
  // sidebar flag + empty-state strip
  const out = acctRows.filter(r => r.installed && r.state === 'out').length;
  $('#acct-flag').hidden = !out;
  $('#empty-agents').innerHTML = acctRows.filter(r => r.installed).map(r => {
    const [cls, label] = acctStateLabel(r);
    return `<span class="found-agent ${cls}" title="${esc(label)}">${badge(r.id)}${esc(Agents.get(r.id).label)}</span>`;
  }).join('') || `<span class="muted">${esc(t('No agent CLIs found on PATH'))}</span>`;
}

function openAccounts() {
  $('#acct-where').innerHTML = `<option value="local">${esc(t('This Mac'))}</option>` + hosts.map(h => `<option value="${esc(h.alias)}">${esc(h.alias)} (${esc(h.user)}@${esc(shortHost(h.hostname))})</option>`).join('');
  applyStaticI18n($('#accounts'));
  renderAccounts();
  $('#accounts').showModal();
  refreshAccounts();
}
$('#acct-btn').onclick = openAccounts;
$('#acct-close').onclick = () => $('#accounts').close();
$('#acct-refresh').onclick = () => { acctRows = null; renderAccounts(); refreshAccounts(); };
$('#acct-where').onchange = renderAccounts;
$('#empty-disc').onclick = () => openDiscovery();
$('#empty-room').onclick = () => openRoomDialog();
setTimeout(refreshAccounts, 1500);

// plug-in agents: open the folder; show files that failed to load
$('#acct-plug-open').onclick = async () => { const p = await window.hub.agentsFolder(); $('#acct-plug-msg').textContent = p; };
function renderPluginErrors() {
  $('#acct-plug-msg').innerHTML = pluginErrors.map(e => `<div class="err">${esc(e.file)}: ${esc(e.error)}</div>`).join('');
}
