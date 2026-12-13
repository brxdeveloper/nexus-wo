'use strict';
// Diagnóstico, métricas e testes de desempenho do Nexus Optimizer (somente leitura do sistema).
const { spawn } = require('child_process');
const os = require('os'), fs = require('fs'), path = require('path'), crypto = require('crypto');
let RUN = null, PS = null, DIR = null;
const bind = (run, ps) => { RUN = run; PS = ps; };
const init = (dir) => { DIR = dir; };
const jarr = (s) => { s = String(s).trim(); if (!s) return []; try { const j = JSON.parse(s); return Array.isArray(j) ? j : [j]; } catch (e) { return []; } };
const arr = (x) => (x === undefined || x === null ? [] : [].concat(x));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DDR = { 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 34: 'DDR5' };

async function info() {
  const r = await PS("$ErrorActionPreference='SilentlyContinue';" +
    "$cpu=Get-CimInstance Win32_Processor|Select-Object -First 1 Name,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed;" +
    "$gpu=@(Get-CimInstance Win32_VideoController|Select-Object Name,AdapterCompatibility,DriverVersion,@{n='DriverDate';e={if($_.DriverDate){$_.DriverDate.ToString('yyyy-MM-dd')}}},CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate);" +
    "$bb=Get-CimInstance Win32_BaseBoard|Select-Object Manufacturer,Product,SerialNumber;$bi=Get-CimInstance Win32_BIOS|Select-Object SMBIOSBIOSVersion;" +
    "$mem=@(Get-CimInstance Win32_PhysicalMemory|Select-Object Capacity,Speed,ConfiguredClockSpeed,SMBIOSMemoryType);" +
    "$disk=@(Get-PhysicalDisk|Select-Object FriendlyName,MediaType,BusType,Size);" +
    "$os=Get-CimInstance Win32_OperatingSystem|Select-Object Caption,BuildNumber;$dv=(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion').DisplayVersion;" +
    "$uuid=(Get-CimInstance Win32_ComputerSystemProduct).UUID;" +
    "[pscustomobject]@{cpu=$cpu;gpu=$gpu;bb=$bb;bi=$bi;mem=$mem;disk=$disk;os=$os;dv=$dv;uuid=$uuid}|ConvertTo-Json -Depth 4 -Compress");
  let j = {}; try { j = JSON.parse(r.out.trim() || '{}'); } catch (e) {}
  const pw = await RUN('powercfg', ['/getactivescheme']); const plano = (/\(([^)]+)\)\s*$/m.exec(pw.out.trim()) || [])[1] || '—';
  const mem = arr(j.mem), tot = mem.reduce((a, m) => a + Number(m.Capacity || 0), 0), m0 = mem[0] || {};
  const conf = Number(m0.ConfiguredClockSpeed) || Number(m0.Speed) || 0;
  const ser = String((j.bb || {}).SerialNumber || '').trim(), fraco = !ser || /^(none|default string|to be filled|0+|n\/a)/i.test(ser);
  const gpus = arr(j.gpu).map((g) => ({ nome: g.Name, fab: g.AdapterCompatibility, driver: g.DriverVersion, data: g.DriverDate, res: g.CurrentHorizontalResolution ? g.CurrentHorizontalResolution + 'x' + g.CurrentVerticalResolution + ' @ ' + g.CurrentRefreshRate + ' Hz' : '' }));
  const discos = arr(j.disk).map((d) => (String(d.BusType) === 'NVMe' ? 'NVMe SSD' : d.MediaType === 'SSD' ? 'SSD' : d.MediaType === 'HDD' ? 'HD' : 'Disco') + ' ' + Math.round(Number(d.Size) / 1e9) + ' GB (' + d.FriendlyName + ')');
  return {
    placa: (j.bb || {}).Manufacturer || '—', placaModelo: (j.bb || {}).Product || '', bios: (j.bi || {}).SMBIOSBIOSVersion || '—',
    cpu: (j.cpu || {}).Name ? String(j.cpu.Name).trim() : '—', nucleos: j.cpu ? j.cpu.NumberOfCores + ' núcleos / ' + j.cpu.NumberOfLogicalProcessors + ' threads' : '—',
    gpus: gpus.map((g) => g.nome), gpuDetalhes: gpus,
    ram: tot ? Math.round(tot / 2 ** 30) + ' GB (' + mem.length + (mem.length === 1 ? ' pente) ' : ' pentes) ') + (DDR[m0.SMBIOSMemoryType] || 'DDR') + (conf ? ' a ' + conf + ' MT/s' : '') : '—',
    ramMod: mem.map((m) => ({ gb: Math.round(Number(m.Capacity) / 2 ** 30), nominal: Number(m.Speed) || 0, atual: Number(m.ConfiguredClockSpeed) || 0 })),
    discos, os: ((j.os || {}).Caption || 'Windows') + ' ' + (j.dv || '') + ' (build ' + ((j.os || {}).BuildNumber || '?') + ')', plano,
    hwid: crypto.createHash('sha256').update(String(j.uuid || '') + '|' + ser).digest('hex').slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1-'), hwidFraco: fraco
  };
}

// ---- métricas ao vivo ----
let prev = null;
function cpuPct() {
  const c = os.cpus(); let idle = 0, tot = 0; for (const x of c) { for (const k in x.times) tot += x.times[k]; idle += x.times.idle; }
  const r = prev ? (1 - (idle - prev.idle) / Math.max(1, tot - prev.tot)) * 100 : null; prev = { idle, tot }; return r;
}
let gp = null, gv = null, gvt = 0;
function gpuStart() {
  if (gp) return;
  try {
    gp = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', "while($true){try{$v=(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop|Where-Object Name -like '*engtype_3D*'|Measure-Object UtilizationPercentage -Sum).Sum;if($v -eq $null){$v=0};[Console]::Out.WriteLine([int]$v)}catch{[Console]::Out.WriteLine('x')};Start-Sleep -Milliseconds 900}"], { windowsHide: true });
    gp.stdout.on('data', (d) => { const l = String(d).trim().split(/\r?\n/).pop(); gv = /^\d+$/.test(l) ? Math.min(100, Number(l)) : null; gvt = Date.now(); });
    gp.on('exit', () => { gp = null; }); gp.on('error', () => { gp = null; });
  } catch (e) { gp = null; }
}
const gpuNow = () => { gpuStart(); return Date.now() - gvt < 5000 ? gv : null; };
const stop = () => { try { if (gp) gp.kill(); } catch (e) {} };
const up = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'min' : m + 'min'; };
function metricas() { const c = cpuPct(); return { cpu: c === null ? 0 : c, ram: (1 - os.freemem() / os.totalmem()) * 100, gpu: gpuNow(), uptime: up(os.uptime()) }; }

// ---- testes de desempenho ----
function frameStats(csv) {
  const lines = String(csv).split(/\r?\n/).filter(Boolean); if (lines.length < 3) return null;
  const h = lines[0].split(',').map((s) => s.trim().replace(/^"|"$/g, '')), ix = h.findIndex((x) => /^(msBetweenPresents|FrameTime)$/i.test(x)); if (ix < 0) return null;
  const ms = []; for (let i = 1; i < lines.length; i++) { const v = parseFloat(lines[i].split(',')[ix]); if (isFinite(v) && v > 0) ms.push(v); }
  if (ms.length < 10) return null;
  const avg = ms.reduce((a, b) => a + b, 0) / ms.length, s = [...ms].sort((a, b) => b - a), k = Math.max(1, Math.ceil(ms.length * 0.01)), w = s.slice(0, k).reduce((a, b) => a + b, 0) / k;
  return { frames: ms.length, fpsAvg: 1000 / avg, fps1Low: 1000 / w, ftAvg: avg, ftP99: s[Math.max(0, Math.floor(ms.length * 0.01) - 1)] };
}
const pmPath = () => [path.join(DIR || '.', 'tools', 'PresentMon.exe'), path.join(process.resourcesPath || '.', 'tools', 'PresentMon.exe'), path.join(__dirname, 'tools', 'PresentMon.exe')].find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } }) || null;
const pmRun = (exe, args, ms) => new Promise((res) => { let done = false; const p = spawn(exe, args, { windowsHide: true }); const t = setTimeout(() => { try { p.kill(); } catch (e) {} }, ms); const fin = (c) => { if (!done) { done = true; clearTimeout(t); res(c); } }; p.on('exit', fin); p.on('error', () => fin(-1)); });
async function presentMon(exe, proc, secs) {
  const csv = path.join(os.tmpdir(), 'nexus_pm_' + Date.now() + '.csv');
  const v2 = ['--process_name', proc, '--output_file', csv, '--timed', String(secs), '--terminate_after_timed', '--stop_existing_session'];
  const v1 = v2.map((a) => (a.startsWith('--') ? a.slice(1) : a));
  let code = await pmRun(exe, v2, (secs + 25) * 1000);
  if (code !== 0 && !fs.existsSync(csv)) code = await pmRun(exe, v1, (secs + 25) * 1000);
  let st = null; try { st = frameStats(fs.readFileSync(csv, 'utf8')); } catch (e) {} try { fs.unlinkSync(csv); } catch (e) {}
  return st;
}
const PF = () => path.join(DIR, 'perf.json');
const perfList = () => { try { return JSON.parse(fs.readFileSync(PF(), 'utf8')); } catch (e) { return []; } };
const perfClear = () => { try { fs.writeFileSync(PF(), '[]'); } catch (e) {} return true; };
const perfInfo = () => ({ presentmon: !!pmPath(), pasta: path.join(DIR || '', 'tools') });
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
async function perfRun(o) {
  const label = o && o.label === 'depois' ? 'depois' : 'antes', secs = Math.max(10, Math.min(120, parseInt(o && o.secs, 10) || 30));
  const proc = o && o.proc && /^[A-Za-z0-9_. -]{1,64}\.exe$/i.test(String(o.proc).trim()) ? String(o.proc).trim() : '';
  if (o && o.proc && !proc) return { ok: false, msg: 'Nome de processo inválido. Use algo como cs2.exe.' };
  const exe = proc ? pmPath() : null; cpuPct();
  const pm = exe ? presentMon(exe, proc, secs) : Promise.resolve(null);
  const cpu = [], ram = [], gpu = [];
  for (let i = 0; i < secs; i++) { await sleep(1000); const c = cpuPct(); if (c !== null) cpu.push(c); ram.push((1 - os.freemem() / os.totalmem()) * 100); const g = gpuNow(); if (g !== null) gpu.push(g); }
  const fps = await pm;
  const st = (a) => (a.length ? { avg: avg(a), max: Math.max(...a) } : null);
  const run = { id: Date.now(), label, ts: new Date().toISOString(), proc, secs, cpu: st(cpu), gpu: st(gpu), ram: st(ram), fps: fps || null, semFps: proc ? (exe ? 'Nenhum quadro capturado: confira se o jogo estava aberto e renderizando e se o nome do processo está correto.' : 'PresentMon não encontrado.') : 'Informe o processo do jogo para medir FPS.' };
  const l = perfList(); l.unshift(run); try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(PF(), JSON.stringify(l.slice(0, 40))); } catch (e) {}
  return { ok: true, run };
}
module.exports = { bind, init, info, metricas, stop, perfRun, perfList, perfClear, perfInfo, frameStats, up, cpuPct };
