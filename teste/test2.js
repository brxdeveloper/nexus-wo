const T=require('../tweaks.js');const assert=require('assert');const fs=require('fs'),os=require('os'),path=require('path');
const REG=new Map(),k=(a,n)=>(a+'|'+n).toLowerCase(),set=(a,n,t,d)=>REG.set(k(a,n),{type:t,d});
let PLAN='381b4222-f694-41f0-9685-ff5bb260df2e',POW={ac:1,dc:1},BCD='useplatformclock        Yes\ndisabledynamictick      Yes\n';
const hexv=n=>'0x'+n.toString(16).padStart(8,'0');
T._t.setRunner(async(cmd,a)=>{const ok=(o='')=>({code:0,out:o,err:''}),no=()=>({code:1,out:'',err:'x'});
 if(cmd==='net')return ok();
 if(cmd==='reg'){const[act,key,,name,,type,,data]=a;
  if(act==='query'){if(!name){if(/\\Run$/.test(key)&&/^HKCU/.test(key))return ok('\r\n'+key+'\r\n    Discord    REG_SZ    "C:\\Discord\\Update.exe" --processStart\r\n    SecurityHealth    REG_SZ    C:\\Windows\\SecurityHealthSystray.exe\r\n');if(/\\Run$/.test(key)&&/^HKLM\\Software\\Microsoft/.test(key))return ok('\r\n'+key+'\r\n    RtkAudUService    REG_SZ    C:\\Realtek\\RtkAudUService64.exe\r\n');return no()}
   const v=REG.get(k(key,name));if(!v)return no();return ok('\r\n'+key+'\r\n    '+name+'    '+v.type+'    '+(v.type==='REG_DWORD'?'0x'+Number(v.d).toString(16):v.d)+'\r\n')}
  if(act==='add'){set(key,name,type,type==='REG_DWORD'?Number(data):data);return ok()}if(act==='delete'){REG.delete(k(key,name));return ok()}}
 if(cmd==='powercfg'){if(a[0]==='/query')return ok('Current AC Power Setting Index: '+hexv(POW.ac)+'\nCurrent DC Power Setting Index: '+hexv(POW.dc));if(a[0]==='/setacvalueindex'){POW.ac=Number(a[4]);return ok()}if(a[0]==='/setactive'){if(a[1]!=='SCHEME_CURRENT')PLAN=a[1];return ok()}if(a[0]==='/getactivescheme')return ok('GUID: '+PLAN+'  (Equilibrado)');if(a[0]==='/list')return ok(PLAN);if(a[0]==='-duplicatescheme')return ok()}
 if(cmd==='bcdedit'){if(a[0]==='/enum')return ok('identifier {current}\n'+BCD);if(a[0]==='/deletevalue'){BCD=BCD.split('\n').filter(l=>!l.startsWith(a[1])).join('\n');return ok()}if(a[0]==='/set'){BCD+=a[1]+'  '+a[2]+'\n';return ok()}}
 if(cmd==='powershell'){const s=a[a.length-1];
  if(/Win32_VideoController/.test(s))return ok(JSON.stringify({cpu:{Name:'Intel i5',NumberOfCores:6,NumberOfLogicalProcessors:12},gpu:[{Name:'NVIDIA GeForce RTX 3060',AdapterCompatibility:'NVIDIA',DriverVersion:'31.0.15.3623',DriverDate:'2023-01-10',CurrentHorizontalResolution:1920,CurrentVerticalResolution:1080,CurrentRefreshRate:144},{Name:'Intel UHD',AdapterCompatibility:'Intel',DriverVersion:'1',DriverDate:'2025-09-01'}],bb:{Manufacturer:'ASUS',Product:'B550',SerialNumber:'abc'},bi:{SMBIOSBIOSVersion:'2803'},mem:[{Capacity:17179869184,Speed:3200,ConfiguredClockSpeed:2133,SMBIOSMemoryType:26}],disk:[{FriendlyName:'Samsung',MediaType:'SSD',BusType:'NVMe',Size:512e9}],os:{Caption:'Windows 11 Pro',BuildNumber:'22631'},dv:'23H2',uuid:'u-1'}));
  if(/Get-Process/.test(s))return ok(JSON.stringify([{Name:'chrome',MB:900},{Name:'game',MB:700}]));
  if(/Uninstall/.test(s))return ok(JSON.stringify([{DisplayName:'McAfee LiveSafe',MB:300},{DisplayName:'7-Zip',MB:5}]));
  if(/Get-AppxPackage/.test(s))return ok('Microsoft.BingNews\nMicrosoft.WindowsStore\nMicrosoft.ZuneMusic');
  return ok()}
 return no()});
(async()=>{T._t.setBuild(22631);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nx_'));T.init(dir);
 // alias compartilha o backup (win-bgapps == lat-bgapps)
 let r=await T.tw('ativar','win-bgapps');assert(r.ok,r.msg);r=await T.tw('desativar','lat-bgapps');assert(r.ok,r.msg);
 // valores ausentes voltam a ausentes
 r=await T.tw('ativar','win-tips');assert(r.ok,r.msg);assert(REG.has(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager','SoftLandingEnabled')));r=await T.tw('desativar','win-tips');assert(r.ok);assert(!REG.has(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager','SoftLandingEnabled')));
 // não sobrescreve o backup original ao reaplicar
 set('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize','EnableTransparency','REG_DWORD',1);
 await T.tw('ativar','win-transp');const bk1=JSON.stringify(T._t.DB());await T.tw('desativar','win-transp');await T.tw('ativar','win-transp');assert.equal(REG.get(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize','EnableTransparency')).d,0);
 await T.tw('desativar','win-transp');assert.equal(REG.get(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize','EnableTransparency')).d,1);
 // limpeza de temporários (diretório real, só arquivos antigos)
 const tmp=path.join(dir,'Temp');fs.mkdirSync(tmp);process.env.TEMP=tmp;process.env.WINDIR=path.join(dir,'Win');
 fs.writeFileSync(path.join(tmp,'velho.tmp'),'x'.repeat(2048));fs.utimesSync(path.join(tmp,'velho.tmp'),new Date(Date.now()-3*864e5),new Date(Date.now()-3*864e5));fs.writeFileSync(path.join(tmp,'novo.tmp'),'y');
 r=await T.tw('executar','win-clean-temp');assert(r.ok);assert(!fs.existsSync(path.join(tmp,'velho.tmp')));assert(fs.existsSync(path.join(tmp,'novo.tmp')),'arquivo recente deve ficar');
 // inicialização: lista, omite segurança, desativa e restaura
 const su=await T.startup();assert.equal(su.omitidos,1);assert.equal(su.itens.length,2);const dc=su.itens.find(x=>x.nome==='Discord'),rt=su.itens.find(x=>x.nome.startsWith('Rtk'));assert(rt.dev&&!dc.dev);assert.equal(dc.ativo,false);
 r=await T.tw('ativar',dc.id);assert(r.ok,r.msg);assert.equal(REG.get(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run','Discord')).d,'030000000000000000000000');
 assert.equal((await T.startup()).itens.find(x=>x.nome==='Discord').ativo,true);r=await T.tw('desativar',dc.id);assert(r.ok,r.msg);assert(!REG.has(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run','Discord')));
 r=await T.tw('ativar','su-0000000000');assert(!r.ok);r=await T.tw('ativar','../../etc');assert(!r.ok);
 // BCD: remove parâmetros forçados e restaura
 let e=(await T.estado(['tm-bcd']))[0];assert.equal(e.ativo,false);r=await T.tw('ativar','tm-bcd');assert(r.ok,r.msg);assert(!/useplatformclock/.test(BCD));r=await T.tw('desativar','tm-bcd');assert(r.ok,r.msg);assert(/useplatformclock\s+yes/i.test(BCD)&&/disabledynamictick/.test(BCD));
 // games composto: sem anti-cheat usa IFEO; caminho do .exe define GPU de alto desempenho
 const exe=path.join(dir,'cs2.exe');fs.writeFileSync(exe,'x');
 r=await T.tw('ativar','gm-cs2');assert(r.ok,r.msg);assert.equal(REG.get(k('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\cs2.exe\\PerfOptions','CpuPriorityClass')).d,3);assert.equal(PLAN,'8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c');
 r=await T.setGamePath('cs2',exe);assert(r.ok,r.msg);assert.equal(REG.get(k('HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences',exe)).d,'GpuPreference=2;');
 r=await T.setGamePath('cs2','C:\\x\\arquivo.txt');assert(!r.ok);
 r=await T.tw('desativar','gm-cs2');assert(r.ok,r.msg);assert(!REG.has(k('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\cs2.exe\\PerfOptions','CpuPriorityClass')));assert(!REG.has(k('HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences',exe)));assert.equal(PLAN,'381b4222-f694-41f0-9685-ff5bb260df2e');
 r=await T.tw('ativar','gm-valorant');assert(r.ok,r.msg);assert(!REG.has(k('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\VALORANT-Win64-Shipping.exe\\PerfOptions','CpuPriorityClass')),'anti-cheat: sem IFEO');await T.tw('desativar','gm-valorant');
 // restaurar tudo
 await T.tw('ativar','win-transp');await T.tw('ativar','lat-capture');await T.tw('ativar','tm-bcd');
 r=await T.restaurarTudo();assert(r.ok,r.msg+' '+r.detalhes);assert.equal(REG.get(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize','EnableTransparency')).d,1);assert(/useplatformclock/.test(BCD));assert.equal(Object.keys(T._t.DB()).filter(x=>!x.startsWith('cfg|')).length,0,'sem backups sobrando');
 // diagnósticos (somente leitura)
 for(const id of['gpu-diag','mem-diag','win-programs','gm-hags']){r=await T.tw('executar',id);assert(r.ok,id+' '+r.msg);}
 r=await T.tw('executar','gpu-diag');assert(/NVIDIA 536\.23/.test(r.detalhes),'conversão da versão NVIDIA: '+r.detalhes.slice(0,200));assert(/Mais de uma GPU/.test(r.detalhes));
 r=await T.tw('executar','mem-diag');assert(/XMP|EXPO/.test(r.detalhes)&&/apenas um pente/.test(r.detalhes));
 r=await T.tw('executar','win-programs');assert(/McAfee/.test(r.detalhes)&&/BingNews/.test(r.detalhes)&&!/WindowsStore/.test(r.detalhes));
 // log gravado
 assert(/ativar gm-cs2: OK/.test(T.getLog()));
 // estatística de quadros (CSV PresentMon v1 e v2)
 const csv1='Application,msBetweenPresents\n'+Array.from({length:200},(_,i)=>'g.exe,'+(i===50?40:10)).join('\n'),st=T._t.parse.frameStats(csv1);assert(st&&Math.abs(st.fpsAvg-99.4)<1&&st.fps1Low<60&&st.ftP99>=10);
 assert.equal(T._t.parse.frameStats('A,FrameTime\n1,2'),null);assert.equal(T._t.parse.frameStats('A,Outra\n'+'1,2\n'.repeat(30)),null);
 console.log('TESTES 2 (novo motor): todos passaram');
})().catch(e=>{console.error('FALHOU:',e.stack.split('\n').slice(0,3).join(' | '));process.exit(1)});
