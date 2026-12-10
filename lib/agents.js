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
    { id: 'cursor', label: 'Cursor Agent', mark: 'CU', color: '#e4e4e7', bin: 'cursor-agent', run: 'cursor-agent', login: 'cursor-agent login',
      status: 'cursor-agent status', ok: out => /logged in/i.test(out) && !/not logged in/i.test(out), weak: true },
    { id: 'muse', label: 'Muse Code', mark: 'MU', color: '#f472b6', bin: 'muse', run: 'muse', login: 'muse login' },
    { id: 'ollama', label: 'Ollama', mark: 'OL', color: '#9aa4b2', bin: 'ollama', run: 'ollama run', rooms: true, local: true },
  ];
  const BY_ID = Object.fromEntries(LIST.map(a => [a.id, a]));
  const EXTRA = { shell: { id: 'shell', label: 'Shell', mark: '$_', color: '#6b7686' }, custom: { id: 'custom', label: 'Custom', mark: '··', color: '#6b7686' }, room: { id: 'room', label: 'Room', mark: '⋈', color: '#f0b44c' }, web: { id: 'web', label: 'Web', mark: '◍', color: '#a78bfa' } };
  const get = id => BY_ID[id] || EXTRA[id] || null;
  return { LIST, get, ids: LIST.map(a => a.id) };
});
