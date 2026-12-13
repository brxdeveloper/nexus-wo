const { app, BrowserWindow, ipcMain, shell, net, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const tweaks = require('./tweaks');

// ====== ATUALIZAÇÃO AUTOMÁTICA ======
// Publique o index.html novo neste endereço (com o número do hardx-build maior) e todos os
// aplicativos instalados atualizam sozinhos, mostrando "Atualização nova!".
const UPDATE_URL = 'https://hardxtweaks.lovable.app/app/index.html';
const UPDATE_CADA_MS = 60 * 1000;

app.setPath('userData', path.join(app.getPath('appData'), 'Hardx Optimizer')); // pasta de dados antiga: preserva os backups dos valores originais
if (!app.requestSingleInstanceLock()) { app.quit(); }

let win;
const pastaCache = () => path.join(app.getPath('userData'), 'update');
const arqCache = () => path.join(pastaCache(), 'index.html');
const arqMeta = () => path.join(pastaCache(), 'meta.json');
const build = (txt) => { const m = /name="hardx-build"\s+content="(\d+)"/.exec(txt); return m ? Number(m[1]) : 0; };

// Usa a versão baixada se ela for mais nova que a do instalador; senão usa a do instalador
function arquivoAtual() {
  const empacotado = path.join(__dirname, 'index.html');
  try {
    const meta = JSON.parse(fs.readFileSync(arqMeta(), 'utf8'));
    if (meta.app === app.getVersion() && fs.existsSync(arqCache())) {
      const cache = fs.readFileSync(arqCache(), 'utf8');
      if (build(cache) > build(fs.readFileSync(empacotado, 'utf8'))) return arqCache();
    }
  } catch (e) {}
  return empacotado;
}

async function verificarAtualizacao() {
  try {
    const r = await net.fetch(UPDATE_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const txt = await r.text();
    // Confere se é mesmo o app (e não uma página de erro do site)
    if (txt.length < 100000 || !txt.includes('const CAT=') || !txt.includes('id="gate"') || !txt.includes('</html>')) return;
    const atual = arquivoAtual();
    if (build(txt) <= build(fs.readFileSync(atual, 'utf8'))) return;
    fs.mkdirSync(pastaCache(), { recursive: true });
    fs.writeFileSync(arqCache(), txt);
    fs.writeFileSync(arqMeta(), JSON.stringify({ app: app.getVersion(), build: build(txt) }));
    if (win && !win.isDestroyed()) {
      win.webContents.send('update');
      setTimeout(() => { if (win && !win.isDestroyed()) win.loadFile(arquivoAtual()); }, 3200);
    }
  } catch (e) { /* sem internet: tenta de novo depois */ }
}

function criar() {
  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 960, minHeight: 620,
    frame: false, show: false, backgroundColor: '#050505',
    title: 'Nexus Optimizer', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false, autoplayPolicy: 'no-user-gesture-required',
      devTools: !app.isPackaged
    }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(arquivoAtual());
  win.webContents.on('did-finish-load', () => {
    win.webContents.insertCSS('.drag{-webkit-app-region:drag}.nodrag,.nodrag *,button,a,input,select,textarea,label,summary{-webkit-app-region:no-drag}');
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.on('focus', verificarAtualizacao);
  setTimeout(verificarAtualizacao, 4000);
  setInterval(verificarAtualizacao, UPDATE_CADA_MS);
}
// ====== ABRIR BIOS: reinicia direto no firmware UEFI ======
const rodar = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true }, (err, so, se) =>
  res({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: (so || '') + (se || '') })));
ipcMain.handle('bios', async () => {
  if (process.platform !== 'win32') return { ok: false, motivo: 'indisponivel' };
  // Esta chave só existe em PCs que iniciam em UEFI
  const uefi = await rodar('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\State']);
  if (uefi.code !== 0) return { ok: false, motivo: 'nao-uefi' };
  const r = await rodar('shutdown', ['/r', '/fw', '/t', '0']);
  if (r.code === 0) return { ok: true };
  if (r.code === 5 || /negad|denied/i.test(r.out)) {
    // Sem permissão: pede Administrador (UAC) e tenta de novo
    const e = await rodar('powershell', ['-NoProfile', '-Command', "Start-Process shutdown -ArgumentList '/r','/fw','/t','0' -Verb RunAs -ErrorAction Stop"]);
    return e.code === 0 ? { ok: true } : { ok: false, motivo: 'cancelado' };
  }
  return { ok: false, motivo: 'indisponivel' };
});
// ====== IPC: só aceita mensagens da nossa própria janela e só executa ações da lista fixa do tweaks.js ======
const diag = tweaks.diag;
const confiavel = (e) => !!(e.senderFrame && /^file:/i.test(e.senderFrame.url));
const H = (canal, fn) => ipcMain.handle(canal, async (e, ...a) => { if (!confiavel(e)) return { ok: false, msg: 'Origem não autorizada.' }; try { return await fn(...a); } catch (x) { return { ok: false, msg: String(x && x.message || x) }; } });
H('tw', (a, id) => tweaks.tw(String(a), String(id)));
H('tw-estado', (ids) => tweaks.estado(Array.isArray(ids) ? ids.map(String).slice(0, 200) : []));
H('sys-info', () => diag.info());
H('metricas', () => diag.metricas());
H('ponto', () => tweaks.pontoManual());
H('ponto-info', () => tweaks.pontoInfo());
H('startup', () => tweaks.startup());
H('restaurar-tudo', () => tweaks.restaurarTudo());
H('log', () => tweaks.getLog());
H('perf-run', (o) => diag.perfRun(o));
H('perf-list', () => diag.perfList());
H('perf-clear', () => diag.perfClear());
H('perf-info', () => diag.perfInfo());
H('abrir-tools', () => { const p = path.join(app.getPath('userData'), 'tools'); fs.mkdirSync(p, { recursive: true }); shell.openPath(p); return { ok: true }; });
H('game-exe', async (g) => {
  g = String(g); if (!tweaks.GM[g]) return { ok: false, msg: 'Jogo desconhecido.' };
  const r = await dialog.showOpenDialog(win, { title: 'Escolha o executável do jogo', filters: [{ name: 'Executável', extensions: ['exe'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, cancelado: true, msg: 'Nenhum arquivo escolhido.' };
  return tweaks.setGamePath(g, r.filePaths[0]);
});
app.on('before-quit', () => diag.stop());
ipcMain.on('win', (_e, a) => { if (!win) return; if (a === 'min') win.minimize(); else if (a === 'close') win.close(); });
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => { tweaks.init(app.getPath('userData')); criar(); });
app.on('window-all-closed', () => app.quit());
