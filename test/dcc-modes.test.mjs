import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {createApp} from '../src/server.mjs';
import {fixture,until} from './fixture.mjs';

async function setup(t,mode,extra={}){
 const peer=await fixture({offerMode:mode,delay:8,...extra});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'relay-dcc-'));
 const config={dataDir:dir,port:0,engineOptions:{allowPrivateDcc:true,retryDelay:30,requestTimeout:1000,botCooldown:20,tlsOptions:{key:fs.readFileSync(new URL('./certs/key.pem',import.meta.url)),cert:fs.readFileSync(new URL('./certs/cert.pem',import.meta.url))}}};
 let app=await createApp(config);app.engine.dcc.configure({passiveEnabled:true,publicAddress:'127.0.0.1',bindAddress:'127.0.0.1',portStart:24930,portEnd:24939,tlsPolicy:'encrypted'});
 const network={name:'test',host:'127.0.0.1',port:peer.port,nick:'RelayTest',channels:[],tls:false};
 const api=async(route,method='GET',body)=>{const r=await fetch(app.url+'/api/v1'+route,{method,headers:{Authorization:'Bearer '+app.store.key,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 const n=(await api('/networks','POST',network)).data;
 const queue=async pack=>(await api('/jobs','POST',{networkId:n.id,bot:'FixtureBot',pack:pack||1})).data;
 const done=id=>until(()=>{const j=app.store.job(id);if(j.state==='failed')throw Error(j.error);return j.state==='completed'&&j;});
 t.after(async()=>{await app.close();await peer.close();fs.rmSync(dir,{recursive:true,force:true});});
 return {peer,queue,done,api,dir,get app(){return app;},async restart(){await app.close();app=await createApp(config);}};
}

for(const mode of ['passive','secure','passive-secure']){
 test(mode+' transfer, progress, pause/resume and exact bytes',async t=>{
  const x=await setup(t,mode);const observed=[];x.app.engine.on('job',j=>observed.push({bytes:j.bytes,state:j.state,speed:j.speed}));
  const j=await x.queue();await until(()=>x.app.store.job(j.id).bytes>65536);
  const p=await x.api('/jobs/'+j.id+'/pause','POST',{});assert.equal(p.status,200);assert.equal(p.data.state,'paused');
  const offset=p.data.bytes;assert(offset>0&&offset<x.peer.payload.length);
  await x.api('/jobs/'+j.id+'/resume','POST',{});const result=await x.done(j.id);
  assert.equal(result.lastResumeOffset,offset);assert(x.peer.resumes.includes(offset));assert.deepEqual(fs.readFileSync(result.path),x.peer.payload);
  assert(observed.some(p=>p.speed>0&&p.bytes<result.size));assert.match(result.dccMode,mode==='secure'?/active TLS/:/passive/);
  if(mode.includes('secure'))assert.match(result.dccTlsProtocol,/TLSv1\.[23]/);
 });
 test(mode+' interruption automatically resumes without duplicate bytes',async t=>{
  const x=await setup(t,mode,{interruptOnce:true});const j=await x.queue();const result=await x.done(j.id);
  assert.equal(result.attempts,2);assert.equal(result.lastResumeOffset,x.peer.payload.length/2);assert.deepEqual(fs.readFileSync(result.path),x.peer.payload);
 });
}
test('passive secure restart preserves paused jobs and serializes same-bot queue',async t=>{
 const x=await setup(t,'passive-secure',{delay:15});const a=await x.queue(1),b=await x.queue(2);
 await until(()=>x.app.store.job(a.id).bytes>0);assert.equal(x.app.store.job(b.id).state,'queued');
 await x.api('/jobs/'+a.id+'/pause','POST',{});await until(()=>x.app.store.job(b.id).bytes>0);await x.restart();
 assert.equal(x.app.store.job(a.id).state,'paused');assert.equal(x.app.engine.dcc.record.passiveEnabled,true);
 const result=await x.done(b.id);assert(result.lastResumeOffset>0);assert.deepEqual(fs.readFileSync(result.path),x.peer.payload);
});
test('strict secure DCC rejects untrusted certificates without creating a payload',async t=>{
 const x=await setup(t,'secure');x.app.engine.dcc.configure({tlsPolicy:'strict'});const j=await x.queue();
 const failed=await until(()=>{const j2=x.app.store.job(j.id);return j2.state==='failed'&&j2;});
 assert.match(failed.error,/certificate rejected/i);assert.equal(failed.attempts,1);assert.equal(failed.bytes,0);
});
test('wrong passive resume acknowledgement preserves partial',async t=>{
 const x=await setup(t,'passive',{interruptOnce:true,badAccept:true});const j=await x.queue();
 const failed=await until(()=>{const j2=x.app.store.job(j.id);return j2.state==='failed'&&j2;});
 assert.match(failed.error,/confirmation did not match/);assert.equal(failed.bytes,x.peer.payload.length/2);assert.equal(x.peer.connections,1);
});
test('DCC settings validate, persist, reject active edits and unknown fields',async t=>{
 const x=await setup(t,'passive');
 for(const value of [{portStart:80},{portStart:60000,portEnd:50000},{portEnd:25100},{tlsPolicy:'off'},{publicAddress:'bad'},{bindAddress:'host.test'},{connectionTimeout:1},{passiveEnabled:'true'},{surprise:true}])assert.equal((await x.api('/dcc','PUT',value)).status,400,JSON.stringify(value));
 const j=await x.queue();assert.equal((await x.api('/dcc','PUT',{passiveEnabled:false})).status,409);await x.done(j.id);
 assert.equal((await x.api('/dcc','PUT',{connectionTimeout:25})).status,200);await x.restart();assert.equal((await x.api('/dcc')).data.connectionTimeout,25);
});
test('occupied passive port is skipped and cancelled listener is released',async t=>{
 const busy=net.createServer();await new Promise(r=>busy.listen(24930,'127.0.0.1',r));t.after(()=>new Promise(r=>busy.close(r)));
 const x=await setup(t,'passive');const j=await x.queue();await until(()=>x.app.store.job(j.id).bytes>0);assert.equal(x.app.store.job(j.id).dccListenPort,24931);
 await x.api('/jobs/'+j.id+'/cancel','POST',{});const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(24931,'127.0.0.1',resolve);});await new Promise(r=>probe.close(r));
});
test('passive resume rejects wrong token without another data connection',async t=>{
 const x=await setup(t,'passive-secure',{interruptOnce:true,badToken:true});const j=await x.queue();
 const failed=await until(()=>{const j2=x.app.store.job(j.id);return j2.state==='failed'&&j2;});
 assert.match(failed.error,/confirmation did not match/);assert.equal(x.peer.connections,1);assert.equal(failed.bytes,x.peer.payload.length/2);
});
test('cancelling before passive peer connects releases the pending listener',async t=>{
 const x=await setup(t,'passive',{skipPassiveConnect:true});const j=await x.queue();
 const waiting=await until(()=>{const j2=x.app.store.job(j.id);return j2.dccListenPort&&j2;});
 await x.api('/jobs/'+j.id+'/cancel','POST',{});
 const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(waiting.dccListenPort,'127.0.0.1',resolve);});await new Promise(r=>probe.close(r));
 assert.equal(x.app.store.job(j.id).state,'cancelled');
});
test('passive timeout is bounded and closes its listening socket',async t=>{
 const x=await setup(t,'passive',{skipPassiveConnect:true});x.app.engine.dcc.configure({connectionTimeout:5});x.app.engine.options.retryDelay=60000;
 const j=await x.queue();const waiting=await until(()=>{const j2=x.app.store.job(j.id);return j2.dccListenPort&&j2;});
 const retry=await until(()=>{const j2=x.app.store.job(j.id);return j2.state==='queued'&&j2.error&&j2;},7000);
 assert.match(retry.error,/Passive DCC connection timed out/);await x.api('/jobs/'+j.id+'/cancel','POST',{});
 const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(waiting.dccListenPort,'127.0.0.1',resolve);});await new Promise(r=>probe.close(r));
});
test('different bots retain distinct passive port leases until transfer completion',async t=>{
 const x=await setup(t,'passive',{delay:30});const a=await x.queue(1);await until(()=>x.app.store.job(a.id).bytes>0);
 const b=(await x.api('/jobs','POST',{networkId:a.networkId,bot:'OtherFixtureBot',pack:2})).data;
 await until(()=>x.app.store.job(b.id).bytes>0);
 assert.notEqual(x.app.store.job(a.id).dccListenPort,x.app.store.job(b.id).dccListenPort);
 const results=await Promise.all([x.done(a.id),x.done(b.id)]);for(const result of results)assert.deepEqual(fs.readFileSync(result.path),x.peer.payload);
});
