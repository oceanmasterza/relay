import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {protectPassword,unprotectPassword} from './credentials.mjs';
import {fail} from './validation.mjs';
import {isBlockedDccHost} from './vendor/lurker/services/dcc.js';

export const dccDefaults={passiveEnabled:false,bindAddress:'0.0.0.0',publicAddress:'',portStart:50000,portEnd:50009,connectionTimeout:60,secureEnabled:true,tlsPolicy:'strict'};
export class DccSettings {
 constructor(directory,{allowPrivateDcc=false,tlsOptions}={}){this.directory=directory;this.allowPrivateDcc=allowPrivateDcc;this.tlsOptions=tlsOptions;this.file=path.join(directory,'dcc-settings.json');this.record={...dccDefaults,...(fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{})};}
 status(){return {...this.record};}
 async configureFirewall(){
  if(!this.record.passiveEnabled)throw fail('Enable passive DCC first');
  if(process.platform!=='win32')throw fail('Firewall configuration requires Windows');
  const n=this.record;
  await new Promise((resolve,reject)=>{
   const child=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./request-dcc-firewall.ps1',import.meta.url)),'-BindAddress',n.bindAddress,'-PortStart',String(n.portStart),'-PortEnd',String(n.portEnd),'-Program',process.execPath],{windowsHide:true,stdio:'ignore'});
   const timer=setTimeout(()=>child.kill(),120000);child.once('error',reject);child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(fail('Windows DCC firewall configuration did not complete',500));});
  });return {configured:true,portStart:n.portStart,portEnd:n.portEnd};
 }
 configure(input){
  if(!input||Object.keys(input).some(k=>!Object.hasOwn(dccDefaults,k)))throw fail('Unknown DCC setting');
  const n={...this.record,...input};
  for(const key of ['passiveEnabled','secureEnabled'])if(typeof n[key]!=='boolean')throw fail(key+' must be true or false');
  if(net.isIP(n.bindAddress)!==4)throw fail('Bind address must be an IPv4 address');
  if(typeof n.publicAddress!=='string'||(n.publicAddress!==''&&(net.isIP(n.publicAddress)!==4||(!this.allowPrivateDcc&&isBlockedDccHost(n.publicAddress)))))throw fail('Advertised address must be a public IPv4 address');
  if(n.passiveEnabled&&!n.publicAddress)throw fail('Set the advertised public IPv4 address before enabling passive DCC');
  if(!Number.isInteger(n.portStart)||!Number.isInteger(n.portEnd)||n.portStart<1024||n.portEnd>65535||n.portEnd<n.portStart||n.portEnd-n.portStart>99)throw fail('Choose a range of 1–100 ports between 1024 and 65535');
  if(!Number.isInteger(n.connectionTimeout)||n.connectionTimeout<5||n.connectionTimeout>300)throw fail('Connection timeout must be 5–300 seconds');
  if(!['strict','encrypted'].includes(n.tlsPolicy))throw fail('Invalid DCC certificate policy');
  const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(n),{mode:0o600});fs.renameSync(tmp,this.file);this.record=n;return this.status();
 }
 async serverContext(){
  if(this.tlsOptions)return tls.createSecureContext(this.tlsOptions);
  if(!this.contextPromise)this.contextPromise=this.makeContext().catch(e=>{this.contextPromise=null;throw e;});
  return this.contextPromise;
 }
 async makeContext(){
  const directory=path.join(this.directory,'dcc-certificate');fs.mkdirSync(directory,{recursive:true});
  const passwordFile=path.join(directory,'password.json'),pfx=path.join(directory,'relay-dcc.pfx');
  let password;
  if(fs.existsSync(passwordFile)&&fs.existsSync(pfx))password=unprotectPassword(JSON.parse(fs.readFileSync(passwordFile,'utf8')).protected);
  else {
   if(process.platform!=='win32')throw Error('Configure a DCC TLS certificate on this platform');
   password=crypto.randomBytes(32).toString('base64url');
   await new Promise((resolve,reject)=>{
    const child=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./create-dcc-certificate.ps1',import.meta.url)),'-Directory',directory],{windowsHide:true,stdio:['pipe','ignore','pipe']});
    let error='';child.stderr.on('data',b=>error=(error+b).slice(-1000));const timer=setTimeout(()=>child.kill(),60000);child.on('error',reject);child.on('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error('DCC certificate creation failed: '+error));});child.stdin.end(password);
   });
   fs.writeFileSync(passwordFile,JSON.stringify({protected:protectPassword(password)}),{mode:0o600});
  }
  return tls.createSecureContext({pfx:fs.readFileSync(pfx),passphrase:password,minVersion:'TLSv1.2'});
 }
}
