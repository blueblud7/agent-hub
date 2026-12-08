// Agent Hub — remaining usage limits
//
// Claude Code (/usage) and Codex (/status) already print their plan limits on screen.
// We open each CLI in a hidden terminal, run that command, render the screen with a headless
// xterm and read the numbers. No tokens or credentials are touched, and no model call is made.
const pty = require('node-pty');
const { execFile } = require('child_process');
const { Terminal } = require('@xterm/headless');
const os = require('os');

const COLS = 110, ROWS = 48;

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

// Claude:  "Current week (all models)" / "████▌  89% used" / "Resets Dec 11 at 12am (…)"
function parseClaude(lines) {
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/(\d{1,3})%\s*used/);
    if (!m) continue;
    let label = '';
    for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
      const l = lines[k].trim();
      if (l && !/[█▌▏▎▍▋▊▉░]/.test(l) && !/%\s*used/.test(l)) { label = l; break; }
    }
    const next = (lines[i + 1] || '').trim();
    const used = Math.min(100, Number(m[1]));
    items.push({ label: label.replace(/^Current\s+/i, ''), used, left: 100 - used, resets: /^Resets/i.test(next) ? next.replace(/^Resets\s*/i, '') : '' });
  }
  return items;
}

// Codex:  "5h limit:   [████░░] 83% left (resets 6:27 PM)"
function parseCodex(lines) {
  const items = [];
  for (const l of lines) {
    const m = l.match(/^\s*([\w\s]*limit):\s*\[[^\]]*\]\s*(\d{1,3})%\s*left(?:\s*\(resets\s*([^)]*)\))?/i);
    if (m) { const left = Number(m[2]); items.push({ label: m[1].trim(), used: 100 - left, left, resets: (m[3] || '').trim() }); }
  }
  const acct = lines.map(l => l.match(/^\s*Account:\s*(.+)$/)).find(Boolean);
  return { items, account: acct ? acct[1].trim() : '' };
}

const PROBES = {
  claude: { bin: 'claude', slash: '/usage', parse: lines => ({ items: parseClaude(lines) }), ready: /Current (week|session)|% used/ },
  codex: { bin: 'codex', slash: '/status', parse: parseCodex, ready: /limit:\s*\[/ },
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
      const dir = cwd ? `"${String(cwd).replace(/["$`\\]/g, '')}"` : kind === 'claude' ? TRUSTED_DIR : '~';
      const cmd = host
        ? `ssh -tt -o BatchMode=yes ${ctl.join(' ')} ${host} '${rpath}; cd ${dir}; ${P.bin}'`
        : `cd ${dir}; command ${P.bin}`;
      let p;
      try {
        p = pty.spawn(shell, ['-l', '-i', '-c', cmd], { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: scratchDir || os.tmpdir(), env: { ...process.env, TERM: 'xterm-256color' } });
      } catch (e) { return resolve({ key, kind, host, ok: false, error: String(e.message || e) }); }
      p.onData(d => term.write(d));
      const done = res => { clearInterval(poll); clearTimeout(kill); try { p.write('\x1b'); } catch {} setTimeout(() => { try { p.kill(); } catch {} term.dispose(); }, 300); resolve(res); };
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
          // 처음 보는 폴더의 신뢰 질문엔 답하지 않음 (원격 설정을 바꾸지 않도록)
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
      const cmd = host ? ['ssh', ['-o', 'BatchMode=yes', ...ctl, host, `${rpath}; agy usage`]] : [shell, ['-l', '-c', 'command agy usage']];
      execFile(cmd[0], cmd[1], { timeout: 40000 }, (err, out, errOut) => {
        const items = [];
        for (const line of String(out || '').split('\n')) {
          const f = line.split('\t');
          if (f.length < 3) continue;
          const left = parseInt(f[2], 10);
          if (Number.isNaN(left)) continue;
          const when = f[3] && !/^1970/.test(f[3]) ? new Date(f[3]) : null;
          items.push({
            label: `${f[0].replace(/\s*Models?$/i, '')} · ${f[1].replace(/\s*Limit Remaining/i, '').replace('Five Hour', '5h')}`,
            used: 100 - left, left,
            resets: when && !isNaN(when) ? when.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '',
          });
        }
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
