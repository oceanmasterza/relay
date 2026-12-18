import net from 'node:net';
import tls from 'node:tls';
const leasedPorts=new Set();

// A listener belongs to one requested transfer and lives only until its first
// accepted connection, cancellation or timeout. No permanent public service.
export async function listenDcc({settings,secure,signal,onSocket,onError}) {
 const config=settings.status();
 const context=secure?await settings.serverContext():null;
 if(signal.aborted)throw Error('Interrupted');
 let server,socket,closed=false,delivered=false,timer,lease;
 const close=()=>{if(closed)return;closed=true;clearTimeout(timer);signal.removeEventListener('abort',close);server?.close();socket?.destroy();if(lease)leasedPorts.delete(lease);};
 const error=e=>{if(closed||delivered)return;close();onError(e);};
 for(let port=config.portStart;port<=config.portEnd;port++){
  const candidate=config.bindAddress+':'+port;
  if(leasedPorts.has(candidate)){if(port===config.portEnd)throw Error('All configured passive DCC ports are busy');continue;}
  lease=candidate;leasedPorts.add(lease);
  server=net.createServer({pauseOnConnect:true},raw=>{
   if(closed||delivered||socket){raw.destroy();return;}
   socket=raw;server.close();
   if(secure){
    const wrapped=new tls.TLSSocket(raw,{isServer:true,secureContext:context,minVersion:'TLSv1.2'});socket=wrapped;
    wrapped.once('error',error);wrapped.setTimeout(15000,()=>error(Error('Secure DCC handshake timed out')));
    wrapped.once('secure',()=>{wrapped.pause();wrapped.setTimeout(0);deliver(wrapped);});raw.resume();
   }else deliver(raw);
  });
  try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,config.bindAddress,()=>{server.removeListener('error',reject);resolve();});});break;}
  catch(e){server.close();leasedPorts.delete(lease);lease=null;if(e.code!=='EADDRINUSE'||port===config.portEnd)throw Error('DCC listen failed: '+e.message);}
 }
 function deliver(sock){if(closed){sock.destroy();return;}clearTimeout(timer);signal.removeEventListener('abort',close);socket=null;delivered=true;onSocket(sock);}
 server.on('error',error);signal.addEventListener('abort',close,{once:true});
 timer=setTimeout(()=>error(Error('Passive DCC connection timed out; check the advertised public address, TCP port forwarding and firewall')),config.connectionTimeout*1000);
 if(signal.aborted){close();throw Error('Interrupted');}
 return {port:server.address().port,close};
}
