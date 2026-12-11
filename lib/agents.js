// The agents Agent Hub knows: how to start each one, how to log in, and how to tell whether it is
// logged in. Shared by the main process, the renderer and the tests.
//   run     command typed into a session
//   login   command that starts the CLI's own sign-in (browser or device code); Agent Hub never
//           handles credentials itself
//   status  command whose output tells whether the CLI is signed in, with `ok` to read it
//   rooms   can join collaboration rooms (driven headless); only agents verified end to end
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Agents = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const LIST = [
    { id: 'claude', label: 'Claude Code', mark: 'CC', color: '#d97757', bin: 'claude', run: 'claude', login: 'claude auth login', rooms: true, usage: true,
      status: 'claude auth status', ok: out => /"loggedIn":\s*true/.test(out),
      note: out => { const m = /"loginExpiresAt":\s*"([^"]+)"/.exec(out); return m ? { expires: m[1] } : {}; } },
    { id: 'codex', label: 'Codex', mark: 'CX', color: '#10a37f', bin: 'codex', run: 'codex', login: 'codex login', rooms: true, usage: true,
      status: 'codex login status', ok: out => /logged in/i.test(out) && !/not logged in/i.test(out) },
    { id: 'agy', label: 'Antigravity', mark: 'AG', color: '#8ab4f8', bin: 'agy', run: 'agy', login: 'agy login', rooms: true, usage: true,
      status: 'agy usage', ok: out => /\d+%/.test(out) },
    { id: 'gemini', label: 'Gemini CLI', mark: 'GM', color: '#c58af9', bin: 'gemini', run: 'gemini', login: 'gemini',
      loginHint: 'Gemini signs in on first run: choose "Login with Google".',
      status: 'test -s ~/.gemini/oauth_creds.json && echo signed-in-file || echo none', ok: out => /signed-in-file/.test(out), weak: true },
    { id: 'opencode', label: 'OpenCode', mark: 'OC', color: '#f5a742', bin: 'opencode', run: 'opencode', login: 'opencode auth login',
      status: 'opencode auth list', ok: out => { const m = /(\d+)\s+credentials?/.exec(out); return !!m && Number(m[1]) > 0; } },
    { id: 'cursor', label: 'Cursor Agent', mark: 'CU', color: '#e4e4e7', bin: 'cursor-agent', run: 'cursor-agent', login: 'cursor-agent login', rooms: true,
      status: 'cursor-agent status', ok: out => /logged in/i.test(out) && !/not logged in/i.test(out), weak: true },
    { id: 'muse', label: 'Muse Code', mark: 'MU', color: '#f472b6', bin: 'muse', run: 'muse', login: 'muse login' },
    { id: 'ollama', label: 'Ollama', mark: 'OL', color: '#9aa4b2', bin: 'ollama', run: 'ollama run', rooms: true, local: true },
  ];
  const BY_ID = Object.fromEntries(LIST.map(a => [a.id, a]));
  const EXTRA = { shell: { id: 'shell', label: 'Shell', mark: '$_', color: '#6b7686' }, custom: { id: 'custom', label: 'Custom', mark: '··', color: '#6b7686' }, room: { id: 'room', label: 'Room', mark: '⋈', color: '#f0b44c' }, web: { id: 'web', label: 'Web', mark: '◍', color: '#a78bfa' } };
  const get = id => BY_ID[id] || EXTRA[id] || null;

  // ---- plug-in agents: one JSON file per agent in the data folder's agents/ directory ----
  //   { "id": "grok", "label": "Grok Build", "run": "grok", "login": "grok login",
  //     "status": "grok whoami", "okPattern": "logged in", "mark": "GK", "color": "#8b5cf6" }
  // Only id, label and run are required. Commands run in the user's own shell, like a Custom session.
  const oneLine = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\r\n\0]/.test(v);
  function validate(def) {
    if (!def || typeof def !== 'object' || Array.isArray(def)) return { error: 'not a JSON object' };
    const id = String(def.id || '');
    if (!/^[a-z][a-z0-9-]{1,23}$/.test(id)) return { error: 'id: 2–24 lowercase letters, digits or "-"' };
    if (BY_ID[id] && !BY_ID[id].plugin || EXTRA[id]) return { error: `id "${id}" is already used by a built-in agent` };
    if (!oneLine(def.label, 32)) return { error: 'label: required, up to 32 characters' };
    if (!oneLine(def.run, 300)) return { error: 'run: required, one line' };
    for (const k of ['login', 'status', 'loginHint']) if (def[k] != null && !oneLine(def[k], 300)) return { error: `${k}: one line, up to 300 characters` };
    const bin = def.bin != null ? String(def.bin) : def.run.trim().split(/\s+/)[0];
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(bin)) return { error: 'bin: the program name only (letters, digits, ".", "_", "-")' };
    if (def.color != null && !/^#[0-9a-fA-F]{6}$/.test(def.color)) return { error: 'color: like #8b5cf6' };
    const mark = def.mark != null ? String(def.mark) : def.label.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
    if (![...mark].length || [...mark].length > 2) return { error: 'mark: 1–2 characters' };
    let re = null;
    if (def.okPattern != null) { try { re = new RegExp(String(def.okPattern), 'i'); } catch { return { error: 'okPattern: not a valid regular expression' }; } }
    const agent = { id, label: def.label.trim(), mark, color: def.color || '#8b93a1', bin, run: def.run.trim(), plugin: true };
    if (def.login) agent.login = def.login.trim();
    if (def.loginHint) agent.loginHint = def.loginHint.trim();
    if (def.status && re) { agent.status = def.status.trim(); agent.ok = out => re.test(out); agent.okPattern = String(def.okPattern); }
    return { agent };
  }
  // Add (or replace) a plug-in agent. Built-in agents cannot be replaced.
  function register(def) {
    const r = validate(def);
    if (r.error) return r;
    const at = LIST.findIndex(a => a.id === r.agent.id);
    if (at >= 0) LIST[at] = r.agent; else LIST.splice(LIST.findIndex(a => a.id === 'ollama'), 0, r.agent);
    BY_ID[r.agent.id] = r.agent;
    return r;
  }
  return { LIST, get, validate, register, get ids() { return LIST.map(a => a.id); }, plugins: () => LIST.filter(a => a.plugin) };
});
