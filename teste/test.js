const T=require('../tweaks.js');const assert=require('assert');
const REG=new Map(),k=(a,n)=>(a+'|'+n).toLowerCase();
const set=(a,n,type,d)=>REG.set(k(a,n),{type,d});
const ADV=[{Name:'Ethernet',RegistryKeyword:'*EEE',V:'1',Valid:['0','1'],Max:0},{Name:'Ethernet',RegistryKeyword:'*ReceiveBuffers',V:'256',Valid:[],Max:2048},{Name:'Ethernet',RegistryKeyword:'*WakeOnMagicPacket',V:'1',Valid:['0','1'],Max:0},{Name:'Ethernet',RegistryKeyword:'*FlowControl',V:'0',Valid:['0','1','2','3'],Max:0}];
let DNS=[{InterfaceIndex:5,InterfaceAlias:'Ethernet',S:['192.168.0.1']}],RSS='Disabled',POW={ac:1,dc:1},PLAN='381b4222-f694-41f0-9685-ff5bb260df2e',BCD='',HPET='OK',SVC={MapsBroker:2,RetailDemo:3,Fax:2},LOG=[],MTUDB=1500;
const hexv=(n)=>'0x'+n.toString(16).padStart(8,'0');
T._t.setRunner(async(cmd,a)=>{LOG.push(cmd+' '+a.join(' ').slice(0,90));const ok=(o='')=>({code:0,out:o,err:''}),no=()=>({code:1,out:'',err:'x'});
 if(cmd==='net')return ok();
 if(cmd==='reg'){const[act,key,,name,,type,,data]=a;
  if(act==='query'){if(!name)return ok('\r\n'+key+'\r\n'+key+'\\{AAAA-1111}\r\n'+key+'\\{BBBB-2222}\r\n');const v=REG.get(k(key,name));if(!v)return no();return ok('\r\n'+key+'\r\n    '+name+'    '+v.type+'    '+(v.type==='REG_DWORD'?'0x'+Number(v.d).toString(16):v.d)+'\r\n')}
  if(act==='add'){set(key,name,type,type==='REG_DWORD'?Number(data):data);return ok()}
  if(act==='delete'){REG.delete(k(key,name));return ok()}}
 if(cmd==='powercfg'){if(a[0]==='/query')return ok('Possible Setting Index: 0x00000000\nCurrent AC Power Setting Index: '+hexv(POW.ac)+'\nCurrent DC Power Setting Index: '+hexv(POW.dc));
  if(a[0]==='/setacvalueindex'){POW.ac=Number(a[4]);return ok()}if(a[0]==='/setactive'){if(a[1]!=='SCHEME_CURRENT')PLAN=a[1];return ok()}
  if(a[0]==='/getactivescheme')return ok('GUID do Esquema de Energia: '+PLAN+'  (Equilibrado)');if(a[0]==='/list')return ok('GUID: '+PLAN);if(a[0]==='-duplicatescheme')return ok()}
 if(cmd==='sc'){const n=a[1],v=a[3];SVC[n]=v==='demand'?3:v==='disabled'?4:2;set('HKLM\\SYSTEM\\CurrentControlSet\\Services\\'+n,'Start','REG_DWORD',SVC[n]);return ok()}
 if(cmd==='bcdedit'){if(a[0]==='/enum')return ok('identifier {current}\n'+BCD);if(a[0]==='/set'){BCD='disabledynamictick        Yes';return ok()}if(a[0]==='/deletevalue'){BCD='';return ok()}}
 if(cmd==='ping'){const s=Number(a[a.indexOf('-l')+1]);if(a.includes('-f'))return s<=1372?ok('Reply from 1.1.1.1: bytes='+s+' time=9ms TTL=58'):ok('Packet needs to be fragmented but DF set.');return ok('Packets: Sent = 30, Received = 29, Lost = 1 (3% loss),\n    Minimum = 8ms, Maximum = 20ms, Average = 11ms')}
 if(cmd==='ipconfig')return ok('ok');if(cmd==='netsh')return ok('ok');
 if(cmd==='powershell'){const s=a[a.length-1];
  if(/Get-NetAdapterAdvancedProperty/.test(s)){const re=new RegExp(/RegistryKeyword -match '([^']+)'/.exec(s)[1],'i');return ok(JSON.stringify(ADV.filter(x=>re.test(x.RegistryKeyword))))}
  if(/Set-NetAdapterAdvancedProperty/.test(s)){const kw=/-RegistryKeyword '([^']+)'/.exec(s)[1],v=/-RegistryValue (\d+)/.exec(s)[1];ADV.find(x=>x.RegistryKeyword===kw).V=v;return ok()}
  if(/Get-DnsClientServerAddress/.test(s))return ok(JSON.stringify(DNS));
  if(/Set-DnsClientServerAddress/.test(s)){DNS[0].S=/ResetServer/.test(s)?[]:(/\('([^)]*)'\)/.exec(s)[1].split("','"));return ok()}
  if(/Get-NetOffloadGlobalSetting/.test(s))return ok(JSON.stringify({v:RSS}));if(/Set-NetOffloadGlobalSetting/.test(s)){RSS=/ (Enabled|Disabled)/.exec(s)[1];return ok()}
  if(/Get-PnpDevice/.test(s)&&/ConvertTo-Json/.test(s))return ok(JSON.stringify({InstanceId:'ACPI\\PNP0103',Status:HPET}));
  if(/Disable-PnpDevice/.test(s)){HPET='Error';return ok()}if(/Enable-PnpDevice/.test(s)){HPET='OK';return ok()}
  if(/Get-NetIPInterface/.test(s))return ok(JSON.stringify({InterfaceAlias:'Ethernet',NlMtu:MTUDB}));
  if(/Win32_DeviceGuard/.test(s))return ok('2');if(/Get-Process/.test(s))return ok(JSON.stringify([{Name:'chrome',MB:900,CPU:120},{Name:'game',MB:700,CPU:300}]));
  if(/NtQueryTimerResolution/.test(s))return ok('156250 5000 10000');if(/Get-NetRoute/.test(s))return ok('192.168.0.1');if(/Resolve-DnsName/.test(s))return ok();
  return ok()}
 return no()});
(async()=>{T._t.setBuild(22631);T.init('/tmp/hx_test_'+Date.now());
 // registro: captura (valores originais ausentes/existentes)
 set('HKCU\\System\\GameConfigStore','GameDVR_Enabled','REG_DWORD',1);
 let e=(await T.estado(['lat-capture']))[0];assert.equal(e.ativo,false);
 let r=await T.tw('ativar','lat-capture');assert(r.ok,r.msg);assert.equal(REG.get(k('HKCU\\System\\GameConfigStore','GameDVR_Enabled')).d,0);
 r=await T.tw('desativar','lat-capture');assert(r.ok,r.msg);assert.equal(REG.get(k('HKCU\\System\\GameConfigStore','GameDVR_Enabled')).d,1);
 assert(!REG.has(k('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR','AppCaptureEnabled')),'valor ausente deve voltar a ausente');
 // HAGS indisponível e depois disponível
 e=(await T.estado(['lat-hags']))[0];assert.equal(e.disponivel,false);
 set('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers','HwSchMode','REG_DWORD',1);
 r=await T.tw('ativar','lat-hags');assert(r.ok&&r.estado.ativo);r=await T.tw('desativar','lat-hags');assert(r.ok);assert.equal(REG.get(k('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers','HwSchMode')).d,1);
 // Windows 10 antigo bloqueia HAGS
 T._t.setBuild(18363);e=(await T.estado(['lat-hags']))[0];assert.equal(e.disponivel,false);assert(/2004/.test(e.motivo));T._t.setBuild(22631);
 // mouse (REG_SZ)
 set('HKCU\\Control Panel\\Mouse','MouseSpeed','REG_SZ','1');set('HKCU\\Control Panel\\Mouse','MouseThreshold1','REG_SZ','6');set('HKCU\\Control Panel\\Mouse','MouseThreshold2','REG_SZ','10');
 r=await T.tw('ativar','lat-mouse');assert(r.ok,r.msg);assert.equal(REG.get(k('HKCU\\Control Panel\\Mouse','MouseSpeed')).d,'0');r=await T.tw('desativar','lat-mouse');assert(r.ok);assert.equal(REG.get(k('HKCU\\Control Panel\\Mouse','MouseThreshold2')).d,'10');
 // nagle em todas as interfaces
 r=await T.tw('ativar','lat-nagle');assert(r.ok,r.msg);assert.equal([...REG.keys()].filter(x=>x.includes('tcpackfrequency')).length,2);r=await T.tw('desativar','lat-nagle');assert(r.ok);assert.equal([...REG.keys()].filter(x=>x.includes('tcpackfrequency')).length,0);
 // powercfg
 r=await T.tw('ativar','lat-usb');assert(r.ok,r.msg);assert.equal(POW.ac,0);r=await T.tw('desativar','lat-usb');assert(r.ok);assert.equal(POW.ac,1);
 // plano de energia
 r=await T.tw('ativar','lat-hp');assert(r.ok,r.msg);assert.equal(PLAN,'8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c');r=await T.tw('desativar','lat-hp');assert(r.ok,r.msg);assert.equal(PLAN,'381b4222-f694-41f0-9685-ff5bb260df2e');
 // serviços (só os automáticos mudam e voltam)
 for(const n of['MapsBroker','RetailDemo','Fax'])set('HKLM\\SYSTEM\\CurrentControlSet\\Services\\'+n,'Start','REG_DWORD',SVC[n]);
 r=await T.tw('ativar','lat-services');assert(r.ok,r.msg);assert.equal(SVC.MapsBroker,3);assert.equal(SVC.Fax,3);assert.equal(SVC.RetailDemo,3);r=await T.tw('desativar','lat-services');assert(r.ok,r.msg);assert.equal(SVC.MapsBroker,2);assert.equal(SVC.Fax,2);assert.equal(SVC.RetailDemo,3,'RetailDemo já era manual e deve continuar');
 // BCD + HPET
 r=await T.tw('ativar','lat-dyn');assert(r.ok,r.msg);assert(/Yes/.test(BCD));r=await T.tw('desativar','lat-dyn');assert(r.ok);assert.equal(BCD,'');
 r=await T.tw('ativar','lat-hpet');assert(r.ok,r.msg);assert.equal(HPET,'Error');r=await T.tw('desativar','lat-hpet');assert(r.ok);assert.equal(HPET,'OK');
 // adaptador
 r=await T.tw('ativar','rd-eee');assert(r.ok,r.msg);assert.equal(ADV[0].V,'0');r=await T.tw('desativar','rd-eee');assert(r.ok);assert.equal(ADV[0].V,'1');
 r=await T.tw('ativar','rd-rxbuf');assert(r.ok,r.msg);assert.equal(ADV[1].V,'512');r=await T.tw('desativar','rd-rxbuf');assert(r.ok);assert.equal(ADV[1].V,'256');
 r=await T.tw('ativar','rd-flow');assert(r.ok);assert.equal(ADV[3].V,'3');r=await T.tw('desativar','rd-flow');assert(r.ok);
 e=(await T.estado(['rd-green','rd-roam']));assert(e.every(x=>x.disponivel===false),'sem a opção no adaptador => indisponível');
 // DNS e offload
 r=await T.tw('ativar','rd-dns');assert(r.ok,r.msg);assert.equal(DNS[0].S[0],'1.1.1.1');r=await T.tw('desativar','rd-dns');assert(r.ok);assert.equal(DNS[0].S[0],'192.168.0.1');
 r=await T.tw('ativar','rd-rss');assert(r.ok,r.msg);assert.equal(RSS,'Enabled');r=await T.tw('desativar','rd-rss');assert(r.ok);assert.equal(RSS,'Disabled');
 // ações
 for(const id of['rd-dnsflush','rd-arp','rd-renew','rd-resetadp','rd-tcpreset','rd-jumbo','rd-loss','rd-diag','lat-vbs','lat-timer','lat-procs']){r=await T.tw('executar',id);assert(r.ok,id+': '+r.msg);}
 r=await T.tw('executar','rd-mtu');assert(r.ok,r.msg);console.log('MTU:',r.msg);r=await T.tw('executar','rd-mturestore');assert(r.ok);console.log('MTU restore:',r.msg);
 r=await T.tw('executar','lat-timer');console.log(r.detalhes.split('\n').slice(0,6).join(' | '));
 r=await T.tw('ativar','nao-existe');assert(!r.ok);
 console.log('TODOS OS TESTES SIMULADOS PASSARAM');
})().catch(e=>{console.error('FALHOU:',e.message);process.exit(1)});
