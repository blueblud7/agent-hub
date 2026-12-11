// Build docs/AgentHub-Tutorial.ko.pdf from docs/TUTORIAL.ko.md:  npx electron scripts/tutorial-pdf.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
const { marked } = require('marked');
const docs = path.join(__dirname, '..', 'docs');
const slug = s => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-');
const css = `
  @page { size: A4; margin: 16mm 15mm 18mm; }
  body { font: 10.5pt/1.62 -apple-system, "Apple SD Gothic Neo", sans-serif; color: #1b2230; }
  h1 { font-size: 22pt; display: flex; align-items: center; gap: 12px; padding-bottom: 10px; border-bottom: 3px solid #e0a83a; margin: 0 0 14px; }
  h1 img { width: 46px; height: 46px; }
  h2 { font-size: 15pt; margin: 26px 0 10px; padding-bottom: 5px; border-bottom: 2px solid #e0a83a; break-after: avoid; }
  h3 { font-size: 12pt; margin: 18px 0 6px; color: #9a6400; break-after: avoid; }
  a { color: #2563eb; text-decoration: none; }
  p, ul, ol, table, pre, blockquote { margin: 0 0 9px; }
  ul, ol { padding-left: 22px; }
  code { font: 9pt "SF Mono", Menlo, monospace; background: #f0f1f4; border-radius: 4px; padding: 1px 4px; }
  pre { background: #f5f6f8; border: 1px solid #dfe3e9; border-radius: 6px; padding: 8px 10px; white-space: pre-wrap; break-inside: avoid; }
  pre code { background: none; padding: 0; }
  table { border-collapse: collapse; width: 100%; font-size: 9.5pt; break-inside: avoid; }
  th, td { border: 1px solid #cfd5dd; padding: 4px 8px; text-align: left; vertical-align: top; }
  th { background: #f0f1f4; }
  blockquote { border-left: 3px solid #e0a83a; background: #fdf8ec; padding: 7px 12px; border-radius: 0 6px 6px 0; break-inside: avoid; }
  blockquote p { margin: 0; }
  hr { border: 0; border-top: 1px solid #dfe3e9; margin: 16px 0; }
  p[align=center] { break-inside: avoid; margin: 12px 0; }
  img { max-width: 100%; border-radius: 6px; }
  p[align=center] img { border: 1px solid #dfe3e9; }
  sub { font-size: 8.5pt; color: #5c6676; }
`;
app.whenReady().then(async () => {
  const md = fs.readFileSync(path.join(docs, 'TUTORIAL.ko.md'), 'utf8');
  let html = marked.parse(md, { gfm: true });
  html = html.replace(/<(h[1-3])>(.*?)<\/\1>/g, (_, h, t) => `<${h} id="${slug(t)}">${h === 'h1' ? '<img src="../assets/icon.png">' : ''}${t}</${h}>`);
  const file = path.join(docs, '.tutorial-print.html');
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>Agent Hub 튜토리얼</title><style>${css}</style>${html}`);
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadFile(file);
  await new Promise(r => setTimeout(r, 1500));
  const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
    footerTemplate: '<div style="width:100%;text-align:center;font-size:7pt;color:#888">Agent Hub 튜토리얼 · <span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
  fs.writeFileSync(path.join(docs, 'AgentHub-Tutorial.ko.pdf'), pdf);
  fs.unlinkSync(file);
  console.log('PDF', (pdf.length / 1048576).toFixed(1), 'MB');
  app.quit();
});
