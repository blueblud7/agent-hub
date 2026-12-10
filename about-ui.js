// Agent Hub — About window and keyboard-shortcut list.
const SHORTCUTS = [
  ['⌘N', 'New session'],
  ['⌘1 – ⌘9', 'Jump to session 1–9'],
  ['⌘]', 'Reply to the first inbox card'],
  ['⌘↵', 'Broadcast to the checked sessions'],
  ['↵ / ⇧↵', 'Send / new line in card and room inputs'],
  ['⌘/', 'Show this list'],
  ['Double-click a tile title', 'Maximize / restore the tile'],
];

async function showAbout() {
  const a = await window.hub.about();
  $('#about-version').textContent = `${a.version} · alpha${a.commit ? ' · ' + a.commit : ''}`;
  $('#about-tech').textContent = `Electron ${a.electron} · Node ${a.node}`;
  applyStaticI18n($('#about'));
  $('#about').showModal();
}
function showShortcuts() {
  $('#keys-table').innerHTML = SHORTCUTS.map(([k, d]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t(d))}</td></tr>`).join('');
  applyStaticI18n($('#shortcuts'));
  $('#shortcuts').showModal();
}

document.querySelectorAll('#about [data-link]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); window.hub.openLink(b.dataset.link); }));
$('#about-close').onclick = () => $('#about').close();
$('#about-update').onclick = async () => { $('#about').close(); $('#update-check').click(); };
$('#keys-close').onclick = () => $('#shortcuts').close();
$('#brand').onclick = showAbout;
window.hub.on('show:about', showAbout);
window.hub.on('show:shortcuts', showShortcuts);
