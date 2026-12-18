import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Store } from './store.mjs';
import { Engine } from './engine.mjs';
import { networkInput, fail } from './validation.mjs';
import {LanAccess,privateIPv4} from './lan.mjs';

export async function createApp({dataDir,port=8788,engineOptions={}}) {
  const store=new Store(dataDir);const engine=new Engine(store,engineOptions);const streams=new Set();let closing=false,closePromise;
  const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
  let lan;
  const handler=async(req,res)=>{
    try {
      if(closing)throw fail('Relay is shutting down',503);
      const actualPort=req.socket.localPort,secure=!!req.socket.encrypted;
      const hosts=secure?[`${lan.record.host}:${actualPort}`]:[`127.0.0.1:${actualPort}`,`localhost:${actualPort}`];
      if(!hosts.includes(req.headers.host))throw fail('Invalid Host',403);
      if(secure&&!privateIPv4(req.socket.remoteAddress?.replace(/^::ffff:/,'')))throw fail('LAN connections only',403);
      if(req.headers.origin&&!hosts.map(host=>(secure?'https://':'http://')+host).includes(req.headers.origin))throw fail('Origin not allowed',403);
      res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      const url=new URL(req.url,'http://127.0.0.1');const route=url.pathname;
      if(route==='/health'&&req.method==='GET')return send(res,200,{app:'relay-xdcc',version:'0.1.5'});
      const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']};
      if(assets[route]&&req.method==='GET'){const [name,type]=assets[route];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});res.end(fs.readFileSync(new URL('../web/'+name,import.meta.url)));return;}
      const provided=Buffer.from((req.headers.authorization||'').replace(/^Bearer /,''));const key=Buffer.from(store.key);
      if(provided.length!==key.length||!crypto.timingSafeEqual(provided,key))throw fail('Valid Bearer API key required',401);
      if(route==='/api/v1/status'&&req.method==='GET')return send(res,200,{app:'relay-xdcc',version:'0.1.5',dataDir:store.dir,downloadDir:store.downloadDir,networks:engine.networkStatus(),jobs:store.jobs(),events:store.events()});
      if(route==='/api/v1/networks'&&req.method==='GET')return send(res,200,engine.networkStatus());
      if(route==='/api/v1/dcc'&&req.method==='GET')return send(res,200,{...engine.dcc.status(),localOnly:!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)});
      if(route==='/api/v1/dcc/firewall'&&req.method==='POST'){
        if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))throw fail('Configure the firewall from Relay on this PC',403);
        return send(res,200,await engine.dcc.configureFirewall());
      }
      if(route==='/api/v1/dcc'&&req.method==='PUT'){
        if(store.jobs().some(j=>!['completed','failed','cancelled','paused'].includes(j.state)))throw fail('Pause or finish queued downloads before changing DCC settings',409);
        const input=await body(req),next={...engine.dcc.status(),...input};if(next.portStart<=actualPort&&next.portEnd>=actualPort||next.portStart<=server.address().port&&next.portEnd>=server.address().port||lan.record.enabled&&next.portStart<=lan.record.port&&next.portEnd>=lan.record.port)throw fail('DCC ports must not overlap the API or HTTPS listener');
        return send(res,200,engine.dcc.configure(input));
      }
      if(route==='/api/v1/lan'&&req.method==='GET')return send(res,200,{...lan.status(),localOnly:!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)});
      if(route==='/api/v1/lan/certificate'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'application/pkix-cert','Content-Disposition':'attachment; filename="Relay-LAN.cer"'});res.end(lan.certificate());return;}
      if(route==='/api/v1/lan/settings'&&req.method==='PUT'){if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))throw fail('Change LAN settings from Relay on this PC',403);return send(res,200,await lan.configure(await body(req)));}
      if(route==='/api/v1/lan/firewall'&&req.method==='POST'){if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))throw fail('Configure the firewall from Relay on this PC',403);return send(res,200,await lan.configureFirewall());}
      if(route==='/api/v1/networks'&&req.method==='POST'){const n=networkInput(await body(req));store.saveNetwork(n);return send(res,201,engine.networkStatus().find(x=>x.id===n.id));}
      const connection=route.match(/^\/api\/v1\/networks\/([a-f0-9-]{36})\/connect$/);
      if(connection&&req.method==='POST'){const n=store.network(connection[1]);if(!n)throw fail('Unknown network',404);engine.networkBlocks.delete(n.id);try{await engine.session(n).promise;}catch(e){throw fail(e.message,502);}return send(res,200,engine.networkStatus().find(x=>x.id===n.id));}
      const updateNetwork=route.match(/^\/api\/v1\/networks\/([a-f0-9-]{36})$/);
      if(updateNetwork&&req.method==='PUT'){
        const old=store.network(updateNetwork[1]);if(!old)throw fail('Unknown network',404);const input=await body(req);
        const allowed=new Set(['name','host','port','tls','nick','secondaryNick','username','password','channels','autoConnect','clearPassword']);if(Object.keys(input).some(k=>!allowed.has(k)))throw fail('Unknown network setting');
        if(input.clearPassword!==undefined&&typeof input.clearPassword!=='boolean')throw fail('Clear password must be true or false');
        const onlyAutomatic=Object.keys(input).every(k=>k==='autoConnect');
        if(!onlyAutomatic&&store.jobs().some(j=>j.networkId===old.id&&!['completed','failed','cancelled','paused'].includes(j.state)))throw fail('Pause or finish this network\'s queued downloads before editing its connection settings',409);
        const password=input.clearPassword?'':input.password||old.password;const n={...networkInput({...old,...input,password}),id:old.id};store.saveNetwork(n);if(!onlyAutomatic)engine.disconnectNetwork(n.id);
        return send(res,200,engine.networkStatus().find(x=>x.id===old.id));
      }
      if(route==='/api/v1/jobs'&&req.method==='GET')return send(res,200,store.jobs());
      if(route==='/api/v1/jobs'&&req.method==='POST')return send(res,202,engine.enqueue(await body(req),req.headers['idempotency-key']));
      const match=route.match(/^\/api\/v1\/jobs\/([a-f0-9-]{36})(?:\/(pause|resume|cancel|retry|file))?$/);
      if(match){
        const job=store.job(match[1]);if(!job)throw fail('Unknown job',404);
        if(!match[2]&&req.method==='GET')return send(res,200,job);
        if(match[2]==='file'&&req.method==='GET'){
          if(job.state!=='completed')throw fail('File is not complete',409);
          const stat=fs.statSync(job.path);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':stat.size,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(job.filename)}`});
          const input=fs.createReadStream(job.path);input.on('error',()=>res.destroy());res.on('close',()=>input.destroy());input.pipe(res);return;
        }
        if(match[2]&&match[2]!=='file'&&req.method==='POST')return send(res,200,await engine.action(match[1],match[2]));
      }
      if(route==='/api/v1/events'&&req.method==='GET'){
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive'});
        res.write('event: snapshot\ndata: '+JSON.stringify(store.jobs())+'\n\n');streams.add(res);req.on('close',()=>streams.delete(res));return;
      }
      if(route==='/api/v1/shutdown'&&req.method==='POST'){send(res,202,{stopping:true});setImmediate(()=>close());return;}
      throw fail('Not found',404);
    }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Operation failed; see application log'});else res.destroy();if(!e.status)console.error(e);}
  };
  const server=http.createServer(handler);lan=new LanAccess(store.dir,handler);
  const pulse=setInterval(()=>{for(const res of streams){if(res.writableLength>1024*1024){streams.delete(res);res.destroy();}else res.write(': heartbeat\n\n');}},15000);pulse.unref();
  engine.on('job',j=>{for(const res of streams){if(res.writableLength>1024*1024){streams.delete(res);res.destroy();}else res.write('event: job\ndata: '+JSON.stringify(j)+'\n\n');}});
  function close(){if(closePromise)return closePromise;closing=true;closePromise=(async()=>{clearInterval(pulse);for(const s of streams)s.end();streams.clear();const drained=new Promise(resolve=>server.close(resolve));await lan.close();await engine.close();server.closeAllConnections();await drained;store.close();})();return closePromise;}
  try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});}
  catch(e){await engine.close();store.close();throw e;}
  await lan.start();
  return {server,store,engine,lan,close,url:`http://127.0.0.1:${server.address().port}`};
}
async function body(req){let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>65536)throw fail('Request too large',413);}try{const x=JSON.parse(text);if(!x||typeof x!=='object'||Array.isArray(x))throw Error();return x;}catch{throw fail('JSON object required');}}
