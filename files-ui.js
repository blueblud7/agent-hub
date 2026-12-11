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
  $('#fl-mode').hidden = true; box.classList.remove('flush');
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
    if (r.markdown) {
      const md = flMarkdown(r.text); box.insertBefore(md, pre);
      const mode = $('#fl-mode'); let source = false;
      const apply = () => { md.hidden = source; pre.hidden = !source; mode.textContent = t(source ? 'Rendered' : 'Source'); };
      mode.hidden = false; mode.onclick = () => { source = !source; apply(); }; apply();
    }
    if (r.html && r.url) {
      // The page runs in its own isolated web view (no access to the app, its own empty storage).
      const wv = document.createElement('webview');
      wv.setAttribute('src', r.url); wv.setAttribute('partition', 'preview'); wv.className = 'fl-pdf';
      box.insertBefore(wv, pre);
      const mode = $('#fl-mode'); let source = false;
      const apply = () => { wv.style.display = source ? 'none' : 'flex'; pre.hidden = !source; box.classList.toggle('flush', !source); mode.textContent = t(source ? 'Rendered' : 'Source'); };
      mode.hidden = false; mode.onclick = () => { source = !source; apply(); }; apply();
    }
    if (r.truncated) box.appendChild(el('div', 'muted small', esc(t('Showing the first {n} of this file', { n: flSize(Files.TEXT_LIMIT) }))));
  }
  else if (r.type === 'pdf') {
    // Chromium's own PDF viewer, in an isolated web view (no access to the app)
    const wv = document.createElement('webview');
    wv.setAttribute('src', r.url); wv.setAttribute('plugins', '');   // default session: the PDF viewer stays blank in a custom partition
    wv.className = 'fl-pdf'; box.classList.add('flush'); box.appendChild(wv);
  }
  else box.innerHTML = `<div class="muted">${esc(t(r.type === 'toobig' ? 'This image is too large to preview.' : 'This file is not text, so there is no preview.'))}</div>`;
}

// Markdown → sanitized HTML. The file is untrusted: no scripts, no remote loads; links are handled here.
function flMarkdown(text) {
  const div = el('div', 'fl-md');
  div.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true }), { FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'iframe', 'video', 'audio', 'object', 'embed'], FORBID_ATTR: ['style', 'srcset'] });
  // task lists keep their checkboxes (read-only); any other input goes
  div.querySelectorAll('input').forEach(i => { if (i.type === 'checkbox') i.disabled = true; else i.remove(); });
  const dir = flDir;
  let loaded = 0;
  div.querySelectorAll('img').forEach(async img => {
    const src = img.getAttribute('src') || '';
    img.removeAttribute('src');
    if (/^data:image\//i.test(src)) { img.src = src; return; }
    if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') || loaded++ >= 24) { img.alt = img.alt || src; img.classList.add('blocked'); img.title = src; return; }   // remote images are not fetched
    const r = await window.hub.filesRead(flWhere(), flResolve(dir, decodeURI(src.split(/[?#]/)[0])));
    if (r.ok && r.type === 'image') img.src = r.dataUrl; else img.classList.add('blocked');
  });
  div.addEventListener('click', e => {
    const a = e.target.closest('a'); if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') || '';
    if (/^https?:\/\//i.test(href)) window.open(href);                       // main process hands it to the browser
    else if (href.startsWith('#')) div.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`)?.scrollIntoView();
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) flOpenPath(flResolve(dir, decodeURI(href.split(/[?#]/)[0])));
  });
  return div;
}
// "docs/../img/a.png" relative to a folder → an absolute path
function flResolve(dir, rel) {
  const parts = (rel.startsWith('/') ? rel : dir + '/' + rel).split('/'), out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return '/' + out.join('/');
}
async function flOpenPath(file) {
  await flList(Files.parent(file));
  flOpen(file.split('/').pop());
}

$('#fl-close').onclick = () => $('#files').close();
$('#fl-refresh').onclick = () => flList(flDir);
$('#fl-up').onclick = () => flList(Files.parent(flDir));
$('#fl-hidden').onchange = () => flRenderList(false);
$('#fl-dir').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); flList(e.target.value.trim() || '~'); } });
$('#fl-copy').onclick = () => { navigator.clipboard.writeText(flFile); $('#fl-copy').textContent = t('Copied'); setTimeout(() => ($('#fl-copy').textContent = t('Copy path')), 1200); };
// Type the path into the session's prompt (no Enter), so you can ask the agent about that file.
$('#fl-send').onclick = () => { window.hub.write(flSession.id, /[^\w@%+=:,./-]/.test(flFile) ? `'${flFile.replace(/'/g, `'\\''`)}' ` : flFile + ' '); $('#files').close(); setFocus(flSession.id, { fromUser: true }); views.get(flSession.id)?.term?.focus(); };

// ---------- folder picker: browse this Mac or a server, make a new folder, choose it ----------
let fpWhere = null, fpDir = '', fpDone = null;
function pickFolder(where, start) {
  fpWhere = where;
  applyStaticI18n($('#fpick'));
  $('#fp-where').textContent = where.kind === 'ssh' ? where.host : t('This Mac');
  $('#fp-new').value = ''; $('#fp-msg').textContent = '';
  $('#fpick').showModal();
  fpList(start || '~');
  return new Promise(res => { fpDone = res; });
}
async function fpList(dir) {
  const list = $('#fp-list');
  list.innerHTML = `<div class="muted">${esc(t(fpWhere.kind === 'ssh' ? 'Connecting…' : 'Loading…'))}</div>`;
  let r = await window.hub.filesList(fpWhere, dir);
  if (!r.ok && dir !== '~' && !fpDir) r = await window.hub.filesList(fpWhere, '~');   // a start folder that does not exist yet: begin at home
  if (!r.ok) { list.innerHTML = `<div class="err">${esc(t(r.error))}</div>`; return; }
  fpDir = r.dir; $('#fp-dir').value = r.dir; $('#fp-msg').textContent = '';
  const dirs = r.entries.filter(e => e.dir && !e.name.startsWith('.'));
  list.innerHTML = dirs.map((e, i) => `<button type="button" class="fl-row dir" data-i="${i}"><span class="fl-ic">▸</span><span class="fl-n">${esc(e.name)}</span></button>`).join('') || `<div class="muted">${esc(t('No folders in here'))}</div>`;
  list.querySelectorAll('.fl-row').forEach(b => b.onclick = () => fpList(Files.join(fpDir, dirs[b.dataset.i].name)));
}
function fpClose(value) { $('#fpick').close(); fpDir = ''; const done = fpDone; fpDone = null; done?.(value); }
$('#fp-cancel').onclick = () => fpClose(null);
$('#fpick').addEventListener('cancel', e => { e.preventDefault(); fpClose(null); });
$('#fp-ok').onclick = () => fpClose($('#fp-dir').value.trim() || fpDir);
$('#fp-up').onclick = () => fpList(Files.parent(fpDir));
$('#fp-home').onclick = () => fpList('~');
$('#fp-dir').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fpList(e.target.value.trim() || '~'); } });
async function fpMake() {
  const name = $('#fp-new').value.trim(); if (!name) return $('#fp-new').focus();
  const r = await window.hub.filesMkdir(fpWhere, fpDir, name);
  if (!r.ok) { $('#fp-msg').innerHTML = `<span class="err">${esc(t(r.error))}</span>`; return; }
  $('#fp-new').value = ''; fpList(r.dir);        // go into the new folder, ready to be chosen
}
$('#fp-mk').onclick = fpMake;
$('#fp-new').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); fpMake(); } });

// "Browse…" next to the folder fields. A server session browses that server (it connects first).
$('#cwd-browse').onclick = async () => {
  if (kind === 'ssh' && !form.host.value.trim()) { alert(t('Enter a host')); return form.host.focus(); }
  const picked = await pickFolder(kind === 'ssh' ? { kind: 'ssh', host: form.host.value.trim() } : { kind: 'local' }, form.cwd.value.trim());
  if (picked) form.cwd.value = picked;
};
$('#room-cwd-browse').onclick = async () => { const picked = await pickFolder({ kind: 'local' }, rform.cwd.value.trim()); if (picked) rform.cwd.value = picked; };
