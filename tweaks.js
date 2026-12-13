'use strict';
// Motor de ajustes REAIS do Nexus Optimizer (Latência e Rede).
// Cada ajuste: detecta o estado atual, guarda o valor original antes de mudar, aplica, confirma lendo de volta e sabe reverter.
const { execFile } = require('child_process');
const os = require('os'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const fsp = fs.promises;
const diag = require('./diag');

let RUN = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true, maxBuffer: 16e6, timeout: 120000 }, (e, so, se) =>
  res({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, out: String(so || ''), err: String(se || '') })));
const ps = (s) => RUN('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '$ProgressPreference="SilentlyContinue";[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + s]);
diag.bind((c, a) => RUN(c, a), (s) => ps(s));
const q = (s) => String(s).replace(/'/g, "''");
const jarr = (s) => { s = String(s).trim(); if (!s) return []; try { const j = JSON.parse(s); return Array.isArray(j) ? j : [j]; } catch (e) { return []; } };

// ---------- backup dos valores originais ----------
let FILE = null, DB = {}, LOGF = null;
function init(dir) { FILE = path.join(dir, 'backup.json'); LOGF = path.join(dir, 'nexus.log'); diag.init(dir); try { DB = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { DB = {}; } }
const log = (m) => { try { if (LOGF) fs.appendFileSync(LOGF, new Date().toISOString() + '  ' + m + '\n'); } catch (e) {} };
const save = () => { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(DB, null, 1)); } catch (e) {} };
const bkHas = (k) => Object.prototype.hasOwnProperty.call(DB, k), bkGet = (k) => DB[k];
const bkSet = (k, v) => { DB[k] = v; save(); }, bkOnce = (k, v) => { if (!bkHas(k)) bkSet(k, v); }, bkDel = (k) => { delete DB[k]; save(); };

// ---------- sistema ----------
let BUILD = null;
const build = () => (BUILD !== null ? BUILD : parseInt(String(os.release()).split('.')[2], 10) || 0);
let ADM = null;
const isAdmin = async () => (ADM === null ? (ADM = (await RUN('net', ['session'])).code === 0) : ADM);
const sistema = async () => ({ build: build(), win: build() >= 22000 ? '11' : '10', admin: await isAdmin() });
let PONTO = false;
async function ponto() { // ponto de restauração, no máximo uma tentativa por sessão (o Windows limita a 1 a cada 24 h)
  if (PONTO) return; PONTO = true;
  try { await ps('Checkpoint-Computer -Description "Nexus Optimizer" -RestorePointType MODIFY_SETTINGS -ErrorAction Stop'); } catch (e) {}
}

// ---------- registro ----------
async function rget(k, n) {
  const r = await RUN('reg', ['query', k, '/v', n]); if (r.code) return null;
  const m = /^\s+.+?\s+(REG_[A-Z_]+)\s*(.*?)\s*$/m.exec(r.out); if (!m) return null;
  const num = m[1] === 'REG_DWORD' || m[1] === 'REG_QWORD', data = num ? Number(m[2]) : m[2];
  return { type: m[1], data, raw: String(data) };
}
const rset = (k, n, t, v) => RUN('reg', ['add', k, '/v', n, '/t', t, '/d', String(v), '/f']);
const rdel = (k, n) => RUN('reg', ['delete', k, '/v', n, '/f']);
const bkReg = (id, e) => id + '|' + e.k + '|' + e.n;
const regT = (E, o = {}) => {
  const ents = async () => (typeof E === 'function' ? E() : E);
  return Object.assign({}, o, {
    async det() {
      const l = await ents(); if (!l.length) return { disponivel: false, motivo: 'Não encontrado neste computador.' };
      let all = true;
      for (const e of l) { const v = await rget(e.k, e.n); if (e.need && !v) return { disponivel: false, motivo: e.need }; if (!v || String(v.data) !== String(e.on)) all = false; }
      return { ativo: all };
    },
    async on(id) {
      for (const e of await ents()) {
        const v = await rget(e.k, e.n); bkOnce(bkReg(id, e), v ? { t: v.type, d: v.raw } : null);
        const r = await rset(e.k, e.n, e.t || 'REG_DWORD', e.on); if (r.code) throw new Error('Não foi possível gravar no registro (' + e.n + ').');
      }
    },
    async off(id) {
      for (const e of await ents()) {
        const key = bkReg(id, e), has = bkHas(key), b = bkGet(key);
        if (has && b) await rset(e.k, e.n, b.t, b.d);
        else if (has) await rdel(e.k, e.n);
        else if (e.off !== undefined) await rset(e.k, e.n, e.t || 'REG_DWORD', e.off);
        else await rdel(e.k, e.n);
        bkDel(key);
      }
    }
  });
};

// ---------- energia (powercfg) ----------
async function pcq(sub, set) {
  const r = await RUN('powercfg', ['/query', 'SCHEME_CURRENT', sub, set]); if (r.code) return null;
  const h = r.out.match(/0x[0-9a-fA-F]{8}/g); if (!h || h.length < 2) return null;
  return { ac: parseInt(h[h.length - 2], 16), dc: parseInt(h[h.length - 1], 16) };
}
const pcSet = async (sub, set, v) => { const r = await RUN('powercfg', ['/setacvalueindex', 'SCHEME_CURRENT', sub, set, String(v)]); if (r.code) throw new Error('O powercfg recusou a alteração.'); await RUN('powercfg', ['/setactive', 'SCHEME_CURRENT']); };
const pcT = (sub, set, on, off) => ({
  async det() { const v = await pcq(sub, set); return v ? { ativo: v.ac === on } : { disponivel: false, motivo: 'Este PC não oferece essa configuração de energia.' }; },
  async on(id) { const v = await pcq(sub, set); bkOnce(id, v.ac); await pcSet(sub, set, on); },
  async off(id) { await pcSet(sub, set, bkHas(id) ? bkGet(id) : off); bkDel(id); }
});

// ---------- serviços ----------
const SK = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\';
async function svcInfo(n) { const s = await rget(SK + n, 'Start'); if (!s) return null; const d = await rget(SK + n, 'DelayedAutostart'); return { start: s.data, delayed: !!(d && d.data === 1) }; }
const svcSet = (n, i) => RUN('sc', ['config', n, 'start=', i.start === 2 ? (i.delayed ? 'delayed-auto' : 'auto') : i.start === 3 ? 'demand' : i.start === 4 ? 'disabled' : 'auto']);
const svcT = (names) => ({
  async det() {
    const l = []; for (const n of names) { const i = await svcInfo(n); if (i) l.push(i); }
    if (!l.length) return { disponivel: false, motivo: 'Esses serviços não existem nesta versão do Windows.' };
    return { ativo: l.every((i) => i.start >= 3) };
  },
  async on(id) { for (const n of names) { const i = await svcInfo(n); if (i && i.start === 2) { bkOnce(id + '|' + n, i); const r = await svcSet(n, { start: 3 }); if (r.code) throw new Error('Não foi possível alterar o serviço ' + n + '.'); } } },
  async off(id) { for (const n of names) { const k = id + '|' + n; if (bkHas(k)) { await svcSet(n, bkGet(k)); bkDel(k); } } }
});

// ---------- adaptadores de rede ----------
async function advQ(kw) {
  const r = await ps("Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Get-NetAdapterAdvancedProperty -ErrorAction SilentlyContinue | Where-Object { $_.RegistryKeyword -match '" + q(kw) + "' } | Select-Object Name,RegistryKeyword,@{n='V';e={@($_.RegistryValue)[0]}},@{n='Valid';e={@($_.ValidRegistryValues)}},@{n='Max';e={$_.NumericParameterMaxValue}} | ConvertTo-Json -Compress");
  return jarr(r.out).map((x) => ({ name: x.Name, kw: x.RegistryKeyword, v: x.V === undefined || x.V === null ? '' : String(x.V), valid: [].concat(x.Valid || []).map(String), max: Number(x.Max) || 0 }));
}
const advSet = async (name, kw, v) => { const r = await ps("Set-NetAdapterAdvancedProperty -Name '" + q(name) + "' -RegistryKeyword '" + q(kw) + "' -RegistryValue " + Number(v) + " -ErrorAction Stop"); if (r.code) throw new Error('O adaptador "' + name + '" recusou a alteração.'); };
// want(row) = valor desejado; ok(row) = já está no estado desejado
const advT = (kw, want, ok) => {
  const usable = (rows) => rows.filter((r) => { const w = want(r); return w !== null && (!r.valid.length || r.valid.includes(String(w))); });
  return {
    async det() {
      const rows = await advQ(kw); if (!rows.length) return { disponivel: false, motivo: 'Seu adaptador de rede não oferece esta opção.' };
      const u = usable(rows); if (!u.length) return { disponivel: false, motivo: 'Seu adaptador não aceita o valor necessário.' };
      return { ativo: u.every(ok) };
    },
    async on(id) { for (const r of usable(await advQ(kw))) if (!ok(r)) { bkOnce(id + '|' + r.name, r.v); await advSet(r.name, r.kw, want(r)); } },
    async off(id) {
      let n = 0; for (const r of await advQ(kw)) { const k = id + '|' + r.name; if (bkHas(k)) { await advSet(r.name, r.kw, bkGet(k)); bkDel(k); n++; } }
      if (!n) throw new Error('Não há valor original guardado. Restaure pelo Gerenciador de Dispositivos > Propriedades do adaptador > Avançado.');
    }
  };
};
const minValid = (r) => { const n = r.valid.map(Number).filter((x) => !isNaN(x)); return n.length ? Math.min(...n) : null; };
const bufTarget = (r) => Math.min(512, r.max || 512);

// ---------- ajustes ----------
const D = {};
const HK = 'HKCU\\', HL = 'HKLM\\', GCS = HK + 'System\\GameConfigStore', GB = HK + 'Software\\Microsoft\\GameBar';
// Latência
D['lat-bgapps'] = regT([{ k: HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', n: 'GlobalUserDisabled', on: 1 }]);
D['lat-gamemode'] = regT([{ k: GB, n: 'AutoGameModeEnabled', on: 1 }, { k: GB, n: 'AllowAutoGameMode', on: 1 }], { min: 15063, minTxt: 'Windows 10 versão 1703 ou superior' });
D['lat-capture'] = regT([{ k: GCS, n: 'GameDVR_Enabled', on: 0, off: 1 }, { k: HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', n: 'AppCaptureEnabled', on: 0, off: 1 }]);
D['lat-gamebar'] = regT([{ k: GB, n: 'UseNexusForGameBarEnabled', on: 0, off: 1 }, { k: GB, n: 'ShowStartupPanel', on: 0, off: 1 }]);
D['lat-fso'] = regT([{ k: GCS, n: 'GameDVR_FSEBehaviorMode', on: 2, off: 0 }, { k: GCS, n: 'GameDVR_HonorUserFSEBehaviorMode', on: 1, off: 0 }, { k: GCS, n: 'GameDVR_DXGIHonorFSEWindowsCompatible', on: 1, off: 0 }]);
D['lat-hags'] = regT([{ k: HL + 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', n: 'HwSchMode', on: 2, off: 1, need: 'Sua placa de vídeo ou driver não oferece HAGS.' }], { min: 19041, minTxt: 'Windows 10 versão 2004 ou superior' });
D['lat-startup'] = regT([{ k: HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize', n: 'StartupDelayInMSec', on: 0 }]);
D['lat-pthrot'] = regT([{ k: HL + 'SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling', n: 'PowerThrottlingOff', on: 1 }]);
D['lat-mouse'] = regT([{ k: HK + 'Control Panel\\Mouse', n: 'MouseSpeed', t: 'REG_SZ', on: '0', off: '1' }, { k: HK + 'Control Panel\\Mouse', n: 'MouseThreshold1', t: 'REG_SZ', on: '0', off: '6' }, { k: HK + 'Control Panel\\Mouse', n: 'MouseThreshold2', t: 'REG_SZ', on: '0', off: '10' }]);
D['lat-nthr'] = regT([{ k: HL + 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile', n: 'NetworkThrottlingIndex', on: 4294967295, off: 10 }]);
const IFK = HL + 'SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces';
D['lat-nagle'] = regT(async () => {
  const r = await RUN('reg', ['query', IFK]); const subs = r.out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /\\\{[0-9A-Fa-f-]+\}$/.test(l));
  return subs.flatMap((k) => [{ k, n: 'TcpAckFrequency', on: 1 }, { k, n: 'TCPNoDelay', on: 1 }]);
});
D['lat-usb'] = pcT('2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', 0, 1);
const HP = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', UL = 'e9a42b02-d5df-448d-aa00-03f14749eb61', guid = (s) => (/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(s) || [''])[0].toLowerCase();
D['lat-hp'] = {
  async det() { const r = await RUN('powercfg', ['/getactivescheme']); if (r.code) return { disponivel: false, motivo: 'Não foi possível ler o plano de energia.' }; const g = guid(r.out); return { ativo: g === HP || g === UL }; },
  async on(id) {
    const a = guid((await RUN('powercfg', ['/getactivescheme'])).out); bkOnce(id, a);
    const l = (await RUN('powercfg', ['/list'])).out.toLowerCase();
    if (!l.includes(HP)) { const d = await RUN('powercfg', ['-duplicatescheme', HP, HP]); if (d.code) throw new Error('Este PC não permite criar o plano Alto Desempenho.'); }
    const r = await RUN('powercfg', ['/setactive', HP]); if (r.code) throw new Error('Não foi possível ativar o plano Alto Desempenho.');
  },
  async off(id) { const b = bkHas(id) ? bkGet(id) : ''; const r = await RUN('powercfg', ['/setactive', b || '381b4222-f694-41f0-9685-ff5bb260df2e']); if (r.code) throw new Error('Não foi possível voltar ao plano anterior.'); bkDel(id); }
};
D['lat-services'] = svcT(['MapsBroker', 'RetailDemo', 'WMPNetworkSvc', 'Fax']);
const hpetQ = async () => jarr((await ps("Get-PnpDevice -FriendlyName 'High precision event timer' -ErrorAction SilentlyContinue | Select-Object InstanceId,Status | ConvertTo-Json -Compress")).out);
D['lat-hpet'] = {
  async det() { const l = await hpetQ(); if (!l.length) return { disponivel: false, motivo: 'Este PC não expõe o HPET ao Windows.' }; return { ativo: l.every((x) => x.Status !== 'OK') }; },
  async on() { const r = await ps("Get-PnpDevice -FriendlyName 'High precision event timer' | Disable-PnpDevice -Confirm:$false -ErrorAction Stop"); if (r.code) throw new Error('O Windows não permitiu desativar o HPET.'); },
  async off() { const r = await ps("Get-PnpDevice -FriendlyName 'High precision event timer' | Enable-PnpDevice -Confirm:$false -ErrorAction Stop"); if (r.code) throw new Error('O Windows não permitiu reativar o HPET.'); }
};
const bcd = async () => { const r = await RUN('bcdedit', ['/enum', '{current}']); return r.code ? null : r.out; };
const bcdVal = (o, k) => { const m = new RegExp(k + '\\s+(\\S+)', 'i').exec(o || ''); return m ? (/^(yes|sim|true)$/i.test(m[1]) ? 'yes' : 'no') : null; };
D['lat-dyn'] = {
  async det() { const o = await bcd(); if (o === null) return { disponivel: false, motivo: 'Não foi possível ler as configurações de inicialização (BCD).' }; return { ativo: bcdVal(o, 'disabledynamictick') === 'yes' }; },
  async on(id) { bkOnce(id, bcdVal(await bcd(), 'disabledynamictick')); const r = await RUN('bcdedit', ['/set', 'disabledynamictick', 'yes']); if (r.code) throw new Error('O bcdedit recusou a alteração.'); },
  async off(id) { const b = bkHas(id) ? bkGet(id) : null; const r = b ? await RUN('bcdedit', ['/set', 'disabledynamictick', b]) : await RUN('bcdedit', ['/deletevalue', 'disabledynamictick']); if (r.code) throw new Error('O bcdedit recusou a alteração.'); bkDel(id); }
};
// Rede
D['rd-wifips'] = pcT('19cbb8fa-5279-450e-9fac-8a3d5fedd0c1', '12bbebe6-58d6-4636-95bb-3217ef867c1a', 0, 0);
D['rd-roam'] = advT('roam', (r) => minValid(r), (r) => Number(r.v) === minValid(r));
D['rd-wolmagic'] = advT('^\\*WakeOnMagicPacket$', () => 0, (r) => r.v === '0');
D['rd-wolpattern'] = advT('^\\*WakeOnPattern$', () => 0, (r) => r.v === '0');
D['rd-rxbuf'] = advT('^\\*ReceiveBuffers$', bufTarget, (r) => Number(r.v) >= bufTarget(r));
D['rd-txbuf'] = advT('^\\*TransmitBuffers$', bufTarget, (r) => Number(r.v) >= bufTarget(r));
D['rd-eee'] = advT('^\\*EEE$', () => 0, (r) => r.v === '0');
D['rd-green'] = advT('^GreenEthernet$', () => 0, (r) => r.v === '0');
D['rd-intmod'] = advT('^\\*InterruptModeration$', () => 0, (r) => r.v === '0');
D['rd-flow'] = advT('^\\*FlowControl$', () => 3, (r) => r.v === '3');
D['rd-dns'] = {
  async rows() { return jarr((await ps("Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | Get-DnsClientServerAddress -AddressFamily IPv4 | Select-Object InterfaceIndex,InterfaceAlias,@{n='S';e={@($_.ServerAddresses)}} | ConvertTo-Json -Compress")).out); },
  async det() { const l = await this.rows(); if (!l.length) return { disponivel: false, motivo: 'Nenhum adaptador de rede conectado.' }; return { ativo: l.every((x) => [].concat(x.S || [])[0] === '1.1.1.1') }; },
  async on(id) { for (const x of await this.rows()) { bkOnce(id + '|' + x.InterfaceIndex, [].concat(x.S || [])); const r = await ps('Set-DnsClientServerAddress -InterfaceIndex ' + Number(x.InterfaceIndex) + " -ServerAddresses ('1.1.1.1','1.0.0.1') -ErrorAction Stop"); if (r.code) throw new Error('Não foi possível alterar o DNS de ' + x.InterfaceAlias + '.'); } },
  async off(id) { for (const x of await this.rows()) { const k = id + '|' + x.InterfaceIndex; if (!bkHas(k)) continue; const b = bkGet(k); await ps('Set-DnsClientServerAddress -InterfaceIndex ' + Number(x.InterfaceIndex) + (b.length ? " -ServerAddresses ('" + b.map(q).join("','") + "')" : ' -ResetServerAddresses')); bkDel(k); } }
};
const offT = (prop) => ({
  async get() { return jarr((await ps("Get-NetOffloadGlobalSetting | Select-Object @{n='v';e={\"$($_." + prop + ")\"}} | ConvertTo-Json -Compress")).out)[0]; },
  async det() { const g = await this.get(); return g ? { ativo: g.v === (prop === 'ReceiveSideScaling' ? 'Enabled' : 'Disabled') } : { disponivel: false, motivo: 'Não foi possível ler a configuração de rede.' }; },
  async on(id) { const g = await this.get(); bkOnce(id, g.v); const r = await ps('Set-NetOffloadGlobalSetting -' + prop + ' ' + (prop === 'ReceiveSideScaling' ? 'Enabled' : 'Disabled') + ' -ErrorAction Stop'); if (r.code) throw new Error('O Windows recusou a alteração.'); },
  async off(id) { const b = bkHas(id) ? bkGet(id) : (prop === 'ReceiveSideScaling' ? 'Disabled' : 'Enabled'); await ps('Set-NetOffloadGlobalSetting -' + prop + ' ' + b); bkDel(id); }
});
D['rd-rss'] = offT('ReceiveSideScaling');
D['rd-rsc'] = offT('ReceiveSegmentCoalescing');
D['rd-lso'] = {
  async rows() { return jarr((await ps("Get-NetAdapter -Physical | Get-NetAdapterLso -ErrorAction SilentlyContinue | Select-Object Name,@{n='v4';e={\"$($_.IPv4Enabled)\"}} | ConvertTo-Json -Compress")).out); },
  async det() { const l = await this.rows(); if (!l.length) return { disponivel: false, motivo: 'Seu adaptador não oferece LSO.' }; return { ativo: l.every((x) => x.v4 === 'True') }; },
  async on(id) { for (const x of await this.rows()) if (x.v4 !== 'True') { bkOnce(id + '|' + x.Name, false); const r = await ps("Enable-NetAdapterLso -Name '" + q(x.Name) + "' -IPv4 -ErrorAction Stop"); if (r.code) throw new Error('O adaptador recusou a alteração.'); } },
  async off(id) { for (const x of await this.rows()) { const k = id + '|' + x.Name; if (bkHas(k)) { await ps("Disable-NetAdapterLso -Name '" + q(x.Name) + "' -IPv4"); bkDel(k); } } }
};

// ---------- ações pontuais e verificações ----------
const lossOf = (o) => { const m = /\((\d+)%/.exec(o); return m ? Number(m[1]) : null; };
const avgOf = (o) => { const m = /=\s*(\d+)\s*ms\s*$/m.exec(o); return m ? Number(m[1]) : null; };
async function activeIf() {
  const l = jarr((await ps("Get-NetIPInterface -AddressFamily IPv4 | Where-Object { $_.ConnectionState -eq 'Connected' -and $_.InterfaceAlias -notmatch 'Loopback|vEthernet|VPN|Virtual|VMware|Bluetooth' } | Sort-Object InterfaceMetric | Select-Object -First 1 InterfaceAlias,NlMtu | ConvertTo-Json -Compress")).out);
  return l[0] ? { alias: l[0].InterfaceAlias, mtu: Number(l[0].NlMtu) } : null;
}
const pingDF = async (size) => /TTL=/i.test((await RUN('ping', ['-n', '1', '-f', '-l', String(size), '-w', '1500', '1.1.1.1'])).out);
const A = {};
A['rd-dnsflush'] = async () => { const r = await RUN('ipconfig', ['/flushdns']); return r.code ? { ok: false, msg: 'Não foi possível limpar o cache DNS.' } : { ok: true, msg: 'Cache DNS limpo.' }; };
A['rd-arp'] = async () => { const r = await RUN('netsh', ['interface', 'ip', 'delete', 'arpcache']); return r.code ? { ok: false, msg: 'Não foi possível limpar o cache ARP.' } : { ok: true, msg: 'Cache ARP limpo.' }; };
A['rd-renew'] = async () => { await RUN('ipconfig', ['/release']); const r = await RUN('ipconfig', ['/renew']); return r.code ? { ok: false, msg: 'Não foi possível renovar o IP. Confira a conexão.' } : { ok: true, msg: 'Novo endereço IP obtido.', detalhes: r.out.trim() }; };
A['rd-resetadp'] = async () => { const r = await ps("$a=Get-NetAdapter -Physical | Where-Object Status -eq 'Up'; if(-not $a){exit 3}; $a | Restart-NetAdapter -Confirm:$false -ErrorAction Stop"); return r.code === 3 ? { ok: false, msg: 'Nenhum adaptador conectado para reiniciar.' } : r.code ? { ok: false, msg: 'Não foi possível reiniciar o adaptador.' } : { ok: true, msg: 'Adaptador reiniciado.' }; };
A['rd-tcpreset'] = async () => { const a = await RUN('netsh', ['int', 'ip', 'reset']); const b = await RUN('netsh', ['winsock', 'reset']); return (a.code && b.code) ? { ok: false, msg: 'O Windows recusou a restauração.' } : { ok: true, msg: 'TCP/IP e Winsock restaurados. Reinicie o PC para concluir.' }; };
A['rd-mtu'] = async () => {
  const i = await activeIf(); if (!i) return { ok: false, msg: 'Nenhuma conexão ativa para testar.' };
  if (!(await pingDF(1272))) return { ok: false, msg: 'Não foi possível testar: sem resposta do servidor de teste (1.1.1.1). MTU não alterado.' };
  let lo = 1272, hi = 1472; if (await pingDF(hi)) lo = hi; else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (await pingDF(m)) lo = m; else hi = m; }
  const opt = lo + 28, txt = 'Conexão: ' + i.alias + '\nMTU atual: ' + i.mtu + '\nMaior MTU sem fragmentação: ' + opt;
  if (opt >= i.mtu) return { ok: true, msg: 'MTU atual (' + i.mtu + ') já é adequado. Nada foi alterado.', detalhes: txt };
  bkOnce('rd-mtu|' + i.alias, i.mtu);
  const r = await RUN('netsh', ['interface', 'ipv4', 'set', 'subinterface', i.alias, 'mtu=' + opt, 'store=persistent']);
  return r.code ? { ok: false, msg: 'O Windows recusou o novo MTU.', detalhes: txt } : { ok: true, msg: 'MTU ajustado de ' + i.mtu + ' para ' + opt + '. O valor original foi guardado.', detalhes: txt };
};
A['rd-mturestore'] = async () => {
  const ks = Object.keys(DB).filter((k) => k.startsWith('rd-mtu|')); if (!ks.length) return { ok: true, msg: 'Não há MTU original guardado pelo Nexus Optimizer. Nada foi alterado.' };
  for (const k of ks) { const r = await RUN('netsh', ['interface', 'ipv4', 'set', 'subinterface', k.slice(7), 'mtu=' + DB[k], 'store=persistent']); if (r.code) return { ok: false, msg: 'O Windows recusou restaurar o MTU.' }; bkDel(k); }
  return { ok: true, msg: 'MTU original restaurado.' };
};
A['rd-checksum'] = async () => { const r = await ps("Get-NetAdapter -Physical | Get-NetAdapterChecksumOffload -ErrorAction SilentlyContinue | Format-Table Name,IpIPv4Enabled,TcpIPv4Enabled,UdpIPv4Enabled -AutoSize | Out-String -Width 200"); const t = r.out.trim(); return t ? { ok: true, msg: 'Verificação concluída.', detalhes: t + '\n\nO padrão do Windows (RxTxEnabled) é o recomendado: deixa a placa de rede calcular os checksums e alivia a CPU.' } : { ok: false, msg: 'Seu adaptador não informa Checksum Offload.' }; };
A['rd-jumbo'] = async () => { const l = await advQ('^\\*JumboPacket$'); if (!l.length) return { ok: true, msg: 'Seu adaptador não oferece Jumbo Frames.' }; return { ok: true, msg: 'Verificação concluída.', detalhes: l.map((x) => x.name + ': ' + (x.v === '1514' || x.v === '1500' || x.v === '0' ? 'desativado (padrão)' : 'valor ' + x.v)).join('\n') + '\n\nJumbo Frames só deve ficar ativo se TODA a sua rede (roteador, switch, outros PCs) usar o mesmo tamanho. Para jogos e internet, mantenha o padrão.' }; };
A['rd-loss'] = async () => { const r = await RUN('ping', ['-n', '30', '1.1.1.1']); const l = lossOf(r.out), a = avgOf(r.out); if (l === null) return { ok: false, msg: 'Não foi possível testar: sem resposta do servidor de teste.', detalhes: r.out.trim() }; return { ok: true, msg: 'Perda de pacotes: ' + l + '%' + (a !== null ? ', latência média ' + a + ' ms' : '') + '.', detalhes: r.out.trim() + '\n\n' + (l === 0 ? 'Sem perda de pacotes.' : l < 3 ? 'Perda baixa. Se houver travadas, teste por cabo.' : 'Perda alta: verifique cabo, Wi-Fi, roteador e provedor.') }; };
A['rd-diag'] = async () => {
  const L = []; const gw = (await ps("(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1).NextHop")).out.trim();
  if (!gw) return { ok: false, msg: 'Sem rota de rede: o PC não está conectado.' };
  const g = await RUN('ping', ['-n', '4', gw]); L.push('Roteador (' + gw + '): perda ' + lossOf(g.out) + '%' + (avgOf(g.out) !== null ? ', ' + avgOf(g.out) + ' ms' : ''));
  const n = await RUN('ping', ['-n', '4', '1.1.1.1']); L.push('Internet (1.1.1.1): perda ' + lossOf(n.out) + '%' + (avgOf(n.out) !== null ? ', ' + avgOf(n.out) + ' ms' : ''));
  const d = await ps("Resolve-DnsName example.com -Type A -ErrorAction Stop | Out-Null"); L.push('DNS: ' + (d.code ? 'falhou' : 'funcionando'));
  const bad = lossOf(g.out) !== 0 ? 'Problema entre o PC e o roteador (cabo, Wi-Fi ou roteador).' : lossOf(n.out) !== 0 ? 'O roteador responde, mas a internet falha (provedor ou modem).' : d.code ? 'A internet responde, mas o DNS falha. Tente o ajuste "Configurar DNS".' : 'Conexão saudável.';
  return { ok: true, msg: bad, detalhes: L.join('\n') + '\n\nConclusão: ' + bad };
};
A['lat-vbs'] = async () => {
  const r = await ps("$d=Get-CimInstance -ClassName Win32_DeviceGuard -Namespace root\\Microsoft\\Windows\\DeviceGuard -ErrorAction Stop; [string]$d.VirtualizationBasedSecurityStatus"); const s = r.out.trim();
  if (r.code || !s) return { ok: false, msg: 'Não foi possível consultar o estado da VBS neste PC.' };
  const on = s === '2'; return { ok: true, msg: on ? 'A VBS está ativa.' : 'A VBS está desativada.', detalhes: (on ? 'A Segurança Baseada em Virtualização está em execução. Ela protege o Windows, mas pode custar alguns pontos de FPS em certos jogos.' : 'A VBS não está em execução neste PC.') + '\n\nO Nexus Optimizer não altera a VBS: é um recurso de segurança do Windows. Para mudar, use Segurança do Windows > Segurança do dispositivo > Isolamento de núcleo.' };
};
A['lat-timer'] = async () => {
  const L = [], o = await bcd();
  if (o !== null) for (const k of ['useplatformclock', 'useplatformtick', 'disabledynamictick', 'tscsyncpolicy']) L.push(k + ': ' + (new RegExp(k, 'i').test(o) ? 'definido no BCD' : 'padrão do Windows'));
  const h = await hpetQ(); L.push('HPET no Windows: ' + (h.length ? (h.every((x) => x.Status !== 'OK') ? 'desativado' : 'ativo') : 'não encontrado'));
  const t = await ps("Add-Type -Namespace W -Name N -MemberDefinition '[DllImport(\"ntdll.dll\")] public static extern int NtQueryTimerResolution(out uint a,out uint b,out uint c);'; $a=[uint32]0;$b=[uint32]0;$c=[uint32]0; [W.N]::NtQueryTimerResolution([ref]$a,[ref]$b,[ref]$c) | Out-Null; \"$a $b $c\"");
  const m = /^(\d+) (\d+) (\d+)$/.exec(t.out.trim()); if (m) L.push('Resolução atual do timer: ' + (Number(m[3]) / 10000).toFixed(2) + ' ms (mínimo ' + (Number(m[2]) / 10000).toFixed(2) + ' ms)');
  return { ok: true, msg: 'Verificação do timer concluída.', detalhes: L.join('\n') + '\n\nO Windows gerencia o timer sozinho. Parâmetros forçados no BCD só ajudam em casos específicos; se algum aparece como "definido" e você não sabe o motivo, o ideal é remover.' };
};
A['lat-procs'] = async () => {
  const l = jarr((await ps("Get-Process | Sort-Object WS -Descending | Select-Object -First 12 Name,@{n='MB';e={[int]($_.WS/1MB)}},@{n='CPU';e={[int]$_.CPU}} | ConvertTo-Json -Compress")).out);
  if (!l.length) return { ok: false, msg: 'Não foi possível listar os processos.' };
  return { ok: true, msg: 'Lista dos 12 processos que mais usam memória.', detalhes: 'Processo'.padEnd(28) + 'Memória (MB)'.padEnd(14) + 'CPU acumulada (s)\n' + l.map((x) => String(x.Name).padEnd(28) + String(x.MB).padEnd(14) + x.CPU).join('\n') + '\n\nFeche pelo Gerenciador de Tarefas o que você não estiver usando. O app não encerra processos sozinho.' };
};

// ======================= Windows: limpeza, visual, notificações =======================
const CDM = HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager';
D['win-transp'] = regT([{ k: HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', n: 'EnableTransparency', on: 0, off: 1 }]);
D['win-anim'] = regT([{ k: HK + 'Control Panel\\Desktop\\WindowMetrics', n: 'MinAnimate', t: 'REG_SZ', on: '0', off: '1' }, { k: HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', n: 'TaskbarAnimations', on: 0, off: 1 }]);
D['win-tips'] = regT(['SubscribedContent-338388Enabled', 'SubscribedContent-338389Enabled', 'SubscribedContent-353694Enabled', 'SubscribedContent-353696Enabled', 'SystemPaneSuggestionsEnabled', 'SoftLandingEnabled'].map((n) => ({ k: CDM, n, on: 0, off: 1 })));
D['win-toast'] = regT([{ k: HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications', n: 'ToastEnabled', on: 0, off: 1 }]);
const mb = (b) => (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
async function cleanDir(dir, maxAge, test) {
  let freed = 0, files = 0;
  const walk = async (d) => { let es; try { es = await fsp.readdir(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of es) { const p = path.join(d, e.name); try { if (test && !test(e.name)) continue; const st = await fsp.lstat(p); if (Date.now() - st.mtimeMs < maxAge) continue;
      if (e.isDirectory()) { await walk(p); await fsp.rmdir(p).catch(() => {}); } else { await fsp.unlink(p); freed += st.size; files++; } } catch (x) {} } };
  await walk(dir); return { freed, files };
}
const tempDirs = () => [process.env.TEMP, path.join(process.env.WINDIR || 'C:\\Windows', 'Temp')].filter((d) => d && /[\\/]temp$/i.test(d));
A['win-clean-temp'] = async () => { let f = 0, n = 0; for (const d of tempDirs()) { const r = await cleanDir(d, 864e5); f += r.freed; n += r.files; } log('Limpeza de temporários: ' + mb(f) + ' em ' + n + ' arquivos'); return { ok: true, msg: 'Liberados ' + mb(f) + ' (' + n + ' arquivos). Arquivos em uso e criados nas últimas 24 horas foram preservados.' }; };
A['win-clean-thumbs'] = async () => { const d = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Explorer'); const r = await cleanDir(d, 0, (n) => /^(thumbcache|iconcache).*\.db$/i.test(n)); return { ok: true, msg: 'Liberados ' + mb(r.freed) + '. O Windows recria as miniaturas conforme você usa o Explorador.' }; };
A['win-clean-recycle'] = async () => { const r = await ps('Clear-RecycleBin -Force -ErrorAction Stop'); return r.code ? { ok: false, msg: 'Não foi possível esvaziar a Lixeira (ela pode já estar vazia).' } : { ok: true, msg: 'Lixeira esvaziada.' }; };
A['win-programs'] = async () => {
  const r = await ps("$k='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*';Get-ItemProperty $k -ErrorAction SilentlyContinue|Where-Object{$_.DisplayName -and -not $_.SystemComponent}|Select-Object DisplayName,Publisher,@{n='MB';e={[int]($_.EstimatedSize/1024)}}|ConvertTo-Json -Compress");
  const ap = await ps("Get-AppxPackage -AllUsers -ErrorAction SilentlyContinue | Where-Object { $_.NonRemovable -eq $false } | Select-Object -ExpandProperty Name");
  const PAT = [[/McAfee|Norton|WildTangent|Candy ?Crush|Booking\.com/i, 'teste/oferta que costuma vir pré-instalada'], [/CyberLink|Dropbox Promotion|Amazon (Music|Assistant)|Spotify Promo/i, 'extra de fábrica, avalie se você usa'], [/SupportAssist|Support Assistant|Lenovo Vantage|MyASUS|Acer Care|Alienware Command|Armoury|Smart Switch/i, 'utilitário do fabricante: útil para drivers e BIOS, avalie se você usa']];
  const apps = jarr(r.out).filter((x) => x && x.DisplayName), hits = [];
  for (const a of apps) for (const [re, why] of PAT) if (re.test(a.DisplayName)) { hits.push(a.DisplayName + (a.MB ? ' (' + a.MB + ' MB)' : '') + ' — ' + why); break; }
  const AP = /BingNews|BingWeather|BingFinance|BingSports|ZuneMusic|ZuneVideo|MicrosoftSolitaireCollection|SkypeApp|GetHelp|Getstarted|WindowsFeedbackHub|People$|MixedReality|Microsoft3DViewer|Print3D|YourPhone|MicrosoftTeams|Clipchamp/i;
  const apx = ap.out.split(/\r?\n/).map((x) => x.trim()).filter((x) => AP.test(x));
  const n = hits.length + apx.length;
  return { ok: true, msg: n ? n + ' possíveis candidatos. Nada foi removido.' : 'Nenhum programa de teste ou pré-instalado comum foi encontrado.', detalhes: (hits.length ? 'PROGRAMAS INSTALADOS\n' + hits.join('\n') + '\n\n' : '') + (apx.length ? 'APLICATIVOS DA MICROSOFT STORE PRÉ-INSTALADOS\n' + apx.join('\n') + '\n\n' : '') + 'O Nexus Optimizer só identifica. Para remover, use Configurações > Aplicativos do Windows, que mantém o desinstalador oficial de cada programa. Remover aplicativos não é revertível por este app.' };
};
A['sys-drivers'] = async () => {
  const r = await ps("Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceClass -in 'DISPLAY','NET','MEDIA','BLUETOOTH','HDC','SCSIADAPTER' -and $_.DeviceName } | Select-Object DeviceClass,DeviceName,DriverVersion,@{n='D';e={if($_.DriverDate){$_.DriverDate.ToString('yyyy-MM-dd')}}} | ConvertTo-Json -Compress");
  const l = jarr(r.out); if (!l.length) return { ok: false, msg: 'Não foi possível listar os drivers.' };
  const old = (d) => d && (Date.now() - Date.parse(d)) / 864e5 > 1095;
  return { ok: true, msg: l.length + ' drivers de vídeo, rede, áudio, Bluetooth e armazenamento.', detalhes: l.map((x) => String(x.DeviceClass).padEnd(10) + String(x.DeviceName).slice(0, 44).padEnd(46) + String(x.DriverVersion || '').padEnd(18) + (x.D || '') + (old(x.D) ? '  (mais de 3 anos)' : '')).join('\n') + '\n\nData antiga não significa problema: drivers de áudio e rede costumam ficar estáveis por anos. Priorize atualizar o driver da GPU, pelo site do fabricante.' };
};
// ---- inicialização (lista dinâmica) ----
const DYN = {}; let SKIPPED = 0;
const SEC = /SecurityHealth|Defender|Antivirus|Kaspersky|Avast|AVG|Bitdefender|ESET|Norton|McAfee|Malwarebytes|Sophos|CrowdStrike|Windows Security/i, DEVI = /Realtek|Nahimic|Waves|Synaptics|ELAN|Touchpad|Bluetooth|igfx|RAVBg|NvBackend|Wacom|Razer|Logitech|Corsair|SteelSeries|iCUE|Armoury|Intel.*Graphics/i;
const APR = HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\';
const APRM = HL + 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\';
async function startupScan() {
  const src = [['HKCU', HK + 'Software\\Microsoft\\Windows\\CurrentVersion\\Run', APR + 'Run'], ['HKLM', HL + 'Software\\Microsoft\\Windows\\CurrentVersion\\Run', APRM + 'Run'], ['HKLM32', HL + 'Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run', APRM + 'Run32']];
  const raw = [];
  for (const [s, key, ap] of src) { const r = await RUN('reg', ['query', key]); if (r.code) continue; for (const line of r.out.split(/\r?\n/)) { const m = /^\s+(.+?)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/.exec(line); if (m) raw.push({ s, name: m[1], cmd: m[2].trim(), ap }); } }
  for (const [s, dir, ap] of [['pasta', path.join(process.env.APPDATA || '', 'Microsoft\\Windows\\Start Menu\\Programs\\Startup'), APR + 'StartupFolder'], ['pasta-pc', path.join(process.env.PROGRAMDATA || '', 'Microsoft\\Windows\\Start Menu\\Programs\\StartUp'), APRM + 'StartupFolder']]) {
    try { for (const f of fs.readdirSync(dir)) if (!/^desktop\.ini$/i.test(f)) raw.push({ s, name: f, cmd: path.join(dir, f), ap }); } catch (e) {} }
  for (const k of Object.keys(DYN)) delete DYN[k]; SKIPPED = 0; const out = [];
  for (const x of raw) {
    if (SEC.test(x.name) || SEC.test(x.cmd)) { SKIPPED++; continue; }
    const id = 'su-' + crypto.createHash('sha1').update(x.s + '|' + x.name).digest('hex').slice(0, 10), dev = DEVI.test(x.name + x.cmd);
    const isOff = (v) => !!v && /^[0-9a-f]{2}/i.test(String(v.data)) && (parseInt(String(v.data).slice(0, 2), 16) & 1) === 1;
    DYN[id] = {
      async det() { return { ativo: isOff(await rget(x.ap, x.name)) }; },
      async on(i) { const v = await rget(x.ap, x.name); bkOnce(i + '|' + x.ap + '|' + x.name, v ? { t: v.type, d: v.raw } : null); const r = await rset(x.ap, x.name, 'REG_BINARY', '030000000000000000000000'); if (r.code) throw new Error('Não foi possível gravar no registro.'); },
      async off(i) { const k = i + '|' + x.ap + '|' + x.name; if (bkHas(k)) { const b = bkGet(k); if (b) await rset(x.ap, x.name, b.t, b.d); else await rdel(x.ap, x.name); bkDel(k); } else await rset(x.ap, x.name, 'REG_BINARY', '020000000000000000000000'); }
    };
    out.push({ id, nome: x.name, cmd: x.cmd, origem: x.s, dev });
  }
  return out;
}
async function startup() { const l = await startupScan(); for (const x of l) x.ativo = !!(await DYN[x.id].det()).ativo; return { itens: l, omitidos: SKIPPED }; }
// ======================= GPU =======================
A['gpu-diag'] = async () => {
  const h = await diag.info(), L = [], rec = []; const gs = h.gpuDetalhes || [];
  if (!gs.length) return { ok: false, msg: 'Nenhuma placa de vídeo detectada.' };
  const b = build();
  for (const g of gs) {
    const v = /nvidia/i.test(g.fab + g.nome) ? 'NVIDIA' : /amd|advanced micro|radeon/i.test(g.fab + g.nome) ? 'AMD' : /intel/i.test(g.fab + g.nome) ? 'Intel' : 'Outro';
    let dv = g.driver || '?'; if (v === 'NVIDIA' && /^\d+\.\d+\.\d+\.\d+$/.test(dv)) { const p = dv.split('.'); const n = (p[2] + p[3]).slice(-5); dv = dv + ' (NVIDIA ' + n.slice(0, 3) + '.' + n.slice(3) + ')'; }
    const idade = g.data ? Math.floor((Date.now() - Date.parse(g.data)) / 864e5 / 30) : null;
    L.push(g.nome + '\n  Fabricante: ' + v + '\n  Driver: ' + dv + (g.data ? ' de ' + g.data : '') + (idade !== null ? ' (' + idade + ' meses)' : '') + (g.res ? '\n  Tela: ' + g.res : ''));
    if (/Microsoft Basic|Basic Display/i.test(g.nome)) rec.push('Driver de vídeo genérico da Microsoft: instale o driver do fabricante da placa. Sem ele, não há aceleração gráfica completa.');
    else if (idade !== null && idade > 12) rec.push(g.nome + ': driver com mais de 12 meses. Vale conferir uma versão mais nova no site do fabricante.');
    if (v === 'NVIDIA') rec.push('NVIDIA: dentro do jogo, ative o NVIDIA Reflex quando existir. No Painel de Controle NVIDIA, "Gerenciamento de energia: preferir desempenho máximo" pode ser aplicado só ao programa do jogo, não ao sistema todo.');
    if (v === 'AMD') rec.push('AMD: ative o Radeon Anti-Lag apenas nos jogos compatíveis (não use em jogos com anti-cheat que o bloqueiem). O Radeon Chill limita o FPS de propósito; desative-o se o objetivo for FPS máximo.');
    if (v === 'Intel') rec.push('Intel: gráficos integrados usam a RAM do PC. Memória em dual-channel (dois pentes iguais) faz grande diferença. Atualize o driver pelo Intel Driver & Support Assistant.');
  }
  if (gs.length > 1) rec.push('Mais de uma GPU detectada (integrada + dedicada): confirme em Configurações > Sistema > Tela > Elementos gráficos que o jogo usa a GPU de alto desempenho. O Nexus Optimizer faz isso na aba Games ("Escolher .exe do jogo").');
  const hg = await rget(HL + 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode');
  L.push('\nHAGS (agendamento de GPU acelerado por hardware): ' + (b < 19041 ? 'requer Windows 10 versão 2004 ou superior' : hg ? (hg.data === 2 ? 'ativo' : 'desativado') + ' (suportado)' : 'não suportado por esta placa/driver'));
  return { ok: true, msg: gs.length + (gs.length === 1 ? ' GPU detectada.' : ' GPUs detectadas.'), detalhes: L.join('\n') + '\n\nRECOMENDAÇÕES (nenhuma é aplicada automaticamente)\n- ' + (rec.length ? rec.join('\n- ') : 'Nenhuma pendência encontrada.') + '\n\nO Nexus Optimizer não faz overclock, undervolt nem altera voltagens.' };
};
A['gm-hags'] = async () => {
  const b = build(); if (b < 19041) return { ok: true, msg: 'HAGS indisponível: requer Windows 10 versão 2004 ou superior.' };
  const hg = await rget(HL + 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode');
  if (!hg) return { ok: true, msg: 'Sua placa de vídeo ou driver não oferece HAGS.' };
  return { ok: true, msg: 'HAGS está ' + (hg.data === 2 ? 'ativo' : 'desativado') + '.', detalhes: 'HAGS permite que a GPU gerencie a própria fila de renderização. O efeito varia: em alguns jogos reduz a latência, em outros não muda ou piora. Para decidir, meça na aba Desempenho com e sem HAGS, na mesma cena. Para alterar, use o ajuste "HAGS (GPU Scheduling)" na aba Latência.' };
};
A['gpu-clean'] = async () => {
  const L = process.env.LOCALAPPDATA || '', P = process.env.ProgramData || '';
  const dirs = [path.join(L, 'D3DSCache'), path.join(L, 'NVIDIA', 'DXCache'), path.join(L, 'NVIDIA', 'GLCache'), path.join(P, 'NVIDIA Corporation', 'NV_Cache'), path.join(L, 'AMD', 'DxCache'), path.join(L, 'AMD', 'DxcCache'), path.join(L, 'AMD', 'GLCache')];
  let f = 0, n = 0; for (const d of dirs) { const r = await cleanDir(d, 0); f += r.freed; n += r.files; }
  log('Limpeza de cache de shaders: ' + mb(f)); return { ok: true, msg: 'Liberados ' + mb(f) + ' (' + n + ' arquivos). Os jogos recriam o cache e podem demorar um pouco mais na primeira abertura.' };
};
// ======================= Memória =======================
A['mem-diag'] = async () => {
  const h = await diag.info(), tot = os.totalmem(), free = os.freemem(), used = tot - free, L = [], rec = [];
  L.push('RAM total: ' + (tot / 2 ** 30).toFixed(1) + ' GB\nEm uso: ' + (used / 2 ** 30).toFixed(1) + ' GB (' + Math.round(used / tot * 100) + '%)\nDisponível: ' + (free / 2 ** 30).toFixed(1) + ' GB\nConfiguração: ' + h.ram);
  const m = h.ramMod || [];
  if (m.length === 1) rec.push('Há apenas um pente de memória. Dois pentes iguais (dual-channel) aumentam a largura de banda e ajudam jogos e gráficos integrados.');
  if (m[0] && m[0].nominal && m[0].atual && m[0].atual < m[0].nominal * 0.95) rec.push('Sua RAM é vendida para ' + m[0].nominal + ' MT/s, mas está rodando a ' + m[0].atual + ' MT/s. Provavelmente o perfil XMP/EXPO está desligado: veja a aba BIOS.');
  if (used / tot > 0.85) rec.push('Uso de memória acima de 85%. Feche programas pesados (lista abaixo) e revise os aplicativos de inicialização.');
  if (tot / 2 ** 30 < 8) rec.push('Com menos de 8 GB, o Windows e os jogos modernos usam muito o disco (memória virtual). Mais RAM é a melhoria mais efetiva.');
  const pr = jarr((await ps("Get-Process | Sort-Object WS -Descending | Select-Object -First 8 Name,@{n='MB';e={[int]($_.WS/1MB)}} | ConvertTo-Json -Compress")).out);
  L.push('\nMAIORES CONSUMIDORES\n' + pr.map((x) => String(x.Name).padEnd(28) + x.MB + ' MB').join('\n'));
  const su = await startup(); L.push('\nAplicativos de inicialização (gerenciáveis): ' + su.itens.length + '. Veja Debloat > Inicialização.');
  return { ok: true, msg: 'Uso de memória: ' + Math.round(used / tot * 100) + '%.', detalhes: L.join('\n') + '\n\nRECOMENDAÇÕES\n- ' + (rec.length ? rec.join('\n- ') : 'Sua memória está em boa situação.') + '\n\nO Nexus Optimizer não usa "limpadores de RAM": o Windows já gerencia o cache (standby) e liberá-lo à força deixa o PC mais lento.' };
};
// ======================= Timer =======================
const BK = ['useplatformclock', 'useplatformtick', 'tscsyncpolicy', 'disabledynamictick'], BOOL = new Set(['useplatformclock', 'useplatformtick', 'disabledynamictick']);
const bcdRaw = (o, k) => { const m = new RegExp('^\\s*' + k + '\\s+(\\S+)', 'mi').exec(o || ''); return m ? (BOOL.has(k) ? (/^(yes|sim|true)$/i.test(m[1]) ? 'yes' : 'no') : m[1]) : null; };
D['tm-bcd'] = {
  async det() { const o = await bcd(); if (o === null) return { disponivel: false, motivo: 'Não foi possível ler as configurações de inicialização (BCD).' }; return { ativo: BK.every((k) => bcdRaw(o, k) === null) }; },
  async on(id) { const o = await bcd(), s = {}; for (const k of BK) { const v = bcdRaw(o, k); if (v !== null) s[k] = v; } bkOnce(id, s); for (const k of Object.keys(s)) { const r = await RUN('bcdedit', ['/deletevalue', k]); if (r.code) throw new Error('O bcdedit recusou remover ' + k + '.'); } },
  async off(id) { if (!bkHas(id) || !Object.keys(bkGet(id)).length) throw new Error('Nada para restaurar: nenhum parâmetro de timer foi removido por este app.'); for (const [k, v] of Object.entries(bkGet(id))) await RUN('bcdedit', ['/set', k, v]); bkDel(id); }
};
// ======================= Games (composto, reversível) =======================
const GM = { fortnite: ['FortniteClient-Win64-Shipping.exe', 1], fivem: ['FiveM.exe', 0], roblox: ['RobloxPlayerBeta.exe', 0], valorant: ['VALORANT-Win64-Shipping.exe', 1], cs2: ['cs2.exe', 0], gta5: ['GTA5.exe', 1], minecraft: ['Minecraft.Windows.exe', 0], rocket: ['RocketLeague.exe', 1] };
const IFEO = HL + 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\', UGP = HK + 'Software\\Microsoft\\DirectX\\UserGpuPreferences';
for (const [g, [exe, ac]] of Object.entries(GM)) {
  if (!ac) D['gm-ifeo-' + g] = regT([{ k: IFEO + exe + '\\PerfOptions', n: 'CpuPriorityClass', on: 3 }]);
  D['gm-gpu-' + g] = regT(async () => { const p = bkHas('cfg|path|' + g) ? bkGet('cfg|path|' + g) : null; return p ? [{ k: UGP, n: p, t: 'REG_SZ', on: 'GpuPreference=2;' }] : []; });
  const subs = ['lat-capture', 'lat-gamemode', 'lat-hp'].concat(ac ? [] : ['gm-ifeo-' + g], ['gm-gpu-' + g]);
  D['gm-' + g] = {
    min: 15063, minTxt: 'Windows 10 versão 1703 ou superior',
    async det() { let any = false, all = true; for (const s of subs) { const e = await D[s].det(); if (e.disponivel === false) continue; any = true; if (!e.ativo) all = false; } return any ? { ativo: all } : { disponivel: false, motivo: 'Nenhum ajuste de jogo disponível neste PC.' }; },
    async on() { const done = []; for (const s of subs) { const e = await D[s].det(); if (e.disponivel === false || e.ativo) continue; const r = await run('ativar', s); if (!r.ok) { for (const d of done.reverse()) await run('desativar', d); throw new Error(r.msg || 'Falha em ' + s); } done.push(s); } bkSet('gm|' + g, done); },
    async off() { const rec = bkHas('gm|' + g) ? bkGet('gm|' + g) : []; const list = [...new Set(rec.concat(['gm-gpu-' + g]))]; let n = 0; for (const s of list) { const e = await D[s].det(); if (e.disponivel !== false && e.ativo) { await run('desativar', s); n++; } } if (!n) throw new Error('Estes ajustes já estavam ativos antes do Nexus Optimizer; nada a reverter.'); bkDel('gm|' + g); }
  };
}
async function setGamePath(g, p) {
  if (!GM[g]) return { ok: false, msg: 'Jogo desconhecido.' };
  if (typeof p !== 'string' || !path.isAbsolute(p) || !/\.exe$/i.test(p) || !fs.existsSync(p)) return { ok: false, msg: 'Escolha um arquivo .exe existente.' };
  bkSet('cfg|path|' + g, p); return run('ativar', 'gm-gpu-' + g);
}

for (const k of Object.keys(A)) D[k] = { run: A[k] };
// versão mínima do Windows por ajuste (padrão: Windows 10)
const minOf = (d) => d.min || 10240;

// ---------- API ----------
const ALIAS = { 'win-bgapps': 'lat-bgapps', 'mem-bg': 'lat-bgapps', 'svc-manual': 'lat-services', 'mem-svc': 'lat-services', 'gpu-hags': 'lat-hags', 'gpu-gamemode': 'lat-gamemode', 'gpu-capture': 'lat-capture', 'tm-dyn': 'lat-dyn', 'tm-hpet': 'lat-hpet', 'mem-procs': 'lat-procs', 'tm-check': 'lat-timer', 'gpu-hags-check': 'gm-hags', 'mem-hp': 'lat-hp' };
const canon = (id) => ALIAS[id] || id;
const OKID = /^[a-z0-9-]{2,40}$/;
async function getDef(id) { const c = canon(id); if (D[c]) return D[c]; if (/^su-[0-9a-f]{10}$/.test(c)) { if (!DYN[c]) await startupScan(); return DYN[c] || null; } return null; }
const CONC = 3;
async function estado(ids) {
  const list = (Array.isArray(ids) ? ids : []).filter((i) => typeof i === 'string' && OKID.test(i)), out = [], sys = await sistema(); let k = 0;
  const w = async () => { while (k < list.length) { const id = list[k++], d = await getDef(id);
    if (!d) { out.push({ id, disponivel: false, motivo: 'Ajuste desconhecido nesta versão.' }); continue; }
    if (sys.build < minOf(d)) { out.push({ id, disponivel: false, motivo: 'Requer ' + (d.minTxt || 'Windows 10 ou 11') + '.' }); continue; }
    if (d.run) { out.push({ id, disponivel: true }); continue; }
    try { out.push(Object.assign({ id }, await d.det())); } catch (e) { out.push({ id, disponivel: false, motivo: 'Não foi possível ler o estado.' }); } } };
  await Promise.all(Array.from({ length: CONC }, w)); return out;
}
async function run(a, id0) {
  const id = canon(typeof id0 === 'string' ? id0 : ''), d = OKID.test(id) && (await getDef(id));
  if (!d || !['ativar', 'desativar', 'executar'].includes(a)) return { ok: false, msg: 'Ajuste desconhecido nesta versão do app. Atualize o aplicativo.' };
  if (build() < minOf(d)) return { ok: false, msg: 'Requer ' + (d.minTxt || 'Windows 10 ou 11') + '.' };
  if (!(await isAdmin())) return { ok: false, msg: 'Execute o Nexus Optimizer como administrador.' };
  try {
    if (d.run) { const r = await d.run(); return { ok: r.ok !== false, msg: r.msg, detalhes: r.detalhes }; }
    const e0 = await d.det(); if (e0.disponivel === false) return { ok: false, msg: e0.motivo || 'Indisponível neste computador.', estado: e0 };
    const alvo = a === 'ativar';
    if (alvo === !!e0.ativo) return { ok: true, msg: alvo ? 'Já estava ativo.' : 'Já estava desativado.', estado: e0 };
    if (alvo) { await ponto(); try { await d.on(id); } catch (e) { try { await d.off(id); } catch (x) {} throw e; } } else await d.off(id);
    const e1 = await d.det();
    if (e1.disponivel !== false && !!e1.ativo !== alvo) { if (alvo) { try { await d.off(id); } catch (x) {} } return { ok: false, msg: alvo ? 'O Windows não aceitou a alteração; o ajuste foi desfeito.' : 'O Windows não confirmou a reversão.', estado: await d.det() }; }
    return { ok: true, estado: e1 };
  } catch (e) { return { ok: false, msg: String(e.message || e) }; }
}
async function tw(a, id) {
  const r = await run(a, id), d = (typeof id === 'string' && D[canon(id)]) || null;
  if (!(d && d.run && /^(lat-(vbs|timer|procs)|rd-(checksum|jumbo|diag|loss)|win-programs|sys-drivers|gpu-diag|gm-hags|mem-diag)$/.test(canon(id)))) log(a + ' ' + id + ': ' + (r.ok ? 'OK' : 'FALHA') + (r.msg ? ' - ' + r.msg : ''));
  return r;
}
async function restaurarTudo() {
  await startupScan(); const ids = [...new Set(Object.keys(DB).map((k) => k.split('|')[0]).filter((p) => p !== 'cfg' && p !== 'gm'))];
  ids.sort((x, y) => (x.startsWith('gm-') ? -1 : 0) - (y.startsWith('gm-') ? -1 : 0));
  let ok = 0, falha = []; const L = [];
  for (const id of ids) { const d = await getDef(id); if (!d || d.run) { continue; } const r = await run('desativar', id); if (r.ok) { ok++; L.push('OK  ' + id + (r.msg ? ' (' + r.msg + ')' : '')); for (const k of Object.keys(DB)) if (k.split('|')[0] === id) bkDel(k); } else { falha.push(id); L.push('FALHA  ' + id + ' - ' + r.msg); } }
  if (Object.keys(DB).some((k) => k.startsWith('rd-mtu|'))) { const r = await A['rd-mturestore'](); L.push((r.ok ? 'OK  ' : 'FALHA  ') + 'MTU: ' + r.msg); if (r.ok) ok++; else falha.push('mtu'); }
  log('Restaurar tudo: ' + ok + ' restaurados, ' + falha.length + ' falhas');
  return { ok: falha.length === 0, msg: ok ? ok + ' ajuste(s) restaurado(s)' + (falha.length ? ', ' + falha.length + ' com falha.' : '.') : falha.length ? 'Não foi possível restaurar: ' + falha.join(', ') : 'Não há alterações do Nexus Optimizer para restaurar.', detalhes: L.join('\n') };
}
async function pontoManual() {
  const r = await ps('Checkpoint-Computer -Description "Nexus Optimizer" -RestorePointType MODIFY_SETTINGS -ErrorAction Stop'); PONTO = true;
  log('Ponto de restauração: ' + (r.code ? 'FALHA' : 'OK'));
  return r.code ? { ok: false, msg: 'Não foi possível criar o ponto. Confirme que a Proteção do Sistema está ligada para o disco C: (o Windows também permite só um ponto a cada 24 horas).' } : { ok: true, msg: 'Ponto de restauração criado.' };
}
async function pontoInfo() {
  const r = await ps("Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Where-Object Description -eq 'Nexus Optimizer' | Select-Object -Last 1 -ExpandProperty CreationTime"); const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(r.out.trim());
  return m ? { existe: true, criadoEm: new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString() } : { existe: false };
}
const getLog = () => { try { return fs.readFileSync(LOGF, 'utf8').split('\n').slice(-300).join('\n'); } catch (e) { return ''; } };
module.exports = { init, estado, tw, sistema, startup, restaurarTudo, pontoManual, pontoInfo, getLog, setGamePath, GM, diag, _t: { D, DB: () => DB, setRunner: (f) => { RUN = f; ADM = null; PONTO = true; }, setBuild: (b) => { BUILD = b; }, parse: { frameStats: diag.frameStats } } };
