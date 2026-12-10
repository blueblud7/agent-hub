// ~/.ssh/config: read the hosts Agent Hub can reach, and build a Host block for a new server.
// Pure functions shared by the main process, the renderer (live preview) and the tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SshConfig = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // [{ alias, hostname, user, port }] — like ssh, the first block that names an alias wins.
  function parse(text, defaultUser) {
    const out = new Map();
    let cur = [];
    for (const raw of String(text).split('\n')) {
      const line = raw.replace(/#.*$/, '').trim();
      const m = line.match(/^(\w+)\s*(?:=\s*|\s+)(.+)$/);
      if (!m) continue;
      const key = m[1].toLowerCase(), val = m[2].trim().replace(/^"(.*)"$/, '$1');
      if (key === 'host' || key === 'match') {
        cur = key === 'host' ? val.split(/\s+/).filter(h => !/[*?!]/.test(h)) : [];
        cur = cur.filter(a => !out.has(a));
        cur.forEach(a => out.set(a, { alias: a, hostname: a, user: defaultUser || '', port: 22 }));
      } else if (key === 'hostname') cur.forEach(a => (out.get(a).hostname = val));
      else if (key === 'user') cur.forEach(a => (out.get(a).user = val));
      else if (key === 'port') cur.forEach(a => (out.get(a).port = Number(val) || 22));
      else if (key === 'identityfile') cur.forEach(a => (out.get(a).identityFile ||= val));
    }
    return [...out.values()];
  }

  const RULES = {
    alias: [/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, 'Name: letters, digits, "-", "_" or "." (no spaces)'],
    hostname: [/^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/, 'Host: an IP address or a hostname'],
    user: [/^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/, 'User: a valid login name'],
    identityFile: [/^[^\s"'\\]{1,255}$/, 'Key file: a path without spaces or quotes'],
  };

  // Validate the form and return the block to append, or { error }.
  function hostBlock({ alias, hostname, user, port, identityFile }, existing = []) {
    const v = { alias: String(alias || '').trim(), hostname: String(hostname || '').trim(), user: String(user || '').trim(), identityFile: String(identityFile || '').trim() };
    for (const k of ['alias', 'hostname', 'user']) if (!RULES[k][0].test(v[k])) return { error: RULES[k][1] };
    if (v.identityFile && !RULES.identityFile[0].test(v.identityFile)) return { error: RULES.identityFile[1] };
    const p = port === '' || port == null ? 22 : Number(port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) return { error: 'Port: 1–65535' };
    if (existing.some(h => h.alias === v.alias)) return { error: `"${v.alias}" is already in your ssh config` };
    const lines = [`Host ${v.alias}`, `  HostName ${v.hostname}`, `  User ${v.user}`];
    if (p !== 22) lines.push(`  Port ${p}`);
    if (v.identityFile) lines.push(`  IdentityFile ${v.identityFile}`);
    return { block: `\n# added by Agent Hub\n${lines.join('\n')}\n`, alias: v.alias };
  }

  // ---- editing an existing entry ----
  // The first block that names `alias` (ssh uses the first match): { start, end, names, lines }.
  function findBlock(text, alias) {
    const lines = String(text).split('\n');
    const isHead = l => /^\s*(host|match)\s/i.test(l);
    for (let i = 0; i < lines.length; i++) {
      const m = /^\s*host\s+(.+?)\s*(#.*)?$/i.exec(lines[i]);
      if (!m) continue;
      const names = m[1].split(/\s+/);
      if (!names.includes(alias)) continue;
      let end = i + 1;
      while (end < lines.length && !isHead(lines[end])) end++;
      while (end > i + 1 && (!lines[end - 1].trim() || /^\s*#/.test(lines[end - 1]))) end--;   // trailing blanks/comments belong to what follows
      return { lines, start: i, end, names };
    }
    return null;
  }

  // Remove one alias. A block shared by several names only loses that name.
  function removeHost(text, alias) {
    const b = findBlock(text, alias);
    if (!b) return null;
    const { lines } = b;
    if (b.names.length > 1) {
      lines[b.start] = lines[b.start].replace(/^(\s*host\s+)(.+?)(\s*(#.*)?)$/i, (_, h, n, tail) => h + n.split(/\s+/).filter(x => x !== alias).join(' ') + tail);
      return lines.join('\n');
    }
    let start = b.start;
    if (start > 0 && /^\s*#\s*added by Agent Hub\s*$/i.test(lines[start - 1])) start--;
    if (start > 0 && !lines[start - 1].trim() && (b.end >= lines.length || !lines[b.end].trim())) start--;   // don't leave a double blank line
    lines.splice(start, b.end - start);
    return lines.join('\n');
  }

  // Change name / address / user / port / key of an entry, keeping its other options and comments.
  function updateHost(text, alias, fields, existing = []) {
    const b = findBlock(text, alias);
    if (!b) return { error: `"${alias}" is not in your ssh config` };
    const check = hostBlock(fields, existing.filter(h => h.alias !== alias));
    if (check.error) return check;
    const v = { alias: String(fields.alias).trim(), hostname: String(fields.hostname).trim(), user: String(fields.user).trim(), identityFile: String(fields.identityFile || '').trim() };
    const port = fields.port === '' || fields.port == null ? 22 : Number(fields.port);
    if (b.names.length > 1) {            // shared block: split this name out into its own entry
      const without = removeHost(text, alias);
      return { text: without.replace(/\n*$/, '\n') + check.block, alias: v.alias };
    }
    const { lines } = b;
    const indent = (lines.slice(b.start + 1, b.end).find(l => l.trim()) || '  x').match(/^\s*/)[0] || '  ';
    lines[b.start] = lines[b.start].replace(/^(\s*host\s+)(\S+)/i, `$1${v.alias}`);
    const set = (key, value) => {
      const re = new RegExp(`^\\s*${key}(\\s*=\\s*|\\s+)`, 'i');
      let at = -1;
      for (let i = b.start + 1; i < b.end; i++) if (re.test(lines[i])) { at = i; break; }
      if (value == null) { if (at >= 0) { lines.splice(at, 1); b.end--; } }
      else if (at >= 0) lines[at] = `${indent}${key} ${value}`;
      else { lines.splice(b.end, 0, `${indent}${key} ${value}`); b.end++; }
    };
    set('HostName', v.hostname); set('User', v.user);
    set('Port', port === 22 ? null : port);
    set('IdentityFile', v.identityFile || null);
    // keep trusting the host key already recorded under another name (e.g. the LAN address)
    if (fields.hostKeyAlias && RULES.hostname[0].test(fields.hostKeyAlias) && !lines.slice(b.start + 1, b.end).some(l => /^\s*hostkeyalias[\s=]/i.test(l))) set('HostKeyAlias', fields.hostKeyAlias);
    return { text: lines.join('\n'), alias: v.alias };
  }

  // Tailscale hands out addresses in 100.64.0.0/10 (and *.ts.net names).
  const isTailscale = h => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(String(h)) || /\.ts\.net$/i.test(String(h));

  // Turn ssh's stderr into a reason the UI can act on.
  function classifyError(stderr) {
    const s = String(stderr);
    if (/Permission denied|publickey|Too many authentication failures/i.test(s)) return 'auth';
    if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(s)) return 'hostkey';
    if (/Could not resolve|Name or service not known|No route|Connection refused|timed out|Network is unreachable/i.test(s)) return 'network';
    return 'other';
  }

  return { parse, hostBlock, findBlock, removeHost, updateHost, isTailscale, classifyError };
});
