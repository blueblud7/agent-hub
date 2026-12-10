// Agent Hub — git workflow UI: worktree per task, review the diff, commit / push / pull request.
async function withWorktree(s, cwd, name) {
  if (!cwd) { alert(t('Choose the repository folder first')); return false; }
  const r = await window.hub.gitWorktree(cwd, name);
  if (!r.ok) { alert(t('Could not create a worktree: {e}', { e: t(r.error) })); return false; }
  s.cwd = r.path;
  s.git = { base: r.base, branch: r.branch, repo: r.repo };
  return true;
}

let chgSession = null, chgData = null;
const chg = id => document.getElementById(id);

function diffHtml(patch, file) {
  let text = patch;
  if (file) {                                   // show one file's section
    const parts = patch.split(/^(?=diff --git )/m);
    text = parts.find(p => p.startsWith(`diff --git a/${file} `) || p.includes(` b/${file}\n`)) || '';
  }
  return text.split('\n').map(l => {
    const c = l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff ') || l.startsWith('index ') ? 'h' : l.startsWith('@@') ? 'at' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '';
    return `<span class="${c}">${esc(l) || ' '}</span>`;
  }).join('');
}

async function loadChanges() {
  const s = chgSession;
  chg('chg-status').textContent = t('Reading changes…');
  const d = chgData = await window.hub.gitChanges(s.cwd, s.git?.base || '');
  if (!d.repo) { chg('chg-files').innerHTML = ''; chg('chg-diff').textContent = ''; chg('chg-branch').textContent = ''; chg('chg-status').textContent = t('This folder is not a git repository.'); ['chg-commit', 'chg-push', 'chg-pr'].forEach(i => (chg(i).disabled = true)); return; }
  chg('chg-branch').textContent = `${d.branch}${d.base ? ' ← ' + d.base : ''}`;
  const files = chg('chg-files');
  files.innerHTML = d.files.length ? `<button class="f on" data-f=""><span>${esc(t('All files'))}</span><em>${d.files.length}</em></button>` + d.files.map(f =>
    `<button class="f" data-f="${esc(f.file)}"><span title="${esc(f.file)}">${esc(f.file)}</span><em><i class="a">+${f.add ?? '·'}</i> <i class="d">−${f.del ?? '·'}</i></em></button>`).join('')
    : `<div class="muted small">${esc(t('No changes yet.'))}</div>`;
  files.querySelectorAll('.f').forEach(b => b.onclick = () => {
    files.querySelectorAll('.f').forEach(x => x.classList.toggle('on', x === b));
    chg('chg-diff').innerHTML = diffHtml(d.patch, b.dataset.f);
  });
  chg('chg-diff').innerHTML = diffHtml(d.patch) + (d.truncated ? `<span class="h">${esc(t('… diff truncated'))}</span>` : '');
  chg('chg-commits').textContent = d.commits.length ? t('Commits on this branch: ') + d.commits.map(c => `${c.sha} ${c.subject}`).join(' · ') : '';
  chg('chg-commit').disabled = !d.dirty;
  chg('chg-push').disabled = !d.remote || (d.upstream && d.ahead === 0) || (!d.commits.length && !d.ahead);
  chg('chg-pr').disabled = !d.remote || !d.upstream || d.ahead > 0 || !d.base;
  chg('chg-status').textContent = d.dirty ? t('{n} uncommitted file(s)', { n: d.dirty }) : d.upstream && d.ahead === 0 ? t('Everything is committed and pushed.') : d.commits.length || d.ahead ? t('Committed. Push to share it.') : '';
  if (!chg('chg-msg').value && s.kind === 'room' && s.task) chg('chg-msg').value = s.task.split('\n')[0].slice(0, 72);
}

function openChanges(s) {
  chgSession = s;
  chg('chg-msg').value = '';
  applyStaticI18n(chg('changes'));
  chg('changes').showModal();
  loadChanges();
}
const chgRun = async (label, fn) => {
  chg('chg-status').textContent = label;
  const r = await fn();
  if (!r.ok) { chg('chg-status').innerHTML = `<span class="err">${esc(t(r.error))}</span>`; return null; }
  return r;
};
chg('chg-close').onclick = () => chg('changes').close();
chg('chg-refresh').onclick = loadChanges;
chg('chg-commit').onclick = async () => { if (await chgRun(t('Committing…'), () => window.hub.gitCommit(chgSession.cwd, chg('chg-msg').value))) { chg('chg-msg').value = ''; loadChanges(); } };
chg('chg-push').onclick = async () => { if (await chgRun(t('Pushing…'), () => window.hub.gitPush(chgSession.cwd))) loadChanges(); };
chg('chg-pr').onclick = async () => {
  const r = await chgRun(t('Creating pull request…'), () => window.hub.gitPr(chgSession.cwd, chgSession.git?.base));
  if (!r) return;
  chg('chg-status').innerHTML = `${esc(t('Pull request created:'))} <a href="#" id="chg-prlink">${esc(r.url)}</a>`;
  chg('chg-prlink').onclick = e => { e.preventDefault(); window.hub.openPr(r.url); };
};
