import crypto from 'node:crypto';
export const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const clean=(v,max=200)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
export function networkInput(input) {
  if (!clean(input.name,80)||!clean(input.host,253)||!/^[a-zA-Z0-9.:_-]+$/.test(input.host)) throw fail('Name and valid IRC host are required');
  const port=input.port??6697;
  if (!Number.isInteger(port)||port<1||port>65535) throw fail('Invalid port');
  if (!clean(input.nick,30)||! /^[a-zA-Z_\[\]{}^`|][a-zA-Z0-9_\[\]{}^`|\\-]*$/.test(input.nick)) throw fail('Invalid IRC nickname');
  if(input.secondaryNick && (!clean(input.secondaryNick,30)||! /^[a-zA-Z_\[\]{}^`|][a-zA-Z0-9_\[\]{}^`|\\-]*$/.test(input.secondaryNick)))throw fail('Invalid secondary nickname');
  const channels=input.channels??[];
  if (!Array.isArray(channels)||channels.length>20||channels.some(c=>!clean(c,100)||! /^[#&+!][^ ,:]+$/.test(c))) throw fail('Invalid channels');
  if (input.tls!==undefined&&typeof input.tls!=='boolean') throw fail('TLS must be true or false');
  if (input.autoConnect!==undefined&&typeof input.autoConnect!=='boolean') throw fail('Auto-connect must be true or false');
  if (input.password!==undefined && input.password!=='' && !clean(input.password,300)) throw fail('Invalid password');
  if(input.password&&input.tls===false&&!['127.0.0.1','localhost','::1'].includes(input.host))throw fail('TLS is required when sending account passwords to an IRC network');
  if (input.username!==undefined && input.username!=='' && (!clean(input.username,80)||/\s/.test(input.username))) throw fail('Invalid username');
  return {id:crypto.randomUUID(),name:input.name,host:input.host,port,nick:input.nick,secondaryNick:input.secondaryNick||'',autoConnect:input.autoConnect??false,channels,tls:input.tls??true,username:input.username||input.nick,password:input.password||''};
}
export function jobInput(input, store) {
  if (!store.network(input.networkId)) throw fail('Unknown network');
  if (!clean(input.bot,64)||! /^[a-zA-Z0-9_\[\]{}^`|\\-]+$/.test(input.bot)) throw fail('Invalid bot nickname');
  if (!Number.isSafeInteger(input.pack)||input.pack<1||input.pack>99999999) throw fail('Invalid pack number');
  if (input.filename!==undefined&&(!clean(input.filename,240)||/[\\/]/.test(input.filename))) throw fail('Invalid expected filename');
  const priority=input.priority??0;
  if(!Number.isInteger(priority)||priority<0||priority>100) throw fail('Priority must be 0–100');
  const maxBytes=input.maxBytes??20*1024**3;
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>1024**4) throw fail('Invalid maximum file size');
  if(input.sha256!==undefined&&(typeof input.sha256!=='string'||!/^[a-f0-9]{64}$/i.test(input.sha256))) throw fail('Invalid SHA-256');
  if(input.category!==undefined&&!clean(input.category,80)) throw fail('Invalid category');
  if(input.verifyFilenameCrc!==undefined&&typeof input.verifyFilenameCrc!=='boolean')throw fail('verifyFilenameCrc must be true or false');
  return {networkId:input.networkId,bot:input.bot,pack:input.pack,expectedFilename:input.filename||null,priority,maxBytes,category:input.category||'default',expectedSha256:input.sha256?.toLowerCase()||null,verifyFilenameCrc:input.verifyFilenameCrc??false};
}
export function safeName(raw) {
  let name=raw.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').replace(/[. ]+$/,'').slice(0,180).replace(/[. ]+$/,'');
  if(!name) name='download';
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name='_'+name;
  return name;
}
