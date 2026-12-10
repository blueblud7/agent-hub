// Screen understanding for terminal agents (Claude Code, Codex, agy, Ollama, shells).
//
// Everything here is a pure function over text, so it is shared by the main process (raw pty
// output), the renderer (rendered xterm lines) and the tests in test/. When a CLI changes its
// screens, add the new screen to test/fixtures and fix it here.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Screen = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // ---------- raw pty output ----------
  const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>78]/g;

  // TUIs often draw spaces as cursor moves (ESC[nC), so turn those into spaces before stripping ANSI.
  function clean(s) {
    return String(s)
      .replace(/\x1b\[(\d*)C/g, (_, n) => ' '.repeat(Number(n || 1)))
      .replace(/\x1b\[\d*;?\d*H/g, '\n')
      .replace(ANSI, '');
  }

  // Problems a human has to fix (login, quota). Matched with all whitespace removed, because
  // every TUI draws spacing differently.
  const ATTN = /(Loginexpired|Pleaserun\/login|Notloggedin|outofcredits|Usagelimitreached|Ratelimitreached|Invalidapikey)/i;
  const ATTN_LABEL = s => /login/i.test(s) ? 'Login expired — run /login' : /credit|limit/i.test(s) ? 'Out of credits / usage limit' : 'API key error';
  // The agent is waiting for a decision: numbered menus, confirms, y/n prompts.
  const WAIT = /([›❯]\d+\.|entercontinue|escskip|Entertoconfirm|Esctocancel|trustthisfolder|Doyoutrust|Doyouwantto|Wouldyouliketo|Allow(this|command|once)|Approve|\[y\/n\]|\(y\/n\)|PressEntertocontinue|don'taskagain|Waitingfor(your)?(approval|input))/i;

  // → { kind: 'attention', label } | { kind: 'waiting' } | null
  function detect(raw) {
    const flat = clean(raw).slice(-2500).replace(/\s+/g, '');
    const a = flat.match(ATTN);
    if (a) return { kind: 'attention', label: `⚠️ ${ATTN_LABEL(a[0])}` };
    if (WAIT.test(flat)) return { kind: 'waiting' };
    return null;
  }

  // ---------- rendered lines ----------
  const SEP = /^\s*[─━]{8,}\s*$/;
  const MARK = /^(\s*)[❯›>]\s+(\S.*)$/;

  // Read a selection menu (❯ / › marks the current option) into { opts, cur } or null.
  // Handles options that wrap onto several lines, and ignores Claude's own input box.
  function parseMenu(lines) {
    let at = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (MARK.test(lines[i])) { at = i; break; }
    if (at < 0) return null;
    const col = lines[at].match(MARK)[1].length + 2;      // column where option text starts
    const indent = l => l.search(/\S/);
    const stop = l => !l.trim() || /Enter to|Esc to|Tab to|^\s*[─━-]{3,}/.test(l);
    const isStart = l => !stop(l) && (MARK.test(l) || Math.abs(indent(l) - col) <= 1);
    const isCont = l => !stop(l) && !MARK.test(l) && indent(l) > col + 1;   // wrapped option text
    let s = at;
    while (s > 0 && (isStart(lines[s - 1]) || isCont(lines[s - 1]))) s--;
    while (s < at && !isStart(lines[s])) s++;
    if (s > 0 && SEP.test(lines[s - 1])) return null;     // "──── / ❯ text" is an input box
    const opts = []; let cur = -1;
    for (let i = s; i < lines.length; i++) {
      const l = lines[i];
      if (isStart(l)) { if (i === at) cur = opts.length; opts.push(l.replace(MARK, '$2').trim()); }
      else if (isCont(l) && opts.length) opts[opts.length - 1] += ' ' + l.trim();
      else if (i > at) break;
    }
    if (opts.length < 2 || opts.length > 9) return null;
    // A live menu is the last thing on screen: below it only hints ("Enter to confirm · Esc to cancel"),
    // separators or a tmux status line. Otherwise it is an old prompt echoed in the transcript.
    let last = at;
    while (last + 1 < lines.length && (isStart(lines[last + 1]) || isCont(lines[last + 1]))) last++;
    const afterOk = l => !l.trim() || /enter to|esc to|tab to|enter (continue|select)|esc (skip|back)|ctrl\+/i.test(l) || /^\s*[─━╌-]{3,}\s*$/.test(l) || /^\[[^\]]+\].*\d{1,2}:\d{2}/.test(l);
    if (!lines.slice(last + 1).every(afterOk)) return null;
    return { opts, cur };
  }

  // The useful tail of a screen for a card preview: drop the tmux status line and the
  // Claude/Codex input box (──── ❯ ────) with the status lines under it, squeeze blank lines.
  function previewTail(input, n = 14) {
    const lines = input.slice();
    const trimEnd = () => { while (lines.length && !lines[lines.length - 1].trim()) lines.pop(); };
    trimEnd();
    while (lines.length && /^\[[^\]]+\].*\d{1,2}:\d{2}/.test(lines[lines.length - 1])) lines.pop();
    trimEnd();
    for (let i = lines.length - 1, seen = 0; i >= 0; i--) {
      if (SEP.test(lines[i]) && ++seen === 2) {
        const box = lines.slice(i + 1).join('\n');
        if (/^\s*[❯›>]/m.test(box) && !parseMenu(lines.slice(i))) lines.length = i;
        break;
      }
    }
    trimEnd();
    const out = [];
    for (const l of lines) if (l.trim() || (out.length && out[out.length - 1].trim())) out.push(l);
    return out.slice(-n).join('\n');
  }

  // ---------- plain-text questions ----------
  // When an agent finishes a turn by asking something in prose ("Should I also add tests?"),
  // there is no menu to detect. Look at the last paragraph of the answer for a question.
  const QUESTION = [
    /\?\s*$/,                                                         // ends with a question mark
    /(할까요|될까요|좋을까요|드릴까요|볼까요|갈까요|인가요|건가요|나요|을까요|ㄹ까요|습니까|어때요|어떠세요)\s*[?.!]?\s*$/,
    /(알려\s*주세요|말씀해\s*주세요|선택해\s*주세요|확인해\s*주세요|골라\s*주세요)\s*[.!]?\s*$/,
    /^(should i|shall i|do you want|would you like|which (one|option)|can you confirm|let me know)\b/i,
    /\b(let me know (if|which|whether|how)|please (confirm|choose|pick|let me know))\b/i,
  ];
  const BULLET = /^[\s⏺●•◦✻*>-]+/;
  function findQuestion(lines) {
    const tail = previewTail(lines, 40).split('\n');
    // last paragraph = lines after the last blank line
    let end = tail.length;
    while (end > 0 && !tail[end - 1].trim()) end--;
    let start = end;
    while (start > 0 && tail[start - 1].trim()) start--;
    const para = tail.slice(start, end).map(l => l.replace(BULLET, '').trim()).filter(Boolean);
    if (!para.length) return null;
    // input boxes / status bars (Codex "› Ask Codex…", "? for shortcuts", model line) are not the answer
    const chrome = para.some(l => /^[›❯]\s/.test(l) || /^>>>/.test(l) || /for shortcuts|context left|esc to interrupt|tab to |enter to /i.test(l));
    if (chrome) return start > 0 ? findQuestion(tail.slice(0, start)) : null;
    // status lines like "✻ Worked for 3s" are not the answer; step back one paragraph
    // (Claude picks a different verb each time: "Worked for 3s", "Cogitated for 0s · done 9:02 AM")
    if (/^\p{L}+ for \d/u.test(para[para.length - 1]) || /·\s*done\s/i.test(para[para.length - 1])) {
      return findQuestion(tail.slice(0, start));
    }
    const text = para.join(' ');
    const last = para[para.length - 1];
    if (/^[│|>$#]/.test(last) || /^```/.test(last)) return null;   // code, prompts, tables
    if (QUESTION.some(re => re.test(last) || re.test(text.slice(-200)))) return text.length > 240 ? '…' + text.slice(-240) : text;
    return null;
  }

  // ---------- usage screens ----------
  // Claude /usage:  "Current week (all models)" / "████▌  89% used" / "Resets Dec 11 at 12am (…)"
  function parseClaudeUsage(lines) {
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
    return { items };
  }

  // Codex /status:  "5h limit:   [████░░] 83% left (resets 6:27 PM)"
  function parseCodexStatus(lines) {
    const items = [];
    for (const l of lines) {
      const m = l.match(/^\s*([\w\s]*limit):\s*\[[^\]]*\]\s*(\d{1,3})%\s*left(?:\s*\(resets\s*([^)]*)\))?/i);
      if (m) { const left = Number(m[2]); items.push({ label: m[1].trim(), used: 100 - left, left, resets: (m[3] || '').trim() }); }
    }
    const acct = lines.map(l => l.match(/^\s*Account:\s*(.+)$/)).find(Boolean);
    return { items, account: acct ? acct[1].trim() : '' };
  }

  // agy usage (TSV):  "Gemini Models<TAB>Weekly Limit Remaining<TAB>76%<TAB>2026-12-12T23:33:54Z"
  function parseAgyUsage(text) {
    const items = [];
    for (const line of String(text).split('\n')) {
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
    return { items };
  }

  return { clean, detect, parseMenu, previewTail, findQuestion, parseClaudeUsage, parseCodexStatus, parseAgyUsage };
});
