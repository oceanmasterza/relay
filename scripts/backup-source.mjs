import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const target=path.resolve(process.argv[2]||path.join(process.env.LOCALAPPDATA||root,'RelayXDCC','source-backups'));
const git=process.platform==='win32'?'C:/Program Files/Git/cmd/git.exe':'git';
const run=args=>execFileSync(git,['-C',root,...args],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:30000});
const hash=data=>createHash('sha256').update(data).digest('hex');
fs.mkdirSync(target,{recursive:true});
const lockPath=path.join(target,'.backup.lock');
if(fs.existsSync(lockPath)){const owner=Number(fs.readFileSync(lockPath,'utf8'));if(!Number.isSafeInteger(owner)||owner<1)throw Error('Invalid backup lock; inspect the prior backup process before removing it');let alive=true;try{process.kill(owner,0);}catch(e){if(e.code==='ESRCH')alive=false;else throw e;}if(alive){console.log('Another backup is running.');process.exit(0);}fs.unlinkSync(lockPath);}
let lock;try{lock=fs.openSync(lockPath,'wx');fs.writeSync(lock,String(process.pid));}catch(e){if(e.code==='EEXIST')process.exit(0);throw e;}
try{
 const head=run(['rev-parse','HEAD']).trim(),files=run(['ls-files','-z']).split('\0').filter(Boolean),records=[];
 for(const name of files){const filename=path.resolve(root,name);if(!filename.startsWith(root+path.sep))throw Error('Unsafe tracked path');if(!fs.existsSync(filename)){records.push({name,deleted:true});continue;}if(fs.lstatSync(filename).isSymbolicLink())throw Error('Linked tracked source is not backed up');const bytes=fs.readFileSync(filename);records.push({name,sha256:hash(bytes),bytes:bytes.length});}
 const fingerprint=hash(JSON.stringify({head,records})),receipt=path.join(target,'latest.json');
 if(fs.existsSync(receipt)&&JSON.parse(fs.readFileSync(receipt,'utf8')).fingerprint===fingerprint){console.log('Source unchanged; existing verified snapshot retained.');process.exitCode=0;}
 else{
  const directory=path.join(target,new Date().toISOString().replace(/[:.]/g,'-')+'-'+fingerprint.slice(0,8));fs.mkdirSync(directory);
  for(const record of records){if(record.deleted)continue;const destination=path.join(directory,'working-tree',record.name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(path.join(root,record.name),destination);if(hash(fs.readFileSync(destination))!==record.sha256)throw Error('Backup verification failed');}
  const bundle=path.join(directory,'history.bundle');run(['bundle','create',bundle,'--all']);run(['bundle','verify',bundle]);
  const manifest={createdAt:new Date().toISOString(),head,fingerprint,files:records,bundleSha256:hash(fs.readFileSync(bundle)),verified:true};
  fs.writeFileSync(path.join(directory,'manifest.json'),JSON.stringify(manifest,null,2));fs.writeFileSync(receipt,JSON.stringify({directory,fingerprint,head,verified:true,createdAt:manifest.createdAt},null,2));console.log(JSON.stringify({directory,files:records.length,verified:true}));
 }
}finally{fs.closeSync(lock);fs.unlinkSync(path.join(target,'.backup.lock'));}
