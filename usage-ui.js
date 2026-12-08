// Agent Hub — remaining usage panel (sidebar)
const USAGE_EVERY = 15 * 60 * 1000;
const usageState = { results: [], at: 0, busy: false };

function usageTargets() {
  const list = [{ kind: 'claude' }, { kind: 'codex' }, { kind: 'agy' }];
  const seen = new Set(list.map(x => `${x.kind}@local`));
  for (const s of sessions) {
    if (s.kind === 'ssh' && ['claude', 'codex', 'agy'].includes(s.agent)) {
      const key = `${s.agent}@${s.host}`;
      if (!seen.has(key)) { seen.add(key); list.push({ kind: s.agent, host: s.host, cwd: s.cwd || undefined }); }
    }
    if (s.kind === 'room') for (const p of s.participants) {
      if (!['claude', 'codex', 'agy'].includes(p.kind)) continue;
      const key = `${p.kind}@${p.host || 'local'}`;
      if (!seen.has(key)) { seen.add(key); list.push({ kind: p.kind, host: p.host || undefined }); }
    }
  }
  return list;
}

async function refreshUsage() {
  if (usageState.busy) return;
  usageState.busy = true; renderUsage();
  try {
    usageState.results = await window.hub.usageProbe(usageTargets());
    usageState.at = Date.now();
  } finally { usageState.busy = false; renderUsage(); }
}

const usageColor = used => used >= 90 ? 'var(--dead)' : used >= 70 ? 'var(--waiting)' : 'var(--working)';

function renderUsage() {
  const box = $('#usage-panel'); if (!box) return;
  const age = usageState.at ? Math.round((Date.now() - usageState.at) / 60000) : null;
  const head = `<div class="u-head"><span>${esc(t('Usage left'))}</span><span class="spacer"></span>
    <span class="muted">${usageState.busy ? esc(t('checking…')) : age == null ? '' : esc(age < 1 ? t('just now') : t('{n}m ago', { n: age }))}</span>
    <button class="ic u-refresh" title="${esc(t('Refresh'))}">⟳</button></div>`;
  const rows = usageState.results.map(r => {
    const who = `${KIND_LABEL[r.kind] || r.kind}${r.host ? ' @' + (hostOf(r.host) ? shortHost(hostOf(r.host).hostname) + ' ' + hostOf(r.host).user : r.host) : ''}`;
    if (!r.ok) return `<div class="u-row"><b>${esc(who)}</b><span class="muted u-err">${esc(t(r.error === 'login expired' ? 'login expired' : r.error === 'folder not trusted' ? 'open a session there first' : r.error))}</span></div>`;
    // show the two tightest limits; the rest go in the tooltip
    const items = [...r.items].sort((a, b) => b.used - a.used);
    const tip = items.map(i => `${i.label}: ${i.left}% ${t('left')}${i.resets ? ' · ' + t('resets') + ' ' + i.resets : ''}`).join('\n');
    return `<div class="u-row" title="${esc(tip)}"><b>${esc(who)}</b>${items.slice(0, 2).map(i => `
      <div class="u-item"><span class="u-label">${esc(i.label)}</span>
        <span class="u-bar"><i style="width:${i.used}%;background:${usageColor(i.used)}"></i></span>
        <span class="u-pct" style="color:${usageColor(i.used)}">${i.left}%</span></div>`).join('')}</div>`;
  }).join('');
  box.innerHTML = head + (rows || `<div class="muted u-empty">${esc(usageState.busy ? t('Reading /usage, /status and agy usage…') : '')}</div>`);
  box.querySelector('.u-refresh').onclick = refreshUsage;
}

setTimeout(refreshUsage, 2500);
setInterval(refreshUsage, USAGE_EVERY);
setInterval(renderUsage, 60000);
