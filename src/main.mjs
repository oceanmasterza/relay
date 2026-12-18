import path from 'node:path';
import os from 'node:os';
import { createApp } from './server.mjs';
const dataDir=process.env.RELAY_DATA_DIR||path.join(process.env.LOCALAPPDATA||os.homedir(),'RelayXDCC','data');
const app=await createApp({dataDir,port:Number(process.env.RELAY_PORT||8788)});
console.log(`Relay XDCC 0.1.5 listening at ${app.url}`);
console.log(`API key file: ${path.join(dataDir,'api-key.txt')}`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close());
