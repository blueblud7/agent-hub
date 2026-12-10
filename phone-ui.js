// Agent Hub — phone inbox: pairing dialog, and the two functions the phone page talks to
// (through the main process): mobileState() and mobileAnswer().
function mobileState() {
  const cards = [...inbox.entries()].sort((a, b) => (a[1].kind === b[1].kind ? a[1].ts - b[1].ts : a[1].kind === 'waiting' ? -1 : 1)).map(([id, item]) => {
    const s = sessions.find(x => x.id === id); if (!s) return null;
    const a = Agents.get(agentOf(s)) || Agents.get('custom');
    const terminal = !!views.get(id)?.term;
    const question = String(item.detail || '').startsWith('❓');
    const menu = terminal && item.kind === 'waiting' && !question ? parseMenu(id) : null;
    return { id, name: s.name, mark: a.mark, color: a.color, kind: item.kind, ts: item.ts, terminal,
      detail: detailText(item.detail) || t(item.kind === 'waiting' ? 'Needs your input' : 'Finished'),
      preview: tailLines(id, 12),
      options: menu ? menu.opts.map((o, i) => ({ label: o, cur: i === menu.cur, tone: /^(\d+\.\s*)?(no|exit|cancel|deny|reject)/i.test(o) ? 'no' : i === 0 || /^(\d+\.\s*)?yes/i.test(o) ? 'yes' : '' })) : [] };
  }).filter(Boolean);
  const list = sessions.map(s => { const a = Agents.get(agentOf(s)) || Agents.get('custom'); const st = status.get(s.id)?.state || 'stopped'; return { id: s.id, name: s.name, mark: a.mark, color: a.color, state: st, label: stateLabel(st) }; });
  return { cards, sessions: list };
}

async function mobileAnswer(msg) {
  const s = sessions.find(x => x.id === msg.id);
  if (!s || !inbox.has(s.id)) return false;                 // only cards that are showing can be answered
  const terminal = !!views.get(s.id)?.term;
  if (msg.type === 'dismiss') { inbox.delete(s.id); renderInbox(); return true; }
  if (msg.type === 'text') {
    if (!msg.text) return false;
    if (s.kind === 'room') roomPost(s, msg.text); else if (terminal) { window.hub.write(s.id, msg.text, true); inbox.delete(s.id); renderInbox(); }
    return true;
  }
  if (!terminal || inbox.get(s.id).kind !== 'waiting') return false;
  if (msg.type === 'option') { await chooseOption(s.id, msg.index); return true; }
  if (msg.type === 'key') { window.hub.write(s.id, msg.key === 'esc' ? '\x1b' : '\r'); inbox.delete(s.id); renderInbox(); return true; }
  return false;
}

async function renderPhone() {
  const st = await window.hub.mobileStatus();
  $('#phone-on').checked = st.enabled;
  $('#phone-flag').hidden = !st.enabled;
  $('#phone-reset').disabled = !st.enabled;
  $('#phone-links').innerHTML = !st.enabled ? '' : st.urls.length ? st.urls.map(u => `<div class="plink"><img src="${u.qr}" alt="QR"><div><b>${esc(u.label)}</b><span class="muted small">${esc(u.iface)}</span><code>${esc(u.url)}</code><span class="muted small">${esc(t(u.tailscale ? 'Works anywhere your phone is on the same Tailscale network.' : 'Works while your phone is on the same Wi-Fi.'))}</span></div></div>`).join('')
    : `<div class="muted">${esc(t('No network address found.'))}</div>`;
}
$('#phone-btn').onclick = () => { applyStaticI18n($('#phone')); $('#phone').showModal(); renderPhone(); };
$('#phone-close').onclick = () => $('#phone').close();
$('#phone-on').onchange = async e => { await window.hub.mobileSet(e.target.checked); renderPhone(); };
$('#phone-reset').onclick = async () => { await window.hub.mobileReset(); renderPhone(); };
window.hub.mobileStatus().then(st => { $('#phone-flag').hidden = !st.enabled; });
