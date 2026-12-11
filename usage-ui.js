// Agent Hub — remaining usage panel (sidebar)
const USAGE_EVERY = 15 * 60 * 1000;
const usageState = { results: [], at: 0, busy: false };

// Two ssh names for the same login on the same server are one place.
const usagePlaceKey = host => { const h = hostOf(host); return h ? `${h.user}@${h.hostname}` : host; };
// Limits belong to the account, not the machine: places that report exactly the same limits and
// reset times are the same account, so they share one ring.
function usageGroups() {
  const groups = [];
  for (const r of usageState.results) {
    const sig = r.ok ? r.kind + '|' + JSON.stringify(r.items.map(i => [i.label, i.left, i.resets || ''])) : null;
    const g = sig && groups.find(x => x.sig === sig);
    if (g) g.places.push(r); else groups.push({ ...r, sig, places: [r] });
  }
  return groups;
}
const usagePlace = r => { if (!r.host) return t('This Mac'); const h = hostOf(r.host); return h ? `${h.user}@${shortHost(h.hostname)}` : r.host; };
function usageTargets() {
  const list = [{ kind: 'claude' }, { kind: 'codex' }, { kind: 'agy' }];
  const seen = new Set(list.map(x => `${x.kind}@local`));
  for (const s of sessions) {
    if (s.kind === 'ssh' && ['claude', 'codex', 'agy'].includes(s.agent)) {
      const key = `${s.agent}@${usagePlaceKey(s.host)}`;
      if (!seen.has(key)) { seen.add(key); list.push({ kind: s.agent, host: s.host, cwd: s.cwd || undefined }); }
    }
    if (s.kind === 'room') for (const p of s.participants) {
      if (!['claude', 'codex', 'agy'].includes(p.kind)) continue;
      const key = `${p.kind}@${p.host ? usagePlaceKey(p.host) : 'local'}`;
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

let usageShown = [];
const usageColor = used => used >= 90 ? 'var(--dead)' : used >= 70 ? 'var(--waiting)' : 'var(--working)';

// One ring per account: how much is left of its tightest limit. Details show on hover or focus.
function usageRing(left, used, label) {
  const R = 14, C = 2 * Math.PI * R;
  const arc = left == null ? '' : `<circle class="u-arc" cx="18" cy="18" r="${R}" stroke="${usageColor(used)}" stroke-dasharray="${(C * Math.max(0, Math.min(100, left)) / 100).toFixed(1)} ${C.toFixed(1)}"/>`;
  return `<svg class="u-svg" viewBox="0 0 36 36" aria-hidden="true"><circle class="u-track" cx="18" cy="18" r="${R}"/>${arc}<text x="18" y="18" class="u-num">${esc(label)}</text></svg>`;
}
function renderUsage() {
  const box = $('#usage-panel'); if (!box) return;
  const age = usageState.at ? Math.round((Date.now() - usageState.at) / 60000) : null;
  const head = `<div class="u-head"><span>${esc(t('Usage left'))}</span><span class="spacer"></span>
    <span class="muted">${usageState.busy ? esc(t('checking…')) : age == null ? '' : esc(age < 1 ? t('just now') : t('{n}m ago', { n: age }))}</span>
    <button class="ic u-refresh" title="${esc(t('Refresh'))}">⟳</button></div>`;
  usageShown = usageGroups();
  const rings = usageShown.map((r, i) => {
    const a = Agents.get(r.kind), h = r.host ? hostOf(r.host) : null;
    const where = r.places.length > 1 ? '×' + r.places.length : r.host ? (h ? shortHost(h.hostname) : r.host) : '';
    const items = r.ok ? [...r.items].sort((x, y) => y.used - x.used) : [];
    const top = items[0];
    const name = `${a?.label || r.kind}${r.host ? ' @ ' + (h ? shortHost(h.hostname) + ' ' + h.user : r.host) : ''}`;
    const say = top ? `${name}: ${top.left}% ${t('left')} (${top.label})` : `${name}: ${t(r.error || 'unknown')}`;
    return `<button type="button" class="u-ring ${r.ok ? '' : 'bad'}" data-u="${i}" aria-label="${esc(say)}">${top ? usageRing(top.left, top.used, String(top.left)) : usageRing(null, 0, '!')}
      <span class="u-who" style="--c:${a?.color || 'var(--muted)'}">${esc(a?.mark || r.kind)}${where ? `<i>${esc(where)}</i>` : ''}</span></button>`;
  }).join('');
  box.innerHTML = head + (rings ? `<div class="u-rings">${rings}</div>` : `<div class="muted u-empty">${esc(usageState.busy ? t('Reading /usage, /status and agy usage…') : '')}</div>`);
  box.querySelector('.u-refresh').onclick = refreshUsage;
  box.querySelectorAll('.u-ring').forEach(b => {
    const show = () => usagePop(b, usageShown[b.dataset.u]);
    b.addEventListener('mouseenter', show); b.addEventListener('focus', show);
    b.addEventListener('mouseleave', usagePopHide); b.addEventListener('blur', usagePopHide);
  });
}

// Detail card next to a ring: every limit of that account, with its reset time.
function usagePopHide() { document.querySelector('.u-pop')?.remove(); }
function usagePop(anchor, r) {
  usagePopHide();
  if (!r) return;
  const a = Agents.get(r.kind), h = r.host ? hostOf(r.host) : null;
  const pop = el('div', 'u-pop');
  const title = `<div class="u-pop-h">${badge(r.kind)}<b>${esc(a?.label || r.kind)}</b><span class="muted">${esc(r.places.length > 1 ? t('same account in {n} places', { n: r.places.length }) : usagePlace(r))}</span></div>`
    + (r.places.length > 1 ? `<div class="u-places">${r.places.map(p => `<span>${esc(usagePlace(p))}</span>`).join('')}</div>` : '');
  const body = !r.ok
    ? `<div class="u-pop-err">${esc(t(r.error === 'login expired' ? 'login expired' : r.error === 'folder not trusted' ? 'open a session there first' : r.error))}</div>`
    : [...r.items].sort((x, y) => y.used - x.used).map(i => `<div class="u-item"><span class="u-label">${esc(i.label)}</span>
        <span class="u-bar"><i style="width:${i.left}%;background:${usageColor(i.used)}"></i></span>
        <span class="u-pct" style="color:${usageColor(i.used)}">${i.left}%</span>
        ${i.resets ? `<span class="u-reset">${esc(t('resets'))} ${esc(i.resets)}</span>` : ''}</div>`).join('');
  pop.innerHTML = title + body;
  document.body.appendChild(pop);
  const ar = anchor.getBoundingClientRect(), pr = pop.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(ar.left, innerWidth - pr.width - 8)) + 'px';
  pop.style.top = Math.max(8, ar.top - pr.height - 8) + 'px';
}

setTimeout(refreshUsage, 2500);
setInterval(refreshUsage, USAGE_EVERY);
setInterval(renderUsage, 60000);
