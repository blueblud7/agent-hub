// Agent Hub — phone inbox.
//
// Off by default. When enabled, a small web page is served on the local network so a phone can
// see the inbox cards and answer them. Access needs the pairing link (a 128-bit random token in
// the path, shown as a QR code in the app). Plain HTTP: use it on a network you trust or over
// Tailscale. The page gets its data from the renderer, the same cards the desktop shows.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STR = {
  en: { title: 'Agent Hub', empty: 'All quiet. Cards appear here when an agent needs you or finishes.', reply: 'Reply…', send: 'Send', gotit: 'Got it', sessions: 'Sessions', offline: 'Agent Hub is not reachable', needs: 'needs you', esc: 'Esc', enter: 'Enter', sent: 'Sent' },
  ko: { title: 'Agent Hub', empty: '조용해요. 에이전트가 나를 기다리거나 일을 끝내면 여기에 카드가 떠요.', reply: '답장…', send: '보내기', gotit: '확인', sessions: '세션', offline: 'Agent Hub에 연결할 수 없어요', needs: '입력 대기', esc: 'Esc', enter: 'Enter', sent: '보냄' },
};

const PAGE = s => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f131a"><title>Agent Hub</title>
<style>
:root{--bg:#0f131a;--panel:#151a23;--panel2:#1b212c;--raise:#222a37;--line:#262e3b;--line2:#354052;--text:#e7eaf0;--muted:#8a94a6;--off:#566072;--amber:#f0b44c;--green:#4cc38a;--red:#f2777a;--blue:#7aa2f7;--ink:#e7eaf0;--inkt:#10141b;--mono:ui-monospace,"SF Mono",Menlo,monospace}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;-webkit-text-size-adjust:100%}
header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:10px;padding:calc(env(safe-area-inset-top) + 12px) 16px 12px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
header b{font-size:16px;letter-spacing:-.01em}.count{font:600 11px var(--mono);padding:3px 7px;border-radius:6px;border:1px solid var(--line);color:var(--muted)}.count.hot{background:var(--amber);color:var(--inkt);border-color:transparent}
.dot{margin-left:auto;width:8px;height:8px;border-radius:50%;background:var(--green)}.dot.off{background:var(--red)}
main{padding:14px 12px calc(env(safe-area-inset-bottom) + 28px);display:flex;flex-direction:column;gap:12px;max-width:640px;margin:0 auto}
.label{font:600 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--off);padding:8px 4px 0}
.card{background:var(--panel2);border:1px solid var(--line);border-radius:14px;padding:13px;display:flex;flex-direction:column;gap:10px}
.card.waiting{border-color:color-mix(in srgb,var(--amber) 55%,var(--line));background:linear-gradient(180deg,color-mix(in srgb,var(--amber) 8%,var(--panel2)),var(--panel2) 45%)}
.head{display:flex;align-items:center;gap:9px}.name{font-weight:650}.time{margin-left:auto;color:var(--muted);font-size:12px}
.badge{display:inline-grid;place-items:center;width:26px;height:26px;flex:none;border-radius:7px;font:700 10.5px var(--mono);color:var(--c);background:color-mix(in srgb,var(--c) 14%,var(--panel));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c) 38%,transparent)}
.card.waiting .badge,.s.waiting .badge{box-shadow:0 0 0 1.5px var(--amber)}.s.working .badge{box-shadow:0 0 0 1.5px var(--green)}
.detail{font-size:15px;line-height:1.45}.card.waiting .detail{color:#f6cf8a}
pre{margin:0;max-height:190px;overflow:auto;background:#0c0f14;border:1px solid var(--line);border-radius:10px;padding:10px;font:11.5px/1.4 var(--mono);color:#a9b2c1;white-space:pre-wrap;word-break:break-word}
.opts{display:flex;flex-direction:column;gap:7px}
button{font:inherit;color:var(--text);background:var(--raise);border:1px solid var(--line2);border-radius:10px;padding:12px 13px;text-align:left;min-height:46px}
button:active{filter:brightness(1.25)}button.yes{background:color-mix(in srgb,var(--green) 14%,var(--raise));border-color:color-mix(in srgb,var(--green) 45%,transparent);color:#9fe3c2}
button.no{background:color-mix(in srgb,var(--red) 12%,var(--raise));border-color:color-mix(in srgb,var(--red) 40%,transparent);color:#f5a3a5}button.cur{box-shadow:inset 3px 0 0 var(--ink)}
.row{display:flex;gap:7px}.row button{flex:none;min-height:42px;padding:9px 14px}.row .grow{flex:1}
textarea{flex:1;font:inherit;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:11px 12px;min-height:46px;resize:none;outline:none}
button.send{background:var(--ink);color:var(--inkt);border-color:transparent;font-weight:650;text-align:center}
.empty{color:var(--off);text-align:center;padding:48px 24px}
.s{display:flex;align-items:center;gap:10px;padding:9px 6px;border-bottom:1px solid var(--line)}.s:last-child{border:none}.s .st{margin-left:auto;font:600 10.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.s.waiting .st{color:var(--amber)}
.list{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:2px 10px}
</style></head><body>
<header><b>${s.title}</b><span class="count" id="count">0</span><span class="dot" id="dot"></span></header>
<main><div id="cards"></div><div class="label">${s.sessions}</div><div class="list" id="sessions"></div></main>
<script>
const S=${JSON.stringify(s)};const $=q=>document.querySelector(q);
const esc=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const drafts={};let busy=false;
function ago(ts){const n=Math.round((Date.now()-ts)/1000);return n<60?n+'s':n<3600?Math.round(n/60)+'m':Math.round(n/3600)+'h'}
async function post(body){busy=true;try{await fetch('answer',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})}finally{busy=false;setTimeout(load,500)}}
function render(d){
  $('#count').textContent=d.cards.length;$('#count').className='count'+(d.cards.some(c=>c.kind==='waiting')?' hot':'');
  const active=document.activeElement&&document.activeElement.tagName==='TEXTAREA'?document.activeElement.dataset.id:null;
  document.querySelectorAll('textarea').forEach(t=>drafts[t.dataset.id]=t.value);
  $('#cards').innerHTML=d.cards.length?d.cards.map(c=>\`<div class="card \${c.kind}" data-id="\${esc(c.id)}">
    <div class="head"><span class="badge" style="--c:\${esc(c.color)}">\${esc(c.mark)}</span><span class="name">\${esc(c.name)}</span><span class="time">\${ago(c.ts)}</span></div>
    <div class="detail">\${esc(c.detail)}</div>\${c.preview?\`<pre>\${esc(c.preview)}</pre>\`:''}
    \${c.options.length?\`<div class="opts">\${c.options.map((o,i)=>\`<button class="\${o.tone} \${o.cur?'cur':''}" data-opt="\${i}">\${esc(o.label)}</button>\`).join('')}</div>\`:''}
    <div class="row">\${c.kind==='waiting'&&c.terminal?\`<button data-key="enter">\${S.enter}</button><button class="no" data-key="esc">\${S.esc}</button>\`:\`<button data-dismiss>\${S.gotit}</button>\`}</div>
    <div class="row"><textarea rows="1" data-id="\${esc(c.id)}" placeholder="\${S.reply}">\${esc(drafts[c.id]||'')}</textarea><button class="send" data-send>\${S.send}</button></div></div>\`).join(''):\`<div class="empty">\${S.empty}</div>\`;
  if(active){const t=document.querySelector('textarea[data-id="'+active+'"]');if(t){t.focus();t.setSelectionRange(t.value.length,t.value.length)}}
  $('#sessions').innerHTML=d.sessions.map(x=>\`<div class="s \${x.state}"><span class="badge" style="--c:\${esc(x.color)}">\${esc(x.mark)}</span><span>\${esc(x.name)}</span><span class="st">\${esc(x.label)}</span></div>\`).join('');
}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const card=b.closest('.card');if(!card)return;const id=card.dataset.id;
  if(b.dataset.opt!==undefined)post({id,type:'option',index:Number(b.dataset.opt)});
  else if(b.dataset.key)post({id,type:'key',key:b.dataset.key});
  else if(b.dataset.dismiss!==undefined)post({id,type:'dismiss'});
  else if(b.dataset.send!==undefined){const t=card.querySelector('textarea');const text=t.value.trim();if(text){drafts[id]='';t.value='';post({id,type:'text',text})}}});
async function load(){if(busy)return;if(document.activeElement&&document.activeElement.tagName==='TEXTAREA'&&document.activeElement.value)return;
  try{const r=await fetch('state',{cache:'no-store'});if(!r.ok)throw 0;render(await r.json());$('#dot').className='dot'}catch{$('#dot').className='dot off'}}
load();setInterval(load,2500);document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
</script></body></html>`;

module.exports = function createMobile({ port, dataDir, getState, answer, lang }) {
  const file = path.join(dataDir, 'mobile.json');
  let cfg = { enabled: false, token: '' };
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const save = () => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg), { mode: 0o600 }); };
  const newToken = () => { cfg.token = crypto.randomBytes(16).toString('hex'); };
  if (!/^[a-f0-9]{32}$/.test(cfg.token)) { newToken(); save(); }

  const bad = new Map();   // ip -> [timestamps] of wrong-link requests
  const tokenOk = got => { const a = Buffer.from(String(got || '')), b = Buffer.from(cfg.token); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  let server = null;

  function handle(req, res) {
    const ip = req.socket.remoteAddress || '';
    const now = Date.now();
    const tries = (bad.get(ip) || []).filter(t => now - t < 600000);
    if (tries.length >= 20) { res.statusCode = 429; return res.end(); }
    const m = /^\/m\/([a-f0-9]{1,64})\/([a-z]*)$/.exec(req.url.split('?')[0]);
    if (!m || !tokenOk(m[1])) { tries.push(now); bad.set(ip, tries); res.statusCode = 404; return setTimeout(() => res.end(), 300); }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method === 'GET' && m[2] === '') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'");
      return res.end(PAGE(STR[lang()] || STR.en));
    }
    if (req.method === 'GET' && m[2] === 'state') {
      return getState().then(s => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(s || { cards: [], sessions: [] })); })
        .catch(() => { res.statusCode = 503; res.end(); });
    }
    if (req.method === 'POST' && m[2] === 'answer') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); });
      return req.on('end', async () => {
        let msg; try { msg = JSON.parse(body); } catch { res.statusCode = 400; return res.end(); }
        const clean = { id: String(msg.id || '').slice(0, 40), type: String(msg.type || '') };
        if (clean.type === 'option') clean.index = Math.max(0, Math.min(8, Number(msg.index) | 0));
        else if (clean.type === 'key') clean.key = msg.key === 'esc' ? 'esc' : 'enter';
        else if (clean.type === 'text') clean.text = String(msg.text || '').slice(0, 4000);
        else if (clean.type !== 'dismiss') { res.statusCode = 400; return res.end(); }
        try { await answer(clean); res.end('ok'); } catch { res.statusCode = 500; res.end(); }
      });
    }
    res.statusCode = 404; res.end();
  }

  function apply() {
    if (cfg.enabled && !server) {
      server = http.createServer(handle);
      server.on('error', e => { console.error('[mobile]', e.message); server = null; });
      server.listen(port, '0.0.0.0');
    } else if (!cfg.enabled && server) { server.close(); server.closeAllConnections?.(); server = null; }
  }
  function addresses() {
    const out = [];
    for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const tailscale = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address);
      out.push({ label: tailscale ? 'Tailscale' : 'Wi-Fi / LAN', iface: name, url: `http://${a.address}:${port}/m/${cfg.token}/`, tailscale });
    }
    return out.sort((a, b) => Number(b.tailscale) - Number(a.tailscale));
  }
  apply();
  return {
    status: () => ({ enabled: cfg.enabled, port, urls: cfg.enabled ? addresses() : [] }),
    set: on => { cfg.enabled = !!on; save(); apply(); },
    reset: () => { newToken(); save(); },
    close: () => { if (server) { server.close(); server.closeAllConnections?.(); server = null; } },
  };
};
