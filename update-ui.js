// Agent Hub — "update available" banner (git installs). Logic lives in updater.js (main process).
let updateState = null;
const dismissedKey = 'update-dismissed';

function renderUpdate() {
  const box = $('#update-banner'), foot = $('#update-check');
  const s = updateState || {};
  foot.textContent = s.state === 'current' ? `✓ ${s.current}` : s.state === 'available' ? `⬆ ${s.current}` : s.state === 'ready' ? `↻ ${s.to}` : s.state === 'release' ? `⬆ ${s.latest}` : '⟳';
  foot.classList.toggle('has-update', ['available', 'ready', 'release'].includes(s.state));
  foot.title = s.state === 'current' ? t('Up to date — click to check again') : s.state === 'error' ? t('Update check failed: {e}', { e: s.error }) :
    s.state === 'unsupported' ? t('Updates work for git installs only') : t('Check for updates');
  const newest = s.state === 'release' ? s.latest : s.commits?.[0]?.sha;
  let dismissed = '';
  try { dismissed = localStorage.getItem(dismissedKey) || ''; } catch {}
  const show = ['available', 'updating', 'ready', 'failed', 'release'].includes(s.state) && !(['available', 'release'].includes(s.state) && newest && dismissed === newest);
  box.hidden = !show;
  if (!show) return;
  if (s.state === 'release') {            // built app: a newer release is on GitHub
    box.innerHTML = `<div class="up-title">⬆ ${esc(t('Version {v} is available', { v: s.latest }))} <span class="muted">· ${esc(t('you have {v}', { v: s.current }))}</span></div>
      <ul class="up-list">${(s.notes || []).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
      <div class="up-actions"><button class="primary sm" id="up-get">${esc(t('Download'))}</button><button class="sm ghost" id="up-later">${esc(t('Later'))}</button></div>
      <div class="muted small">${esc(t('Opens the release page. Replace the app in Applications; your sessions and settings stay.'))}</div>`;
    $('#up-get').onclick = () => window.hub.openLink('release');
    $('#up-later').onclick = () => { try { localStorage.setItem(dismissedKey, newest || ''); } catch {} renderUpdate(); };
    return;
  }
  if (s.state === 'updating') { box.innerHTML = `<div class="up-title">⏳ ${esc(t('Updating…'))}</div><div class="muted small">git pull · npm install</div>`; return; }
  if (s.state === 'ready') {
    box.innerHTML = `<div class="up-title">✅ ${esc(t('Update ready ({a} → {b})', { a: s.from, b: s.to }))}</div>
      <div class="muted small">${esc(t('It applies the next time you open Agent Hub. Server sessions keep running in tmux either way.'))}</div>
      <div class="up-actions"><button class="primary sm" id="up-restart">${esc(t('Restart now'))}</button></div>`;
    $('#up-restart').onclick = () => window.hub.updateRestart();
    return;
  }
  const blocked = s.dirty ? t('The install folder has local changes; commit or stash them first.') : s.ahead ? t('The install folder has commits that are not on GitHub.') : '';
  box.innerHTML = `
    <div class="up-title">⬆ ${esc(t('Update available'))} <span class="muted">· ${esc(t('{n} change(s)', { n: s.behind }))}</span></div>
    <ul class="up-list">${(s.commits || []).slice(0, 5).map(c => `<li title="${esc(c.sha)}">${esc(c.subject)}</li>`).join('')}${s.behind > 5 ? `<li class="muted">${esc(t('…and {n} more', { n: s.behind - 5 }))}</li>` : ''}</ul>
    ${s.state === 'failed' ? `<div class="err small">${esc(t('Update failed: {e}', { e: s.error }))}</div>` : ''}
    ${blocked ? `<div class="muted small">${esc(blocked)}</div>` : ''}
    <div class="up-actions">
      <button class="primary sm" id="up-apply" ${blocked ? 'disabled' : ''}>${esc(t('Install update'))}</button>
      <button class="sm ghost" id="up-later">${esc(t('Later'))}</button>
    </div>
    <div class="muted small">${esc(t('Installs in the background; nothing restarts until you choose to.'))}</div>`;
  $('#up-apply').onclick = () => window.hub.updateInstall();
  $('#up-later').onclick = () => { try { localStorage.setItem(dismissedKey, newest || ''); } catch {} renderUpdate(); };
}

window.hub.on('update:status', s => { updateState = s; renderUpdate(); });
$('#update-check').onclick = async () => { $('#update-check').textContent = '…'; try { localStorage.removeItem(dismissedKey); } catch {} updateState = await window.hub.updateCheck(); renderUpdate(); };
window.hub.updateLast().then(s => { if (s) { updateState = s; renderUpdate(); } });
