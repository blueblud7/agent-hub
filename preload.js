const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hub', {
  init: () => ipcRenderer.invoke('init'),
  saveSessions: list => ipcRenderer.invoke('sessions:save', list),
  hookSnippet: () => ipcRenderer.invoke('hook-snippet'),
  debugScreen: id => ipcRenderer.invoke('debug:screen', id),
  probe: hostname => ipcRenderer.invoke('remote:probe', hostname),
  remoteKill: (host, pid) => ipcRenderer.invoke('remote:kill', { host, pid }),
  start: (session, cols, rows) => ipcRenderer.send('pty:start', { session, cols, rows }),
  stop: id => ipcRenderer.send('pty:stop', id),
  write: (id, data, broadcast = false) => ipcRenderer.send('pty:write', { id, data, broadcast }),
  resize: (id, cols, rows) => ipcRenderer.send('pty:resize', { id, cols, rows }),
  focus: id => ipcRenderer.send('focus', id),
  setLang: lang => ipcRenderer.send('lang', lang),
  roomRun: (cfg, text) => ipcRenderer.invoke('room:run', { cfg, text }),
  roomStop: id => ipcRenderer.invoke('room:stop', id),
  roomHistory: cfg => ipcRenderer.invoke('room:history', cfg),
  roomClear: cfg => ipcRenderer.invoke('room:clear', cfg),
  ollamaModels: where => ipcRenderer.invoke('ollama:models', where),
  ollamaStart: where => ipcRenderer.invoke('ollama:start', where),
  usageProbe: targets => ipcRenderer.invoke('usage:probe', targets),
  on: (ch, fn) => ipcRenderer.on(ch, (_e, payload) => fn(payload)),
});
