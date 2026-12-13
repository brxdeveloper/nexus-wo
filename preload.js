const { ipcRenderer, contextBridge } = require('electron');
contextBridge.exposeInMainWorld('hardx', { abrirBios: () => ipcRenderer.invoke('bios'), tw: (a, id) => ipcRenderer.invoke('tw', a, id), estado: (ids) => ipcRenderer.invoke('tw-estado', ids), info: () => ipcRenderer.invoke('sys-info'), metricas: () => ipcRenderer.invoke('metricas'), ponto: () => ipcRenderer.invoke('ponto'), pontoInfo: () => ipcRenderer.invoke('ponto-info'), startup: () => ipcRenderer.invoke('startup'), restaurarTudo: () => ipcRenderer.invoke('restaurar-tudo'), log: () => ipcRenderer.invoke('log'), perfRun: (o) => ipcRenderer.invoke('perf-run', o), perfList: () => ipcRenderer.invoke('perf-list'), perfClear: () => ipcRenderer.invoke('perf-clear'), perfInfo: () => ipcRenderer.invoke('perf-info'), abrirTools: () => ipcRenderer.invoke('abrir-tools'), gameExe: (g) => ipcRenderer.invoke('game-exe', g) });
// Botões de minimizar/fechar do próprio app (tela de key e janela principal)
window.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('#wmin,#gmin,#wclose,#gx');
  if (!b) return;
  e.stopPropagation(); e.preventDefault();
  if (b.id === 'wmin' || b.id === 'gmin') ipcRenderer.send('win', 'min');
  else { document.body.classList.add('saindo'); setTimeout(() => ipcRenderer.send('win', 'close'), 220); }
}, true);

// Aviso pequeno no topo: "Atualização nova!"
ipcRenderer.on('update', () => {
  const d = document.createElement('div');
  d.textContent = 'Atualização nova!';
  d.style.cssText = 'position:fixed;top:14px;left:50%;transform:translate(-50%,-40px);z-index:2147483647;padding:8px 18px;border-radius:999px;font:600 13px system-ui,sans-serif;color:#0a0a0c;background:#f2f2f4;box-shadow:0 8px 30px rgba(0,0,0,.5);opacity:0;transition:transform .35s cubic-bezier(.2,.8,.2,1),opacity .35s;pointer-events:none';
  document.body.appendChild(d);
  requestAnimationFrame(() => { d.style.opacity = '1'; d.style.transform = 'translate(-50%,0)'; });
  setTimeout(() => { d.style.opacity = '0'; d.style.transform = 'translate(-50%,-40px)'; setTimeout(() => d.remove(), 400); }, 2800);
});
