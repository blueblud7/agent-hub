// Agent Hub — Settings. Values live in the main process (settings.json) so the built app and
// `npm start` share them; SETTINGS is loaded before the first tile is created.
async function setSetting(key, value) {
  SETTINGS[key] = value;
  await window.hub.setSetting(key, value);
}
function applyFontSize() {
  $('#font-val').textContent = SETTINGS.fontSize;
  for (const [id, v] of views) if (v.term) { v.term.options.fontSize = SETTINGS.fontSize; refit(id); }
}
async function openSettings() {
  applyStaticI18n($('#settings'));
  $('#set-notify').checked = SETTINGS.notifications;
  $('#set-tmux').checked = SETTINGS.tmuxDefault;
  $('#set-worktree').checked = SETTINGS.worktreeDefault;
  $('#set-autoupdate').checked = SETTINGS.autoUpdateCheck;
  $('#set-appearance').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.v === SETTINGS.appearance));
  $('#set-autostart').checked = SETTINGS.autoStart;
  $('#set-resume').checked = SETTINGS.resumeLocal;
  $('#font-val').textContent = SETTINGS.fontSize;
  const a = await window.hub.about();
  $('#set-version').textContent = `Agent Hub ${a.version}${a.commit ? ' · ' + a.commit : ''}${a.packaged ? ' · ' + t('built app: update with git pull && npm run build') : ''}`;
  const m = await window.hub.mobileStatus();
  $('#set-phone-state').textContent = t(m.enabled ? 'On' : 'Off');
  $('#settings').showModal();
}
$('#settings-btn').onclick = openSettings;
$('#settings-close').onclick = () => $('#settings').close();
$('#set-notify').onchange = e => setSetting('notifications', e.target.checked);
$('#set-tmux').onchange = e => setSetting('tmuxDefault', e.target.checked);
$('#set-worktree').onchange = e => setSetting('worktreeDefault', e.target.checked);
$('#set-autostart').onchange = e => setSetting('autoStart', e.target.checked);
$('#set-resume').onchange = e => setSetting('resumeLocal', e.target.checked);
$('#set-autoupdate').onchange = e => setSetting('autoUpdateCheck', e.target.checked);
$('#font-dec').onclick = () => { setSetting('fontSize', Math.max(10, SETTINGS.fontSize - 0.5)); applyFontSize(); };
$('#font-inc').onclick = () => { setSetting('fontSize', Math.min(20, SETTINGS.fontSize + 0.5)); applyFontSize(); };
$('#set-open-acct').onclick = () => { $('#settings').close(); openAccounts(); };
$('#set-open-phone').onclick = () => { $('#settings').close(); $('#phone-btn').click(); };
$('#set-keys').onclick = () => { $('#settings').close(); showShortcuts(); };
$('#set-about').onclick = () => { $('#settings').close(); showAbout(); };
window.hub.on('show:settings', openSettings);
window.addEventListener('keydown', e => { if (e.metaKey && e.key === ',') { e.preventDefault(); openSettings(); } }, true);

$('#set-appearance').querySelectorAll('button').forEach(b => b.onclick = async () => {
  await setSetting('appearance', b.dataset.v);
  $('#set-appearance').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
});
