// Free talk rooms: agents pass the turn to each other. Each message ends with a control line,
// "NEXT: @Name" or "NEXT: END"; this module reads that line and decides who speaks next.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Talk = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // -> { text (without the control line), next: participant | null, end: bool }
  function parseNext(raw, participants, speaker) {
    const lines = String(raw || '').replace(/\s+$/, '').split('\n');
    let at = -1;
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) if (/^\s*[*_`>#-]*\s*NEXT\s*[:：]/i.test(lines[i])) { at = i; break; }
    if (at < 0) return { text: lines.join('\n').trim(), next: null, end: false };
    const arg = lines[at].replace(/^.*?NEXT\s*[:：]/i, '').replace(/[*_`]/g, '').trim();
    const text = lines.slice(0, at).concat(lines.slice(at + 1)).join('\n').trim();
    if (/^(END|DONE|FINISH(ED)?)\b|^(끝|종료)/i.test(arg)) return { text, next: null, end: true };
    const want = arg.replace(/^@/, '').trim().toLowerCase();
    // longest name first, so "Codex-2" is not read as "Codex"
    const next = [...participants].sort((a, b) => b.name.length - a.name.length)
      .find(p => p.id !== speaker?.id && (want === p.name.toLowerCase() || want.startsWith(p.name.toLowerCase()))) || null;
    return { text, next, end: false };
  }
  // A listener's answer to "anything that cannot wait?": null when it passes, else the interjection.
  function parseInterjection(raw) {
    const text = String(raw || '').trim();
    if (!text || /^[\s"'`*_>#-]*PASS\b[\s"'`*_.!]*$/i.test(text) || (/^[\s"'`*_>#-]*PASS\b/i.test(text) && text.length < 60)) return null;
    return text.length > 1500 ? text.slice(0, 1500).trimEnd() + ' …' : text;
  }
  // The first participant an interjection addresses with @Name (longest names first), or null.
  function addressed(text, participants, except) {
    const low = String(text || '').toLowerCase();
    let best = null;
    for (const p of [...participants].sort((a, b) => b.name.length - a.name.length)) {
      if (p.id === except?.id) continue;
      const i = low.indexOf('@' + p.name.toLowerCase());
      if (i >= 0 && !/[\w-]/.test(low[i + p.name.length + 1] || '') && (!best || i < best.i)) best = { i, p };
    }
    return best ? best.p : null;
  }
  // The participant after `speaker` in list order (wraps around).
  function after(participants, speaker) {
    const i = participants.findIndex(p => p.id === speaker?.id);
    return participants[(i + 1) % participants.length];
  }
  // Markdown file of the conversation (agent and user messages only).
  function toMarkdown(room) {
    const body = room.messages.filter(m => (m.kind === 'agent' || m.kind === 'user') && m.status !== 'error' && m.text)
      .map(m => `## ${m.from}${m.interject ? ' (interjection)' : ''}\n\n${m.text.trim()}\n`).join('\n');
    return `# ${room.name}\n\n> ${String(room.task || '').trim().replace(/\n/g, '\n> ')}\n\n${body}`;
  }
  const fileName = name => (String(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'free-talk') + '.md';
  return { parseNext, parseInterjection, addressed, after, toMarkdown, fileName };
});
