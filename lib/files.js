// File browsing for a session's folder (this Mac or a server over SSH): what kind of file something
// is, the shell scripts that list and read on a server, and parsing their output. Read-only.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Files = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const IMAGE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif' };
  const TEXT_LIMIT = 400 * 1024, IMAGE_LIMIT = 6 * 1024 * 1024, PDF_LIMIT = 25 * 1024 * 1024, HTML_LIMIT = 5 * 1024 * 1024, LIST_LIMIT = 800;
  const ext = name => (/\.([A-Za-z0-9]+)$/.exec(String(name)) || [])[1]?.toLowerCase() || '';
  const imageMime = name => IMAGE[ext(name)] || null;
  const isPdf = name => ext(name) === 'pdf';
  const isMarkdown = name => ['md', 'markdown', 'mdx'].includes(ext(name));
  const isHtml = name => ['html', 'htm'].includes(ext(name));
  const limitFor = name => imageMime(name) ? IMAGE_LIMIT : isPdf(name) ? PDF_LIMIT : isHtml(name) ? HTML_LIMIT : TEXT_LIMIT;
  const sq = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const sqPath = p => /^~(\/|$)/.test(p) ? `"$HOME"${p.length > 1 ? sq(p.slice(1)) : ''}` : sq(p);
  const join = (dir, name) => dir.replace(/\/+$/, '') + '/' + name;
  const parent = dir => dir.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/';

  // dirs first, then files, each alphabetical (case-insensitive)
  const sort = entries => entries.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const listScript = dir => `cd -- ${sqPath(dir || '~')} 2>/dev/null || { echo "@ERR|No such folder"; exit 0; }\necho "@PWD|$(pwd)"\nls -1Ap 2>/dev/null | head -n ${LIST_LIMIT + 1}\n`;
  function parseList(out) {
    const lines = String(out).replace(/\r/g, '').split('\n');
    const err = lines.find(l => l.startsWith('@ERR|'));
    if (err) return { ok: false, error: err.slice(5) };
    const at = lines.findIndex(l => l.startsWith('@PWD|'));
    if (at < 0) return { ok: false, error: 'No answer from the server' };
    const names = lines.slice(at + 1).filter(Boolean);
    const entries = names.slice(0, LIST_LIMIT).map(n => n.endsWith('/') ? { name: n.slice(0, -1), dir: true } : { name: n, dir: false });
    return { ok: true, dir: lines[at].slice(5), entries: sort(entries), more: names.length > LIST_LIMIT };
  }

  const readScript = (file, limit) => `f=${sq(file)}\n[ -d "$f" ] && { echo "@DIR"; exit 0; }\n[ -r "$f" ] || { echo "@ERR|Cannot read this file"; exit 0; }\necho "@SIZE|$(wc -c < "$f" | tr -d ' ')"\nhead -c ${Number(limit)} "$f" | base64 | tr -d '\\n'\necho\n`;
  function parseRead(out) {
    const lines = String(out).replace(/\r/g, '').split('\n');
    if (lines.includes('@DIR')) return { ok: true, type: 'dir' };
    const err = lines.find(l => l.startsWith('@ERR|'));
    if (err) return { ok: false, error: err.slice(5) };
    const at = lines.findIndex(l => l.startsWith('@SIZE|'));
    if (at < 0) return { ok: false, error: 'No answer from the server' };
    return { ok: true, size: Number(lines[at].slice(6)) || 0, b64: lines.slice(at + 1).join('') };
  }

  // Turn raw bytes into what the viewer shows.
  function present(name, buf, size) {
    const mime = imageMime(name), limit = limitFor(name);
    if (mime) return size > limit ? { ok: true, type: 'toobig', size } : { ok: true, type: 'image', size, dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
    // a PDF is shown by the built-in viewer from a file; the caller supplies its location
    if (isPdf(name)) return size > limit ? { ok: true, type: 'toobig', size } : buf.subarray(0, 5).toString('latin1') === '%PDF-' ? { ok: true, type: 'pdf', size } : { ok: true, type: 'binary', size };
    if (buf.subarray(0, 8000).includes(0)) return { ok: true, type: 'binary', size };
    return { ok: true, type: 'text', size, text: buf.toString('utf8'), truncated: size > limit, markdown: isMarkdown(name), html: isHtml(name) && size <= limit };
  }
  return { sq, imageMime, isPdf, isMarkdown, isHtml, HTML_LIMIT, limitFor, PDF_LIMIT, listScript, parseList, readScript, parseRead, present, sort, join, parent, ext, TEXT_LIMIT, IMAGE_LIMIT, LIST_LIMIT };
});
