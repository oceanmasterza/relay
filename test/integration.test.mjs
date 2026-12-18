import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import tls from 'node:tls';
import https from 'node:https';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createApp } from '../src/server.mjs';
import { fixture,until } from './fixture.mjs';
import { safeName } from '../src/validation.mjs';

async function setup(t,fixtureOptions={},options={}){
  const f=await fixture(fixtureOptions);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'relay-test-'));
  const config={dataDir:dir,port:0,engineOptions:{allowPrivateDcc:true,retryDelay:50,requestTimeout:2000,botCooldown:0,...options}};
  let app=await createApp(config);
  const api=async(route,method='GET',value,headers={})=>{const r=await fetch(app.url+'/api/v1'+route,{method,headers:{Authorization:'Bearer '+app.store.key,'Content-Type':'application/json',...headers},...(value?{body:JSON.stringify(value)}:{})});const data=await r.json();return {status:r.status,data};};
  const network=(await api('/networks','POST',{name:'Fixture',host:'127.0.0.1',port:f.port,nick:'RelayTest',channels:['#fixtures'],tls:false,...(fixtureOptions.sasl?{username:'fixture',password:'test-password'}:{})})).data;
  const queue=(extra={},headers={})=>api('/jobs','POST',{networkId:network.id,bot:'FixtureBot',pack:1,...extra},headers);
  const wait=async(id,state)=>until(()=>{const j=app.store.job(id);if(j.state==='failed'&&state!=='failed')throw Error(JSON.stringify(j));return j.state===state&&j;});
  t.after(async()=>{await app.close();await f.close();fs.rmSync(dir,{recursive:true,force:true});});
  return {f,dir,api,queue,wait,get app(){return app;},async restart(){await app.close();app=await createApp(config);}};
}
test('configured download root survives resume and later default changes',async t=>{
 const x=await setup(t,{delay:15});const root=path.join(x.dir,'shared-staging');x.app.store.downloadDir=root;fs.mkdirSync(root);
 const {data:j}=await x.queue();await until(()=>x.app.store.job(j.id).bytes>0);await x.api('/jobs/'+j.id+'/pause','POST',{});
 const offset=x.app.store.job(j.id).bytes;fs.writeFileSync(path.join(x.dir,'download-settings.json'),JSON.stringify({directory:path.join(x.dir,'next-default')}));await x.restart();
 await x.api('/jobs/'+j.id+'/resume','POST',{});const done=await x.wait(j.id,'completed');assert.equal(done.lastResumeOffset,offset);assert.equal(path.dirname(done.path),path.join(root,j.id));assert.deepEqual(fs.readFileSync(done.path),x.f.payload);
 const {data:next}=await x.queue({pack:2});const nextDone=await x.wait(next.id,'completed');assert.equal(path.dirname(nextDone.path),path.join(x.dir,'next-default',next.id));
});

test('API queues real local IRC/DCC transfer, reports progress, hashes and serves exact bytes',async t=>{
  const x=await setup(t);const observed=[];x.app.engine.on('job',j=>observed.push({state:j.state,bytes:j.bytes}));
  const {data:j,status}=await x.queue();assert.equal(status,202);const done=await x.wait(j.id,'completed');
  assert.deepEqual(fs.readFileSync(done.path),x.f.payload);assert.equal(done.sha256,crypto.createHash('sha256').update(x.f.payload).digest('hex'));
  assert(observed.some(e=>e.state==='downloading'&&e.bytes>0&&e.bytes<done.size));
  const res=await fetch(x.app.url+`/api/v1/jobs/${j.id}/file`,{headers:{Authorization:'Bearer '+x.app.store.key}});assert.deepEqual(Buffer.from(await res.arrayBuffer()),x.f.payload);
});
test('clean short transfer retries using DCC RESUME and restores exact contents',async t=>{
  const x=await setup(t,{interruptOnce:true});const {data:j}=await x.queue();const done=await x.wait(j.id,'completed');
  assert.equal(done.attempts,2);assert(x.f.resumes.includes(x.f.payload.length/2));assert.deepEqual(fs.readFileSync(done.path),x.f.payload);
});
test('pause retains partial bytes and restart plus resume uses stored state',async t=>{
  const x=await setup(t,{delay:10});const {data:j}=await x.queue();
  await until(()=>x.app.store.job(j.id).bytes>0);const paused=await x.api(`/jobs/${j.id}/pause`,'POST',{});assert.equal(paused.data.state,'paused');
  const size=fs.statSync(path.join(x.dir,'downloads',j.id,'payload.part')).size;assert(size>0&&size<x.f.payload.length);
  await x.restart();assert.equal(x.app.store.job(j.id).state,'paused');await x.api(`/jobs/${j.id}/resume`,'POST',{});
  const done=await x.wait(j.id,'completed');assert(x.f.resumes.includes(size));assert.deepEqual(fs.readFileSync(done.path),x.f.payload);
  assert.equal(done.lastResumeOffset,size);assert.equal(done.resumeCount,1);assert(done.resumeAcceptedAt);
});
test('active transfer survives application shutdown/restart without losing partial',async t=>{
  const x=await setup(t,{delay:10});const {data:j}=await x.queue();await until(()=>x.app.store.job(j.id).bytes>0);
  await x.restart();const done=await x.wait(j.id,'completed');assert(x.f.resumes.some(n=>n>0));assert.deepEqual(fs.readFileSync(done.path),x.f.payload);
});
test('same-bot packs are serialized and higher queued priority runs first',async t=>{
  const x=await setup(t,{delay:5});const a=(await x.queue()).data;const b=(await x.queue({pack:2})).data;const c=(await x.queue({pack:3,priority:10})).data;
  await x.wait(a.id,'completed');await x.wait(c.id,'completed');await x.wait(b.id,'completed');assert.deepEqual(x.f.requests,[1,3,2]);
});
test('idempotent requests, conflicting keys and invalid input are handled',async t=>{
  const x=await setup(t);const headers={'Idempotency-Key':'fixture-job'};const a=await x.queue({},headers);const b=await x.queue({},headers);assert.equal(a.data.id,b.data.id);
  assert.equal((await x.queue({pack:2},headers)).status,409);assert.equal((await x.queue({pack:-1})).status,400);
  const denied=await fetch(x.app.url+'/api/v1/jobs');assert.equal(denied.status,401);
  const cross=await fetch(x.app.url+'/api/v1/jobs',{headers:{Authorization:'Bearer '+x.app.store.key,Origin:'https://other.example'}});assert.equal(cross.status,403);
  assert.equal((await x.api('/networks')).data[0].password,undefined);
});
test('unexpected filename is rejected before any data connection',async t=>{
  const x=await setup(t);const {data:j}=await x.queue({filename:'wanted.pdf'});const failed=await x.wait(j.id,'failed');assert.match(failed.error,/filename/);assert.equal(x.f.connections,0);
});
test('late offer for an earlier failed request is ignored while the expected file completes',async t=>{
 const x=await setup(t,{staleFilename:'previous.pdf'}),network=x.app.store.networks()[0];x.app.store.saveJob({id:crypto.randomUUID(),networkId:network.id,bot:'FixtureBot',state:'failed',expectedFilename:'previous.pdf'});
 const {data:j}=await x.queue({filename:'fixture.bin'});const done=await x.wait(j.id,'completed');assert.equal(done.ignoredLateOffers,1);assert.equal(x.f.connections,1);assert.deepEqual(fs.readFileSync(done.path),x.f.payload);
});
test('explicit network connection joins channels without queueing a download',async t=>{
 const x=await setup(t),n=x.app.store.networks()[0];const result=await x.api(`/networks/${n.id}/connect`,'POST',{});assert.equal(result.status,200);assert.equal(result.data.status,'connected');assert.equal(x.f.requests.length,0);
});
test('configured secondary nickname handles a primary nickname collision',async t=>{
 const x=await setup(t,{nickTaken:true}),n=x.app.store.networks()[0];x.app.store.saveNetwork({...n,secondaryNick:'RelaySecondary'});const result=await x.api(`/networks/${n.id}/connect`,'POST',{});assert.equal(result.status,200);assert.equal(x.app.engine.sessions.get(n.id).client.user.nick,'RelaySecondary');
});
test('auto-connect persists across restart and connects without a download',async t=>{
 const x=await setup(t),n=x.app.store.networks()[0];assert.equal((await x.api('/networks/'+n.id,'PUT',{autoConnect:true})).status,200);await until(()=>x.app.engine.networkStatus()[0].status==='connected');await x.restart();await until(()=>x.app.engine.networkStatus()[0].status==='connected');assert.equal(x.f.requests.length,0);assert.equal((await x.api('/networks/'+n.id,'PUT',{autoConnect:'yes'})).status,400);
});
test('channel removal is visible and blocks further automatic requests',async t=>{
 const x=await setup(t,{kickDelay:30,queueDelay:200});const first=(await x.queue()).data;const failed=await x.wait(first.id,'failed');assert.match(failed.error,/Removed from required channel/);assert.equal(failed.attempts,1);assert.equal(x.app.engine.networkStatus()[0].status,'error');const second=(await x.queue({pack:2})).data;assert.match((await x.wait(second.id,'failed')).error,/Removed from required channel/);assert.equal(x.f.requests.length,1);
});
test('network profiles edit independently, preserve blank passwords and protect saved Windows credentials',async t=>{
 const x=await setup(t),n=x.app.store.networks()[0],password='Pässword-🔑-fixture-123';
 const edited=await x.api('/networks/'+n.id,'PUT',{name:'Personal profile',username:'personal-account',password,secondaryNick:'PersonalBackup'});assert.equal(edited.status,200);assert.equal(edited.data.id,n.id);assert.equal(edited.data.hasPassword,true);assert(!JSON.stringify(edited.data).includes(password));
 const saved=x.app.store.db.prepare('SELECT value FROM networks WHERE id=?').get(n.id).value;if(process.platform==='win32'){assert(!saved.includes(password));assert(JSON.parse(saved).passwordProtected);assert.equal(JSON.parse(saved).password,undefined);}
 await x.restart();assert.equal(x.app.store.network(n.id).password,password);
 await x.api('/networks/'+n.id,'PUT',{password:'',channels:['#different']});assert.equal(x.app.store.network(n.id).password,password);
 const other=await x.api('/networks','POST',{name:'Other account',host:'127.0.0.1',port:x.f.port,tls:false,nick:'OtherReader',username:'other-account',password:'separate-password'});assert.equal(other.status,201);assert.notEqual(other.data.id,n.id);assert.equal(x.app.store.network(n.id).username,'personal-account');
 assert.equal((await x.api('/networks/'+n.id,'PUT',{clearPassword:true})).status,200);assert.equal(x.app.store.network(n.id).password,'');assert.equal(x.app.store.network(other.data.id).password,'separate-password');assert(!JSON.stringify((await x.api('/networks')).data).includes('separate-password'));
});
test('editing connection credentials is blocked while jobs are active and allowed after pause',async t=>{
 const x=await setup(t,{delay:20}),n=x.app.store.networks()[0],j=(await x.queue()).data;await until(()=>x.app.store.job(j.id).bytes>0);assert.equal((await x.api('/networks/'+n.id,'PUT',{nick:'ChangedReader'})).status,409);await x.api('/jobs/'+j.id+'/pause','POST',{});assert.equal((await x.api('/networks/'+n.id,'PUT',{nick:'ChangedReader'})).status,200);assert.equal(x.app.store.job(j.id).state,'paused');
});
test('Windows HTTPS LAN access verifies its certificate, requires authentication and persists independently of localhost',async t=>{
 if(process.platform!=='win32')return t.skip('Windows certificate generation');const x=await setup(t),host=x.app.lan.addresses()[0]?.address;if(!host)return t.skip('No private LAN interface');
 const temporary=net.createServer();await new Promise(r=>temporary.listen(0,host,r));const port=temporary.address().port;await new Promise(r=>temporary.close(r));
 assert.equal((await x.api('/lan/settings','PUT',{enabled:true,host:'8.8.8.8',port})).status,400);
 const configured=await x.api('/lan/settings','PUT',{enabled:true,host,port});assert.equal(configured.status,200,JSON.stringify(configured.data));assert(configured.data.certificateFingerprint);const certificate=x.app.lan.certificate();
 const request=(route,headers={},method='GET',body=null)=>new Promise((resolve,reject)=>{const r=https.request({host,port,servername:'',path:'/api/v1'+route,method,ca:new crypto.X509Certificate(certificate).toString(),rejectUnauthorized:true,headers:{...headers,...(body?{'Content-Type':'application/json'}:{})}},res=>{let text='';res.on('data',b=>text+=b);res.on('end',()=>resolve({status:res.statusCode,text}));});r.on('error',reject);r.end(body&&JSON.stringify(body));});
 const auth={Authorization:'Bearer '+x.app.store.key};assert.equal((await request('/status')).status,401);assert.equal((await request('/status',auth)).status,200);assert.equal((await request('/status',{...auth,Origin:'https://evil.example'})).status,403);assert.equal((await request('/status',{...auth,Host:'evil.example:'+port})).status,403);assert.equal((await request('/lan/settings',auth,'PUT',{enabled:false})).status,403);
 const status=await request('/lan',auth);assert(!status.text.includes('passwordProtected'));assert(!status.text.includes('certificateId'));
 await x.restart();assert.equal((await request('/status',auth)).status,200);assert.deepEqual(x.app.lan.certificate(),certificate);assert.equal((await x.api('/lan/settings','PUT',{enabled:false})).status,200);assert.equal((await x.api('/status')).status,200);
});
test('network passwords require TLS on remote IRC hosts',async t=>{const x=await setup(t);assert.equal((await x.api('/networks','POST',{name:'Unsafe',host:'irc.example.org',nick:'Reader',tls:false,password:'do-not-send'})).status,400);});
test('hash mismatch retains file and never reports completed',async t=>{
  const x=await setup(t);const {data:j}=await x.queue({sha256:'0'.repeat(64)});const failed=await x.wait(j.id,'failed');assert.match(failed.error,/SHA-256/);assert.equal(fs.statSync(path.join(x.dir,'downloads',j.id,'payload.part')).size,x.f.payload.length);
});
test('generic date-like filenames do not imply a checksum; explicit CRC checking is honored',async t=>{
  const x=await setup(t,{filename:'Magazine [20261216].pdf'});
  const first=(await x.queue()).data;await x.wait(first.id,'completed');
  const second=(await x.queue({pack:2,verifyFilenameCrc:true})).data;
  assert.match((await x.wait(second.id,'failed')).error,/CRC32 mismatch/);
});
test('cancel preserves partial and does not start next attempt',async t=>{
  const x=await setup(t,{delay:10});const {data:j}=await x.queue();await until(()=>x.app.store.job(j.id).bytes>0);
  await x.api(`/jobs/${j.id}/cancel`,'POST',{});await new Promise(r=>setTimeout(r,300));assert.equal(x.app.store.job(j.id).state,'cancelled');assert.equal(x.f.requests.length,1);assert(fs.statSync(path.join(x.dir,'downloads',j.id,'payload.part')).size>0);
});
test('private DCC destinations are denied by default',async t=>{
  const x=await setup(t,{}, {allowPrivateDcc:false});const {data:j}=await x.queue();assert.match((await x.wait(j.id,'failed')).error,/private or reserved/);assert.equal(x.f.connections,0);
});
test('Windows output names contain no reserved characters or device basename',()=>{
  for(const input of ['../file.pdf','a:b?.pdf','CON','NUL.pdf','LPT1.txt','test. ']){const safe=safeName(input);assert(!/[<>:"/\\|?*]/.test(safe));assert(!/[. ]$/.test(safe));assert(!/^(CON|NUL|LPT1)(\.|$)/i.test(safe));}
});

test('authenticated SSE reports a snapshot and job completion',async t=>{
  const x=await setup(t);const abort=new AbortController();
  const stream=await fetch(x.app.url+'/api/v1/events',{headers:{Authorization:'Bearer '+x.app.store.key},signal:abort.signal});
  const reader=stream.body.getReader();let text=new TextDecoder().decode((await reader.read()).value);assert.match(text,/event: snapshot/);
  const {data:j}=await x.queue();
  while(!text.includes('"completed"')){const chunk=await reader.read();if(chunk.done)break;text+=new TextDecoder().decode(chunk.value);}
  assert(text.includes(j.id));assert.match(text,/event: job/);assert.match(text,/"completed"/);abort.abort();
});

test('forced process termination recovers SQLite queue and resumes the on-disk partial',async t=>{
  const f=await fixture({delay:15});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'relay-crash-'));let child;
  // Use a child-side runner to enable private fixture addresses without adding
  // a production environment switch that relaxes the DCC address policy.
  const runner=path.join(dir,'runner.mjs');const serverUrl=new URL('../src/server.mjs',import.meta.url).href;
  fs.writeFileSync(runner,`import {createApp} from ${JSON.stringify(serverUrl)}; const app=await createApp({dataDir:process.env.RELAY_DATA_DIR,port:0,engineOptions:{allowPrivateDcc:true}});console.log('listening at '+app.url);`);
  const start=()=>new Promise((resolve,reject)=>{let text='';child=spawn(process.execPath,[runner],{env:{...process.env,RELAY_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});child.on('error',reject);child.stdout.on('data',chunk=>{text+=chunk;const m=text.match(/listening at (http:\/\/127\.0\.0\.1:\d+)/);if(m)resolve(m[1]);});child.once('exit',code=>{if(!text.includes('listening at'))reject(Error('Child failed: '+code));});});
  const kill=()=>new Promise(resolve=>{if(child.exitCode!==null){resolve();return;}child.once('exit',resolve);child.kill('SIGKILL');});
  t.after(async()=>{await kill();await f.close();fs.rmSync(dir,{recursive:true,force:true});});
  let url=await start();const headers={Authorization:'Bearer '+fs.readFileSync(path.join(dir,'api-key.txt'),'utf8').trim(),'Content-Type':'application/json'};
  const post=async(route,body)=>{const r=await fetch(url+'/api/v1'+route,{method:'POST',headers,body:JSON.stringify(body)});return r.json();};
  const network=await post('/networks',{name:'Crash fixture',host:'127.0.0.1',port:f.port,nick:'CrashTest',channels:[],tls:false});
  const job=await post('/jobs',{networkId:network.id,bot:'FixtureBot',pack:1});
  await until(async()=>{const j=await (await fetch(url+'/api/v1/jobs/'+job.id,{headers})).json();return j.bytes>0&&j.state==='downloading';});
  await kill();url=await start();
  const done=await until(async()=>{const j=await(await fetch(url+'/api/v1/jobs/'+job.id,{headers})).json();return j.state==='completed'&&j;});
  assert(f.resumes.some(n=>n>0));assert.deepEqual(fs.readFileSync(done.path),f.payload);
});

test('IRC channel refusals fail immediately with the server reason and no retries',async t=>{
  for(const code of [403,405,471,473,474,475,476,477,489])await t.test(String(code),async t=>{
    const x=await setup(t,{channelReject:code});const {data:j}=await x.queue();const failed=await x.wait(j.id,'failed');
    assert.match(failed.error,new RegExp('IRC '+code));assert.equal(failed.attempts,1);assert.equal(x.f.requests.length,0);
    assert.equal((await x.api('/networks')).data[0].status,'error');
  });
});

test('missing bots and invalid packs fail without blind retries',async t=>{
  for(const option of [{missingBot:true},{refuse:true}])await t.test(JSON.stringify(option),async t=>{
    const x=await setup(t,option);const {data:j}=await x.queue();const failed=await x.wait(j.id,'failed');assert.equal(failed.attempts,1);assert.equal(x.f.connections,0);
  });
});

test('SASL success and rejection are handled without storing credentials in API output',async t=>{
  for(const sasl of ['success','fail'])await t.test(sasl,async t=>{
    const x=await setup(t,{sasl});const {data:j}=await x.queue();const result=await x.wait(j.id,sasl==='success'?'completed':'failed');
    if(sasl==='fail'){assert.match(result.error,/SASL/);assert.equal(result.attempts,1);}
    assert(!(JSON.stringify((await x.api('/status')).data).includes('test-password')));
  });
});

test('remote queue extends the initial response deadline and then downloads',async t=>{
  const x=await setup(t,{queueDelay:400},{requestTimeout:200,remoteQueueTimeout:1500});const states=[];x.app.engine.on('job',j=>states.push(j.state));
  const {data:j}=await x.queue();await x.wait(j.id,'completed');assert(states.includes('waiting'));
});

test('on-demand preparation uses a bounded preparation deadline instead of premature retry',async t=>{
 const x=await setup(t,{queueDelay:400,preparing:true},{requestTimeout:100,preparationTimeout:1500});const {data:j}=await x.queue();const done=await x.wait(j.id,'completed');assert.equal(done.attempts,1);
});

test('wrong resume acknowledgement preserves the partial and does not connect',async t=>{
  const x=await setup(t,{interruptOnce:true,badAccept:true});const {data:j}=await x.queue();const failed=await x.wait(j.id,'failed');
  assert.match(failed.error,/Resume confirmation/);assert.equal(x.f.connections,1);assert.equal(failed.bytes,x.f.payload.length/2);assert(!failed.resumeCount);
});

test('disabled DCC modes and excessive size fail before opening the data socket',async t=>{
  for(const option of [{offerMode:'passive'},{offerMode:'secure'},{sizeDelta:1024**3}])await t.test(JSON.stringify(option),async t=>{
    const x=await setup(t,option);x.app.engine.dcc.configure({secureEnabled:false});const {data:j}=await x.queue({maxBytes:1024**2});const result=await x.wait(j.id,'failed');assert.equal(result.attempts,1);assert.equal(x.f.connections,0);
  });
});

test('second backend cannot open an active data directory or change its queue',async t=>{
  const x=await setup(t,{delay:10});const {data:j}=await x.queue();await until(()=>x.app.store.job(j.id).bytes>0);
  await assert.rejects(createApp({dataDir:x.dir,port:0}),/already using/);await x.wait(j.id,'completed');
});

test('network and job settings reject invalid types and out of range values',async t=>{
  const x=await setup(t);
  const invalidJobs=[{pack:0},{pack:1.5},{pack:100000000},{priority:-1},{priority:101},{priority:'1'},{maxBytes:0},{maxBytes:1024**4+1},{filename:'../x'},{bot:'bot\r\nQUIT'},{sha256:0},{sha256:null},{sha256:{}},{verifyFilenameCrc:'true'},{category:''}];
  for(const value of invalidJobs)assert.equal((await x.queue(value)).status,400,JSON.stringify(value));
  const base={name:'Test',host:'irc.example.com',nick:'Test',channels:[]};
  for(const value of [{port:0},{port:65536},{tls:'true'},{password:false},{username:0},{username:'two words'},{channels:['#bad channel']},{channels:'no'},{host:'bad/host'}]){
    assert.equal((await x.api('/networks','POST',{...base,...value})).status,400,JSON.stringify(value));
  }
});

test('valid optional settings combine with priority boundaries and verified hash',async t=>{
  const x=await setup(t,{filename:'magazine.pdf'});const sha256=crypto.createHash('sha256').update(x.f.payload).digest('hex');
  for(const priority of [0,100])for(const verifyFilenameCrc of [false,true]){
    const {data:j}=await x.queue({priority,verifyFilenameCrc,filename:'magazine.pdf',category:'magazines',maxBytes:x.f.payload.length,sha256:sha256.toUpperCase()});
    const done=await x.wait(j.id,'completed');assert.equal(done.sha256,sha256);assert.equal(done.category,'magazines');
  }
});

test('negative queue acknowledgements do not create a twelve-hour wait',async t=>{
  const x=await setup(t,{negativeQueue:true},{requestTimeout:100,remoteQueueTimeout:10000});const {data:j}=await x.queue();
  const done=await x.wait(j.id,'failed');assert.equal(done.attempts,3);assert.match(done.error,/timed out/);
});

test('untrusted TLS certificate is rejected without joining or sending a pack request',async t=>{
  const server=tls.createServer({key:fs.readFileSync(new URL('./certs/key.pem',import.meta.url)),cert:fs.readFileSync(new URL('./certs/cert.pem',import.meta.url))});
  server.on('tlsClientError',()=>{});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const x=await setup(t);const {data:n}=await x.api('/networks','POST',{name:'Untrusted TLS',host:'127.0.0.1',port:server.address().port,tls:true,nick:'TlsTest',channels:[]});
  const {data:j}=await x.queue({networkId:n.id});const failed=await x.wait(j.id,'failed');assert.match(failed.error,/self.signed|certificate/i);assert.equal(x.f.requests.length,0);
});
