const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const F = require('../lib/files.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ah files 'q' "));
fs.mkdirSync(path.join(dir, 'src')); fs.mkdirSync(path.join(dir, '.git'));
fs.writeFileSync(path.join(dir, 'b.txt'), 'hello\nworld\n');
fs.writeFileSync(path.join(dir, "it's $(odd).md"), '# title\n');
fs.writeFileSync(path.join(dir, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
fs.writeFileSync(path.join(dir, 'blob.bin'), Buffer.from([1, 0, 2, 0]));
const sh = script => execFileSync('sh', ['-s'], { input: script, encoding: 'utf8' });

test('list: the script runs in a real shell; folders first; odd names survive', () => {
  const r = F.parseList(sh(F.listScript(dir)));
  assert.equal(r.ok, true);
  assert.equal(fs.realpathSync(r.dir), fs.realpathSync(dir));
  assert.deepEqual(r.entries.map(e => (e.dir ? '/' : '') + e.name), ['/.git', '/src', 'b.txt', 'blob.bin', "it's $(odd).md", 'pic.png']);
  assert.equal(F.parseList(sh(F.listScript(path.join(dir, 'nope')))).error, 'No such folder');
});

test('read: text, image, binary and a folder', () => {
  const read = name => { const r = F.parseRead(sh(F.readScript(F.join(dir, name), F.limitFor(name)))); return r.type === 'dir' || !r.ok ? r : F.present(name, Buffer.from(r.b64, 'base64'), r.size); };
  assert.deepEqual(read('b.txt'), { ok: true, type: 'text', size: 12, text: 'hello\nworld\n', truncated: false, markdown: false, html: false });
  assert.equal(read("it's $(odd).md").markdown, true);
  assert.equal(read("it's $(odd).md").text, '# title\n');
  const img = read('pic.png');
  assert.equal(img.type, 'image'); assert.match(img.dataUrl, /^data:image\/png;base64,iVBORw/);
  assert.equal(read('blob.bin').type, 'binary');
  assert.equal(read('src').type, 'dir');
  assert.equal(read('missing.txt').ok, false);
});

test('present: large text is cut, large images are not loaded', () => {
  const big = Buffer.alloc(F.TEXT_LIMIT, 97);
  assert.equal(F.present('a.log', big, F.TEXT_LIMIT * 3).truncated, true);
  assert.equal(F.present('a.png', Buffer.alloc(4), F.IMAGE_LIMIT + 1).type, 'toobig');
  assert.equal(F.parent('/a/b/c'), '/a/b'); assert.equal(F.parent('/a'), '/'); assert.equal(F.join('/a/', 'b'), '/a/b');
});

test('present: PDFs are recognised by their header, not just the name', () => {
  assert.deepEqual(F.present('a.pdf', Buffer.from('%PDF-1.7\n...'), 12), { ok: true, type: 'pdf', size: 12 });
  assert.equal(F.present('fake.pdf', Buffer.from('hello'), 5).type, 'binary');
  assert.equal(F.present('big.pdf', Buffer.from('%PDF-'), F.PDF_LIMIT + 1).type, 'toobig');
});

test('present: HTML is text that can also be rendered', () => {
  const r = F.present('page.html', Buffer.from('<h1>x</h1>'), 10);
  assert.deepEqual([r.type, r.html, r.text], ['text', true, '<h1>x</h1>']);
  assert.equal(F.present('big.htm', Buffer.from('<p>'), F.HTML_LIMIT + 1).html, false);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
