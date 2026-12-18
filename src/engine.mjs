import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import irc from 'irc-framework';
import { DccReceiver } from './vendor/lurker/services/dccReceiver.js';
import { parseDcc, buildDccResume, buildDccSendReply, isBlockedDccHost, parseCrcFromFilename, crc32Update, crc32Hex } from './vendor/lurker/services/dcc.js';
import { DccSettings } from './dcc-settings.mjs';
import { listenDcc } from './dcc-listener.mjs';
import { jobInput, fail, safeName } from './validation.mjs';

const terminal = new Set(['completed','cancelled','failed','paused']);
export class Engine extends EventEmitter {
  constructor(store, options={}) {
    super(); this.store=store; this.options={maxConcurrent:3,requestTimeout:120000,preparationTimeout:600000,remoteQueueTimeout:12*3600000,retryDelay:5000,botCooldown:3000,...options};
    this.dcc=new DccSettings(store.dir,options);
    this.sessions=new Map();this.networkErrors=new Map();this.networkRetryAt=new Map();this.networkBlocks=new Map();this.running=new Map();this.cooldowns=new Map();this.stopping=false;
    for(const j of store.jobs()) if(!terminal.has(j.state)) {
      j.state='queued';j.error='Recovered after application restart';j.nextAttemptAt=0;store.saveJob(j);
    }
    this.timer=setInterval(()=>this.pump(),250);this.timer.unref();
  }
  publish(j,event=true) {
    this.store.saveJob(j);
    if(event)this.store.event({jobId:j.id,state:j.state,message:j.error||j.remoteStatus||''});
    this.emit('job',j);
  }
  enqueue(input,requestKey) {
    const normalized=jobInput(input,this.store);
    if(requestKey) {
      if(typeof requestKey!=='string'||requestKey.length>128||! /^[\w.:-]+$/.test(requestKey))throw fail('Invalid Idempotency-Key');
      const existing=this.store.byKey(requestKey);
      if(existing){if(existing.requestSignature!==JSON.stringify(normalized))throw fail('Idempotency key belongs to a different request',409);return existing;}
    }
    const j={id:crypto.randomUUID(),...normalized,requestSignature:JSON.stringify(normalized),requestKey:requestKey||null,state:'queued',bytes:0,size:null,filename:null,attempts:0,error:null,speed:0,eta:null,createdAt:new Date().toISOString(),nextAttemptAt:0};
    j.downloadRoot=this.store.downloadDir;this.publish(j);this.pump();return j;
  }
  async action(id,action) {
    const j=this.store.job(id);if(!j)throw fail('Unknown job',404);
    if(['pause','cancel'].includes(action)) {
      if(j.state==='completed')throw fail('Completed files cannot be cancelled',409);
      if(j.state==='verifying')throw fail('File verification is finishing; wait for its result',409);
      const a=this.running.get(id);
      if(a){a.desired=action==='pause'?'paused':'cancelled';a.abort.abort();await a.done;}
      else {j.state=action==='pause'?'paused':'cancelled';j.speed=0;j.eta=null;this.publish(j);}
    } else if(['resume','retry'].includes(action)) {
      if(!['paused','failed','cancelled'].includes(j.state))throw fail('Job is not paused or failed',409);
      j.state='queued';j.attempts=0;j.error=null;j.nextAttemptAt=0;this.publish(j);this.pump();
    } else throw fail('Unknown action',404);
    return this.store.job(id);
  }
  pump() {
    if(this.stopping)return;
    for(const n of this.store.networks())if(n.autoConnect&&!this.networkBlocks.has(n.id)&&!this.sessions.has(n.id)&&(this.networkRetryAt.get(n.id)||0)<=Date.now()){
      this.networkRetryAt.set(n.id,Date.now()+60000);
      this.session(n).promise.catch(error=>this.networkRetryAt.set(n.id,error.permanent?Infinity:Date.now()+60000));
    }
    const all=this.store.jobs().filter(j=>j.state==='queued'&&j.nextAttemptAt<=Date.now()).sort((a,b)=>b.priority-a.priority||a.createdAt.localeCompare(b.createdAt));
    for(const j of all) {
      if(this.running.size>=this.options.maxConcurrent)break;
      const botKey=j.networkId+':'+ircFold(j.bot);if((this.cooldowns.get(botKey)||0)>Date.now())continue;
      const client=this.sessions.get(j.networkId)?.client;
      if([...this.running.values()].some(a=>a.job.networkId===j.networkId&&(client?client.caseCompare(a.job.bot,j.bot):ircFold(a.job.bot)===ircFold(j.bot))))continue;
      const a={job:j,abort:new AbortController(),desired:null};this.running.set(j.id,a);
      a.done=this.run(a).finally(()=>{this.cooldowns.set(botKey,Date.now()+this.options.botCooldown);this.running.delete(j.id);if(!this.stopping)this.pump();});
    }
  }
  session(network) {
    if(this.networkBlocks.has(network.id)){const promise=Promise.reject(this.networkBlocks.get(network.id));promise.catch(()=>{});return {promise};}
    const old=this.sessions.get(network.id);if(old)return old;
    const client=new irc.Client();const s={client,ready:false,status:'connecting',error:null};this.sessions.set(network.id,s);
    let resolve,reject; s.promise=new Promise((r,j)=>{resolve=r;reject=j;});s.promise.catch(()=>{});
    this.networkErrors.delete(network.id);
    let failed=false;
    const stop=error=>{if(failed)return;failed=true;clearTimeout(timeout);s.ready=false;s.error=error.message;s.status='error';this.networkErrors.set(network.id,error.message);if(error.permanent)this.networkBlocks.set(network.id,error);reject(error);if(this.sessions.get(network.id)===s)this.sessions.delete(network.id);client.quit('Connection failed');};
    const timeout=setTimeout(()=>stop(new Error(s.status==='joining'?'IRC channel join timed out: '+[...pending].join(', '):'IRC registration timed out')),this.options.connectionTimeout||30000);
    const pending=new Set(network.channels);
    let usedSecondary=false;
    const ready=()=>{if(pending.size===0&&!s.ready&&!failed){clearTimeout(timeout);s.ready=true;s.status='connected';resolve(client);}};
    client.on('registered',()=>{s.status='joining';for(const channel of network.channels)client.join(channel);ready();});
    client.on('join',e=>{if(client.caseCompare(e.nick,client.user.nick)){for(const channel of pending)if(client.caseCompare(channel,e.channel))pending.delete(channel);ready();}});
    client.on('kick',e=>{if(client.caseCompare(e.kicked,client.user.nick)&&network.channels.some(c=>client.caseCompare(c,e.channel)))stop(permanent('Removed from required channel '+e.channel+': '+String(e.message||'').slice(0,200)));});
    client.on('part',e=>{if(client.caseCompare(e.nick,client.user.nick)&&network.channels.some(c=>client.caseCompare(c,e.channel)))stop(permanent('Left required channel '+e.channel));});
    client.on('raw',e=>{const n=numeric(e);if(!n||s.ready)return;
      if(['403','405','471','473','474','475','476','477','489'].includes(n.code)&&[...pending].some(c=>client.caseCompare(c,n.target)))stop(permanent(`Cannot join ${n.target} (IRC ${n.code}): ${n.reason}`));
      else if(n.code==='433'&&network.secondaryNick&&!usedSecondary){usedSecondary=true;client.changeNick(network.secondaryNick);}
      else if(['432','433','436','464','465'].includes(n.code))stop(permanent(`IRC registration refused (${n.code}): ${n.reason}`));
    });
    client.on('sasl failed',()=>stop(permanent('IRC SASL authentication failed; check the account and password')));
    client.on('socket close',cause=>{clearTimeout(timeout);s.ready=false;s.status='disconnected';const error=cause instanceof Error?cause:new Error('IRC disconnected');if(/certificate|self.signed|hostname.*match/i.test(error.message))error.permanent=true;if(!failed&&!this.stopping&&!s.intentionalClose)this.networkErrors.set(network.id,error.message);reject(error);if(this.sessions.get(network.id)===s)this.sessions.delete(network.id);});
    client.on('socket error',e=>stop(new Error(e?.message||'IRC socket error')));
    client.on('irc error',e=>{s.error=e.reason||e.message||'IRC error';});
    client.connect({host:network.host,port:network.port,tls:network.tls,rejectUnauthorized:true,nick:network.nick,username:network.username,gecos:'Relay XDCC',auto_reconnect:false,
      ...(network.password?{account:{account:network.username,password:network.password},sasl_disconnect_on_fail:true}:{})});
    return s;
  }
  async run(a) {
    const j=a.job;const folder=path.join(j.downloadRoot||path.join(this.store.dir,'downloads'),j.id);const partial=path.join(folder,'payload.part');
    try {
      j.state='connecting';j.error=null;j.remoteStatus=null;j.attempts++;this.publish(j);
      const s=this.session(this.store.network(j.networkId));
      const client=await abortable(s.promise,a.abort.signal);
      if(a.abort.signal.aborted)throw new Error('Interrupted');
      fs.mkdirSync(folder,{recursive:true});
      // A crash after the final rename must recover completion, not download twice.
      if(j.filename&&!fs.existsSync(partial)&&fs.existsSync(path.join(folder,safeName(j.filename)))) {
        await this.complete(j,path.join(folder,safeName(j.filename)));return;
      }
      j.state='requested';this.publish(j);
      await this.transfer(a,client,partial);
      if(a.abort.signal.aborted)throw new Error('Interrupted');
      j.state='verifying';j.speed=0;j.eta=null;this.publish(j);
      await this.complete(j,partial);
    } catch(error) {
      j.bytes=fs.existsSync(partial)?fs.statSync(partial).size:j.bytes;j.speed=0;j.eta=null;
      if(a.desired)j.state=a.desired;
      else if(this.stopping)j.state='queued';
      else if(!error.permanent&&j.attempts<3){j.state='queued';j.nextAttemptAt=Date.now()+this.options.retryDelay*2**(j.attempts-1);}
      else j.state='failed';
      j.error=a.desired?null:error.message;this.publish(j);
    }
  }
  async complete(j,file) {
    if(fs.statSync(file).size!==j.size)throw permanent('Completed file size does not match the offer');
    const hash=crypto.createHash('sha256');let crc=0;
    for await(const bytes of fs.createReadStream(file)){hash.update(bytes);crc=crc32Update(crc,bytes);}
    const sha256=hash.digest('hex');
    if(j.expectedSha256&&sha256!==j.expectedSha256)throw permanent('SHA-256 mismatch; file retained');
    // Generic names can contain dates such as [20261216], which are also valid
    // hex. Never infer a checksum convention unless the caller opts in.
    const expectedCrc=j.verifyFilenameCrc?parseCrcFromFilename(j.filename):null;
    if(expectedCrc&&crc32Hex(crc).toLowerCase()!==expectedCrc.toLowerCase())throw permanent('Filename CRC32 mismatch; file retained');
    const final=path.join(path.dirname(file),safeName(j.filename));
    if(file!==final)fs.renameSync(file,final);
    j.state='completed';j.bytes=j.size;j.sha256=sha256;j.path=final;j.completedAt=new Date().toISOString();j.error=null;j.speed=0;j.eta=0;this.publish(j);
  }
  transfer(a,client,partial) {
    const j=a.job;
    return new Promise((resolve,reject)=>{
      let timer,receiver,offer,listener,starting=false,offset=0,finished=false,lastSave=0,start=Date.now(),startBytes=0;
      const cleanup=()=>{clearTimeout(timer);listener?.close();client.removeListener('ctcp request',ctcp);client.removeListener('message',message);client.removeListener('raw',raw);client.removeListener('socket close',closed);a.abort.signal.removeEventListener('abort',abort);};
      const finish=(err)=>{if(finished)return;finished=true;cleanup();if(err&&!a.abort.signal.aborted){client.say(j.bot,'XDCC CANCEL');client.say(j.bot,'XDCC REMOVE');}err?reject(err):resolve();};
      const arm=ms=>{clearTimeout(timer);timer=setTimeout(()=>finish(new Error('Bot response timed out')),ms);};
      const abort=()=>{client.say(j.bot,'XDCC CANCEL');client.say(j.bot,'XDCC REMOVE');if(receiver)receiver.cancel();else finish(new Error('Interrupted'));};
      const closed=()=>{if(!receiver)finish(this.networkBlocks.get(j.networkId)||new Error('IRC disconnected while waiting for the bot'));};
      const receive=socket=>{
        if(finished||a.abort.signal.aborted){socket?.destroy();return;}
        clearTimeout(timer);j.state='downloading';j.remoteStatus=null;start=Date.now();startBytes=offset;this.publish(j);
        receiver=new DccReceiver({host:offer.host,port:offer.port,socket,secure:offer.secure,tlsPolicy:this.dcc.record.tlsPolicy,size:offer.size,destPath:partial,startOffset:offset,idleTimeoutMs:60000,
          onConnected:sock=>{j.dccPeerAddress=sock.remoteAddress;if(offer.secure){j.dccTlsProtocol=sock.getProtocol();j.dccPeerFingerprint=sock.getPeerCertificate()?.fingerprint256||null;j.dccPeerVerified=!!sock.authorized;}this.publish(j);},
          onProgress:bytes=>{j.bytes=bytes;j.speed=Math.round((bytes-startBytes)/Math.max((Date.now()-start)/1000,0.01));j.eta=j.speed?Math.ceil((j.size-bytes)/j.speed):null;if(Date.now()-lastSave>200){lastSave=Date.now();this.publish(j,false);}},
          onDone:bytes=>{j.bytes=bytes;finish();},onError:err=>{if(/certificate|self.signed|hostname.*match/i.test(err.message))err=permanent('Secure DCC certificate rejected. Check the DCC certificate policy: '+err.message);finish(err);}});
        receiver.start();
      };
      const begin=async()=>{
        if(starting||finished)return;starting=true;clearTimeout(timer);
        try{
          if(!offer.passive){receive();return;}
          j.state='waiting';j.remoteStatus='Opening passive DCC listener';this.publish(j);
          listener=await listenDcc({settings:this.dcc,secure:offer.secure,signal:a.abort.signal,onSocket:receive,onError:finish});
          if(finished||a.abort.signal.aborted){listener.close();return;}
          j.dccListenPort=listener.port;j.remoteStatus=`Waiting for bot connection on TCP ${listener.port}`;this.publish(j);
          client.ctcpRequest(j.bot,'DCC',buildDccSendReply(offer.filename,this.dcc.record.publicAddress,listener.port,offer.size,offer.token,offer.secure));
        }catch(e){finish(e);}
      };
      const ctcp=e=>{
        if(finished||!client.caseCompare(e.nick,j.bot)||e.type!=='DCC')return;
        try {
          const parsed=parseDcc(e.message.replace(/^DCC\s+/i,''));
          if(parsed.kind==='accept') {
            if(!offer||receiver||starting||j.state!=='resuming')return;
            if(parsed.filename!==offer.filename||parsed.port!==offer.port||parsed.position!==offset||parsed.token!==offer.token)throw permanent('Resume confirmation did not match requested file and offset');
            j.resumeCount=(j.resumeCount||0)+1;j.lastResumeOffset=offset;j.resumeAcceptedAt=new Date().toISOString();
            begin();return;
          }
          if(parsed.kind!=='send'||offer||receiver)return;
          j.dccMode=(parsed.passive?'passive':'active')+(parsed.secure?' TLS':' plain');j.dccOffer={host:parsed.host,port:parsed.port,token:parsed.token,secure:parsed.secure,passive:parsed.passive};this.publish(j);
          if(parsed.passive&&!this.dcc.record.passiveEnabled)throw permanent('Passive DCC is disabled. Configure a public address and forwarded TCP port range in DCC settings');
          if(parsed.secure&&!this.dcc.record.secureEnabled)throw permanent('Secure DCC is disabled in DCC settings');
          if(!parsed.passive&&!this.options.allowPrivateDcc&&isBlockedDccHost(parsed.host))throw permanent('Bot offered a private or reserved DCC address');
          if(!Number.isSafeInteger(parsed.size)||parsed.size<1||parsed.size>j.maxBytes)throw permanent('Offered file exceeds job size policy');
          if(j.expectedFilename&&parsed.filename!==j.expectedFilename){
            const stale=this.store.jobs().some(old=>old.id!==j.id&&old.networkId===j.networkId&&client.caseCompare(old.bot,j.bot)&&['failed','cancelled','paused'].includes(old.state)&&old.expectedFilename===parsed.filename&&Date.now()-Date.parse(old.updatedAt)<30*60000);
            if(stale){j.ignoredLateOffers=(j.ignoredLateOffers||0)+1;j.remoteStatus='Ignored late offer for an earlier request: '+parsed.filename;this.publish(j);return;}
            throw permanent('Offered filename does not match the request: '+parsed.filename);
          }
          if(j.filename&&(parsed.filename!==j.filename||parsed.size!==j.size))throw permanent('Bot pack changed; partial retained for review');
          offer=parsed;offset=fs.existsSync(partial)?fs.statSync(partial).size:0;
          if(offset>offer.size)throw permanent('Partial file is larger than the offered file');
          const space=fs.statfsSync(path.dirname(partial));
          if(space.bavail*space.bsize < offer.size-offset+128*1024**2)throw permanent('Insufficient free space (128 MiB reserve)');
          j.filename=offer.filename;j.size=offer.size;j.bytes=offset;this.publish(j);
          if(offset===offer.size){finish();return;}
          if(offset>0){j.state='resuming';j.resumeRequestedOffset=offset;this.publish(j);client.ctcpRequest(j.bot,'DCC',buildDccResume(offer.filename,offer.port,offset,offer.token));arm(this.options.requestTimeout);}
          else {if(fs.existsSync(partial))fs.unlinkSync(partial);begin();}
        }catch(err){finish(err);}
      };
      const message=e=>{
        if(!client.caseCompare(e.nick||'',j.bot)||receiver||offer)return;
        if(!client.caseCompare(e.target||'',client.user.nick))return;
        const text=(e.message||'').replace(/[\x00-\x1f]/g,'').slice(0,300);
        j.remoteStatus=text;this.publish(j);
        if(/no such pack|invalid pack|does not exist/i.test(text)){finish(permanent('Bot refused the pack: '+text));return;}
        if(/must be (?:on|in)|join .*(?:channel|#)|registered nick|not allowed|denied|banned/i.test(text)){finish(permanent('Bot refused the request: '+text));return;}
        // Cancellation acknowledgements can arrive after a new job starts.
        // A mention of "queue" alone is not evidence of being queued.
        if(/(?:not|don't|no longer|removed|empty).*queue|queue.*(?:empty|removed)/i.test(text))return;
        if(/^Preparing (?:queued )?file (?:from|on)/i.test(text)){j.state='waiting';this.publish(j);arm(this.options.preparationTimeout);return;}
        if(/queued|added to.*queue|queue.*(?:position|number|#)\s*\d|position\s*[:#]?\s*\d/i.test(text)){j.state='waiting';this.publish(j);arm(this.options.remoteQueueTimeout);}
      };
      const raw=e=>{const n=numeric(e);if(n&&client.caseCompare(n.target,j.bot)&&['401','404','486','716'].includes(n.code))finish(permanent(`Bot unavailable (IRC ${n.code}): ${n.reason}`));};
      client.on('ctcp request',ctcp);client.on('message',message);client.on('raw',raw);client.on('socket close',closed);a.abort.signal.addEventListener('abort',abort,{once:true});
      if(a.abort.signal.aborted){abort();return;}
      arm(this.options.requestTimeout);client.say(j.bot,`XDCC SEND #${j.pack}`);
    });
  }
  networkStatus() {return this.store.networks().map(({password,...n})=>({...n,hasPassword:!!password,status:this.sessions.get(n.id)?.status||(this.networkErrors.has(n.id)?'error':'idle'),error:this.sessions.get(n.id)?.error||this.networkErrors.get(n.id)||null}));}
  disconnectNetwork(id){const s=this.sessions.get(id);if(s){s.intentionalClose=true;s.client.quit('Connection settings changed');this.sessions.delete(id);}this.networkErrors.delete(id);this.networkBlocks.delete(id);this.networkRetryAt.delete(id);}
  async close() {
    this.stopping=true;clearInterval(this.timer);
    for(const a of this.running.values())a.abort.abort();
    await Promise.all([...this.running.values()].map(a=>a.done));
    for(const s of this.sessions.values())s.client.quit('Relay shutting down');
    this.sessions.clear();
  }
}
function permanent(message){return Object.assign(new Error(message),{permanent:true});}
function ircFold(value){return value.toLowerCase().replace(/[\[\]\\^]/g,c=>({'[':'{',']':'}','\\':'|','^':'~'}[c]));}
function numeric(e){if(!e.from_server)return null;const m=e.line.trimEnd().match(/^(?:@\S+ )?:\S+ (\d{3}) \S+ (\S+)(?: .*?)? :(.*)$/);return m?{code:m[1],target:m[2],reason:m[3].slice(0,300)}:null;}
function abortable(promise,signal){return new Promise((resolve,reject)=>{const abort=()=>reject(new Error('Interrupted'));signal.addEventListener('abort',abort,{once:true});promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));if(signal.aborted)abort();});}
