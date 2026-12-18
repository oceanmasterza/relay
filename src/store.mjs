import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {protectPassword,unprotectPassword} from './credentials.mjs';

export class Store {
  constructor(dir) {
    this.dir = path.resolve(dir);
    fs.mkdirSync(this.dir,{recursive:true});
    const downloadSettings=path.join(this.dir,'download-settings.json');
    const configured=fs.existsSync(downloadSettings)?JSON.parse(fs.readFileSync(downloadSettings,'utf8')).directory:null;
    if(configured&&(typeof configured!=='string'||!path.isAbsolute(configured)))throw Error('Download directory must be an absolute path');
    this.downloadDir=configured||path.join(this.dir,'downloads');
    fs.mkdirSync(this.downloadDir,{recursive:true});
    // OS-backed SQLite lock, separate from queue transactions. A process crash
    // releases it automatically, while a second backend cannot mutate jobs.
    this.lock=new DatabaseSync(path.join(this.dir,'app-lock.sqlite'));
    try{this.lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE;');}
    catch{this.lock.close();throw new Error('Relay is already using this data directory');}
    try {
    fs.mkdirSync(path.join(this.dir,'downloads'),{recursive:true});
    const keyPath=path.join(this.dir,'api-key.txt');
    if (!fs.existsSync(keyPath)) fs.writeFileSync(keyPath,crypto.randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
    this.key=fs.readFileSync(keyPath,'utf8').trim();
    this.db = new DatabaseSync(path.join(this.dir,'relay.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS networks(id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, value TEXT NOT NULL, request_key TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, value TEXT NOT NULL);`);
    this.networkCache=new Map();
    for(const row of this.db.prepare('SELECT value FROM networks').all()){
      const stored=JSON.parse(row.value),{passwordProtected,...n}=stored;
      if(passwordProtected)n.password=unprotectPassword(passwordProtected);
      this.networkCache.set(n.id,n);
      if(process.platform==='win32'&&n.password&&!passwordProtected)this.saveNetwork(n);
    }
    }catch(error){this.db?.close();this.lock.close();throw error;}
  }
  networks() {return [...this.networkCache.values()];}
  network(id) {return this.networks().find(n=>n.id===id);}
  saveNetwork(n) {let stored=n;if(process.platform==='win32'&&n.password){const {password,...publicFields}=n;stored={...publicFields,passwordProtected:protectPassword(password)};}this.db.prepare('INSERT OR REPLACE INTO networks VALUES(?,?)').run(n.id,JSON.stringify(stored));this.networkCache.set(n.id,{...n});return n;}
  jobs() {return this.db.prepare('SELECT value FROM jobs').all().map(r=>JSON.parse(r.value));}
  job(id) {const row=this.db.prepare('SELECT value FROM jobs WHERE id=?').get(id);return row?JSON.parse(row.value):null;}
  byKey(key) {const row=this.db.prepare('SELECT value FROM jobs WHERE request_key=?').get(key);return row?JSON.parse(row.value):null;}
  saveJob(j) {
    j.updatedAt=new Date().toISOString();
    this.db.prepare('INSERT INTO jobs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(j.id,JSON.stringify(j),j.requestKey||null);
    return j;
  }
  event(event) {
    this.db.prepare('INSERT INTO events(value) VALUES(?)').run(JSON.stringify({at:new Date().toISOString(),...event}));
    this.db.exec('DELETE FROM events WHERE seq < (SELECT MAX(seq)-2000 FROM events)');
  }
  events() {return this.db.prepare('SELECT value FROM events ORDER BY seq DESC LIMIT 100').all().map(r=>JSON.parse(r.value));}
  close() {this.db.close();this.lock.close();}
}
