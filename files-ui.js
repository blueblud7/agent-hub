// Agent Hub — Files panel: browse a session's folder and preview text and images (read-only).
// The listing and reading happen in the main process (lib/files.js): fs on this Mac, ssh on servers.
let flSession = null, flDir = '', flFile = null, flEntries = [];
const flWhere = () => flSession.kind === 'ssh' ? { kind: 'ssh', host: flSession.host } : { kind: 'local' };
const flSize = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

function openFiles(s) {
  flSession = s; flFile = null;
  applyStaticI18n($('#files'));
  $('#fl-session').textContent = `${s.name} · ${s.kind === 'ssh' ? s.host : t('This Mac')}`;
  $('#fl-send').hidden = true; $('#fl-copy').hidden = true; $('#fl-name').textContent = ''; $('#fl-info').textContent = '';
  $('#fl-content').innerHTML = `<div class="muted">${esc(t('Pick a file to preview it.'))}</div>`;
  $('#files').showModal();
  flList(s.cwd || '~');
}

async function flList(dir) {
  const list = $('#fl-list');
  list.innerHTML = `<div class="muted">${esc(t('Loading…'))}</div>`;
  const r = await window.hub.filesList(flWhere(), dir);
  if (!r.ok) { list.innerHTML = `<div class="err">${esc(t(r.error))}</div>`; return; }
  flDir = r.dir; flEntries = r.entries; $('#fl-dir').value = r.dir;
  flRenderList(r.more);
}
function flRenderList(more) {
  const list = $('#fl-list'), showHidden = $('#fl-hidden').checked;
  const rows = flEntries.filter(e => showHidden || !e.name.startsWith('.'));
  list.innerHTML = rows.map((e, i) => `<button type="button" class="fl-row ${e.dir ? 'dir' : ''} ${!e.dir && Files.join(flDir, e.name) === flFile ? 'on' : ''}" data-i="${i}"><span class="fl-ic">${e.dir ? '▸' : Files.imageMime(e.name) ? '▣' : '·'}</span><span class="fl-n">${esc(e.name)}</span></button>`).join('')
    || `<div class="muted">${esc(t('Empty folder'))}</div>`;
  if (more) list.insertAdjacentHTML('beforeend', `<div class="muted small">${esc(t('Showing the first {n} entries', { n: Files.LIST_LIMIT }))}</div>`);
  list.querySelectorAll('.fl-row').forEach(b => b.onclick = () => { const e = rows[b.dataset.i]; e.dir ? flList(Files.join(flDir, e.name)) : flOpen(e.name); });
}

async function flOpen(name) {
  const file = Files.join(flDir, name), box = $('#fl-content');
  flFile = file;
  $('#fl-list').querySelectorAll('.fl-row').forEach(b => b.classList.toggle('on', b.querySelector('.fl-n').textContent === name && !b.classList.contains('dir')));
  $('#fl-name').textContent = name; $('#fl-info').textContent = '';
  box.innerHTML = `<div class="muted">${esc(t('Loading…'))}</div>`;
  const r = await window.hub.filesRead(flWhere(), file);
  if (flFile !== file) return;                       // another file was picked meanwhile
  if (r.ok && r.type === 'dir') return flList(file);  // a link to a folder
  $('#fl-send').hidden = !views.get(flSession.id)?.term; $('#fl-copy').hidden = false;
  if (!r.ok) { box.innerHTML = `<div class="err">${esc(t(r.error))}</div>`; return; }
  $('#fl-info').textContent = flSize(r.size);
  box.innerHTML = '';
  if (r.type === 'image') { const img = el('img'); img.src = r.dataUrl; img.alt = name; img.onload = () => { $('#fl-info').textContent = `${flSize(r.size)} · ${img.naturalWidth}×${img.naturalHeight}`; }; const wrap = el('div', 'fl-img'); wrap.appendChild(img); box.appendChild(wrap); }
  else if (r.type === 'text') {
    const pre = el('pre', 'fl-text'); pre.textContent = r.text; box.appendChild(pre);
    if (r.truncated) box.appendChild(el('div', 'muted small', esc(t('Showing the first {n} of this file', { n: flSize(Files.TEXT_LIMIT) }))));
  }
  else box.innerHTML = `<div class="muted">${esc(t(r.type === 'toobig' ? 'This image is too large to preview.' : 'This file is not text, so there is no preview.'))}</div>`;
}

$('#fl-close').onclick = () => $('#files').close();
$('#fl-refresh').onclick = () => flList(flDir);
$('#fl-up').onclick = () => flList(Files.parent(flDir));
$('#fl-hidden').onchange = () => flRenderList(false);
$('#fl-dir').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); flList(e.target.value.trim() || '~'); } });
$('#fl-copy').onclick = () => { navigator.clipboard.writeText(flFile); $('#fl-copy').textContent = t('Copied'); setTimeout(() => ($('#fl-copy').textContent = t('Copy path')), 1200); };
// Type the path into the session's prompt (no Enter), so you can ask the agent about that file.
$('#fl-send').onclick = () => { window.hub.write(flSession.id, /[^\w@%+=:,./-]/.test(flFile) ? `'${flFile.replace(/'/g, `'\\''`)}' ` : flFile + ' '); $('#files').close(); setFocus(flSession.id, { fromUser: true }); views.get(flSession.id)?.term?.focus(); };
