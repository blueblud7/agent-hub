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

  // Turn ssh's stderr into a reason the UI can act on.
  function classifyError(stderr) {
    const s = String(stderr);
    if (/Permission denied|publickey|Too many authentication failures/i.test(s)) return 'auth';
    if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(s)) return 'hostkey';
    if (/Could not resolve|Name or service not known|No route|Connection refused|timed out|Network is unreachable/i.test(s)) return 'network';
    return 'other';
  }

  return { parse, hostBlock, classifyError };
});
