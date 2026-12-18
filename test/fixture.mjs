import net from 'node:net';
import crypto from 'node:crypto';
import tls from 'node:tls';
import fs from 'node:fs';
export async function fixture({interruptOnce=false,filename='fixture.bin',delay=3,refuse=false,channelReject=0,missingBot=false,queueDelay=0,preparing=false,badAccept=false,badToken=false,skipPassiveConnect=false,offerMode='active',sizeDelta=0,sasl=false,negativeQueue=false,staleFilename=null,nickTaken=false,kickDelay=0,payloadBytes=512*1024,expectedPassword=null}={}) {
  const payload=crypto.randomBytes(payloadBytes);const sockets=new Set();const timers=new Set();const requests=[];const resumes=[];const authentications=[];let nick='RelayTest',control,offset=0,connections=0;
  const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',r));
  const track=s=>{sockets.add(s);s.on('error',()=>{});s.on('close',()=>sockets.delete(s));return s;};
  const send=line=>{if(control&&!control.destroyed)control.write(line+'\r\n');};
  const passive=offerMode.startsWith('passive'),secure=offerMode.includes('secure');
  const transmit=s=>{
    track(s);connections++;let pos=offset;const stop=interruptOnce&&connections===1?payload.length/2:payload.length;
    const timer=setInterval(()=>{if(s.destroyed){clearInterval(timer);timers.delete(timer);return;}const end=Math.min(pos+8192,stop);s.write(payload.subarray(pos,end));pos=end;if(pos===stop){clearInterval(timer);timers.delete(timer);s.end();}},delay);timers.add(timer);
    s.on('data',()=>{});
  };
  const data=secure?tls.createServer({key:fs.readFileSync(new URL('./certs/key.pem',import.meta.url)),cert:fs.readFileSync(new URL('./certs/cert.pem',import.meta.url))},transmit):net.createServer(transmit);await listen(data);
  data.on('tlsClientError',()=>{});
  const irc=net.createServer(s=>{
    track(s);control=s;let buffer='',registered=false,userSeen=false,nickAvailable=true;
    s.on('data',chunk=>{buffer+=chunk;let end;while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end).trimEnd();buffer=buffer.slice(end+1);
      if(line.startsWith('CAP LS'))send(':fixture CAP * LS :'+(sasl?'sasl=PLAIN':''));
      if(line.startsWith('CAP REQ'))send(':fixture CAP * ACK :sasl');
      if(line==='AUTHENTICATE PLAIN')send('AUTHENTICATE +');
      else if(line.startsWith('AUTHENTICATE ')){const accepted=sasl!=='fail'&&(expectedPassword===null||Buffer.from(line.slice(13),'base64').toString().split('\0').at(-1)===expectedPassword);authentications.push({accepted});send(`:fixture ${accepted?'903':'904'} ${nick} :SASL ${accepted?'successful':'failed'}`);}
      if(line.startsWith('NICK ')){nick=line.split(' ')[1];nickAvailable=!(nickTaken&&nick==='RelayTest');if(!nickAvailable)send(`:fixture 433 * ${nick} :Nickname in use`);}
      if(line.startsWith('USER '))userSeen=true;
      if((userSeen&&!sasl||line==='CAP END')&&!registered&&nickAvailable){registered=true;send(`:fixture 001 ${nick} :Welcome`);send(`:fixture 005 ${nick} CASEMAPPING=rfc1459 :supported`);}
      if(line.startsWith('JOIN ')){const channel=line.split(' ')[1];if(channelReject)send(`:fixture ${channelReject} ${nick} ${channel} :Registered nickname required`);else{send(`:${nick}!user@local JOIN ${channel}`);send(`:fixture 366 ${nick} ${channel} :End of names`);if(kickDelay){const timer=setTimeout(()=>{timers.delete(timer);send(`:operator!staff@local KICK ${channel} ${nick} :Channel access revoked`);},kickDelay);timers.add(timer);}}}
      if(line.startsWith('PING '))send('PONG '+line.slice(5));
      const request=line.match(/^PRIVMSG (\S+) :?XDCC SEND #(\d+)/i);
      if(request){requests.push(Number(request[2]));offset=0;if(missingBot){send(`:fixture 401 ${nick} ${request[1]} :No such nick`);continue;}if(refuse){send(`:${request[1]}!bot@local NOTICE ${nick} :No such pack`);continue;}
        if(negativeQueue){send(`:${request[1]}!bot@local NOTICE ${nick} :You Don't Appear To Be In A Queue`);continue;}
        if(staleFilename)send(`:${request[1]}!bot@local PRIVMSG ${nick} :\x01DCC SEND "${staleFilename}" 2130706433 ${data.address().port} ${payload.length}\x01`);
        const offer=()=>send(`:${request[1]}!bot@local PRIVMSG ${nick} :\x01DCC ${secure?'SSEND':'SEND'} "${filename}" 2130706433 ${passive?0:data.address().port} ${payload.length+sizeDelta}${passive?' 42':''}\x01`);
        if(queueDelay){send(`:${request[1]}!bot@local NOTICE ${nick} :${preparing?'Preparing file from fixture: magazine':'Queued at position 1'}`);const timer=setTimeout(()=>{timers.delete(timer);offer();},queueDelay);timers.add(timer);}else offer();}
      const resume=line.match(/^PRIVMSG (\S+) :?\x01DCC RESUME ("[^"]+"|\S+) (\d+) (\d+)(?: (\d+))?\x01$/);
      if(resume){offset=Number(resume[4]);resumes.push(offset);send(`:${resume[1]}!bot@local PRIVMSG ${nick} :\x01DCC ACCEPT ${resume[2]} ${resume[3]} ${badAccept?offset+1:offset}${resume[5]?' '+(badToken?Number(resume[5])+1:resume[5]):''}\x01`);}
      const reply=line.match(/^PRIVMSG (\S+) :?\x01DCC S?SEND ("[^"]+"|\S+) (\d+) (\d+) (\d+) (\d+)\x01$/);
      if(passive&&!skipPassiveConnect&&reply&&reply[6]==='42'){
        const opts={host:'127.0.0.1',port:Number(reply[4])};
        const peer=track(secure?tls.connect({...opts,rejectUnauthorized:false,minVersion:'TLSv1.2'}):net.connect(opts));
        peer.once(secure?'secureConnect':'connect',()=>transmit(peer));
      }
      if(line.startsWith('QUIT'))s.end();
    }});
  });await listen(irc);
  return {payload,requests,resumes,authentications,port:irc.address().port,get connections(){return connections;},async close(){for(const t of timers)clearInterval(t);for(const s of sockets)s.destroy();await Promise.all([new Promise(r=>irc.close(r)),new Promise(r=>data.close(r))]);}};
}
export async function until(fn,timeout=10000){const end=Date.now()+timeout;while(Date.now()<end){const x=await fn();if(x)return x;await new Promise(r=>setTimeout(r,20));}throw Error('Timed out waiting for condition');}
