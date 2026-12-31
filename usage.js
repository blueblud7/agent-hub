// Agent Hub — remaining usage limits
//
// Claude Code (/usage) and Codex (/status) already print their plan limits on screen.
// We open each CLI in a hidden terminal, run that command, render the screen with a headless
// xterm and read the numbers. No tokens or credentials are touched, and no model call is made.
const pty = require('node-pty');
const endPty = require('./lib/endpty');
const Screen = require('./lib/screen');
const { execFile } = require('child_process');
const { Terminal } = require('@xterm/headless');
const os = require('os');

const COLS = 110, ROWS = 48;
const sq = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
const sqPath = p => /^~(\/|$)/.test(p) ? `"$HOME"${p.length > 1 ? sq(p.slice(1)) : ''}` : sq(p);
const validHost = h => /^[A-Za-z0-9_][A-Za-z0-9_.@:%\[\]-]*$/.test(String(h || ''));

// /usage only runs in a folder Claude Code already trusts, so pick one from ~/.claude.json (read-only).
const TRUSTED_DIR_PY = `import json,os
try:
    d=json.load(open(os.path.expanduser('~/.claude.json')))
    print(next((k for k,v in d.get('projects',{}).items() if v.get('hasTrustDialogAccepted') and os.path.isdir(k)), os.path.expanduser('~')))
except Exception:
    print(os.path.expanduser('~'))`;
const TRUSTED_DIR = `"$(echo ${Buffer.from(TRUSTED_DIR_PY).toString('base64')} | base64 -d | python3 2>/dev/null || echo ~)"`;

function screen(term) {
  const b = term.buffer.active, out = [];
  for (let y = 0; y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? '');
  return out;
}

const PROBES = {
  claude: { bin: 'claude', slash: '/usage', parse: Screen.parseClaudeUsage, ready: /Current (week|session)|% used/ },
  codex: { bin: 'codex', slash: '/status', parse: Screen.parseCodexStatus, ready: /limit:\s*\[/ },
};

module.exports = function createUsage({ shell, ctl, rpath, scratchDir }) {
  const cache = new Map();   // key -> result
  const inflight = new Map();

  function probe({ kind, host, cwd }) {
    const key = `${kind}@${host || 'local'}`;
    if (inflight.has(key)) return inflight.get(key);
    if (kind === 'agy') return probeAgy(key, host);
    const P = PROBES[kind];
    if (!P) return Promise.resolve({ key, kind, host, ok: false, error: 'unsupported' });

    const job = new Promise(resolve => {
      const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
      // 'command' skips shell functions (e.g. ones that switch terminal profiles)
      if (host && !validHost(host)) return resolve({ key, kind, host, ok: false, error: 'invalid host' });
      // every value is quoted for the remote shell, then the whole remote command once more locally
      const dir = cwd ? sqPath(cwd) : kind === 'claude' ? TRUSTED_DIR : '"$HOME"';
      const cmd = host
        ? `ssh -tt -o BatchMode=yes ${ctl.join(' ')} -- ${sq(host)} ${sq(`${rpath}; cd ${dir}; ${P.bin}`)}`
        : `cd ${dir}; command ${P.bin}`;
      let p;
      try {
        p = pty.spawn(shell, ['-l', '-i', '-c', cmd], { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: scratchDir || os.tmpdir(), env: { ...process.env, TERM: 'xterm-256color' } });
      } catch (e) { term.dispose(); return resolve({ key, kind, host, ok: false, error: String(e.message || e) }); }
      p.onData(d => term.write(d));
      // CLI missing or ssh failed: report right away instead of waiting for the timeout
      p.onExit(() => setTimeout(() => done({ key, kind, host, ok: false, error: 'exited before showing usage', at: Date.now() }), 200));
      let finished = false;
      const done = res => { if (finished) return; finished = true; clearInterval(poll); clearTimeout(kill); try { p.write('\x1b'); } catch {} setTimeout(() => { endPty(p); term.dispose(); }, 300); resolve(res); };
      let sent = false, startedAt = Date.now();
      const poll = setInterval(() => {
        const text = screen(term).join('\n');
        if (!sent) {
          // dismiss update banners etc., then ask for usage once the input prompt is up
          if (/[❯›>]\s/.test(text) && Date.now() - startedAt > 3500) {
            sent = true;
            p.write('\x1b');
            setTimeout(() => p.write(P.slash), 700);
            setTimeout(() => p.write('\r'), 1300);
          }
          if (/Login expired|Not logged in|Please run \/login/i.test(text)) done({ key, kind, host, ok: false, error: 'login expired', at: Date.now() });
          // never answer a folder-trust prompt (that would change the account's settings)
          if (/trust this folder/i.test(text)) done({ key, kind, host, ok: false, error: 'folder not trusted', at: Date.now() });
          return;
        }
        if (P.ready.test(text)) {
          setTimeout(() => {
            const r = P.parse(screen(term));
            done({ key, kind, host, ok: r.items.length > 0, ...r, error: r.items.length ? '' : 'no limits shown', at: Date.now() });
          }, 900);
          clearInterval(poll);
        }
      }, 400);
      const kill = setTimeout(() => done({ key, kind, host, ok: false, error: 'timeout', at: Date.now() }), 30000);
    }).then(r => { cache.set(key, r); inflight.delete(key); return r; });
    inflight.set(key, job);
    return job;
  }

  // agy prints its quota as plain TSV: "Gemini Models<TAB>Weekly Limit Remaining<TAB>76%<TAB>2026-12-12T23:33:54Z"
  function probeAgy(key, host) {
    const job = new Promise(resolve => {
      if (host && !validHost(host)) return resolve({ key, kind: 'agy', host, ok: false, error: 'invalid host' });
      const cmd = host ? ['ssh', ['-o', 'BatchMode=yes', ...ctl, '--', host, `${rpath}; agy usage`]] : [shell, ['-l', '-c', 'command agy usage']];
      execFile(cmd[0], cmd[1], { timeout: 40000 }, (err, out, errOut) => {
        const { items } = Screen.parseAgyUsage(out || '');
        resolve({ key, kind: 'agy', host, ok: items.length > 0, items, error: items.length ? '' : String(errOut || err?.message || 'no data').trim().split('\n').pop().slice(0, 160), at: Date.now() });
      });
    }).then(r => { cache.set(key, r); inflight.delete(key); return r; });
    inflight.set(key, job);
    return job;
  }

  return {
    probe,
    cached: () => [...cache.values()],
  };
};
