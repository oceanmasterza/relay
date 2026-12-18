import path from 'node:path';
import {spawnSync} from 'node:child_process';

function transform(value,decrypt){
  const executable=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const prelude="$ErrorActionPreference='Stop'; [Console]::InputEncoding=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1'); ";
  const command=decrypt?"$s=ConvertTo-SecureString -String ([Console]::In.ReadToEnd()); $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p))} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p)}":"$s=ConvertTo-SecureString -String ([Console]::In.ReadToEnd()) -AsPlainText -Force; $encrypted=ConvertFrom-SecureString $s; [Console]::Out.Write($encrypted)";
  const result=spawnSync(executable,['-NoProfile','-NonInteractive','-Command',prelude+command],{input:value,encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:1024*1024});
  if(result.error||result.status!==0||!result.stdout)throw Error('Windows credential protection failed');
  return result.stdout;
}
export function protectPassword(password){const encrypted=transform(password,false);if(transform(encrypted,true)!==password)throw Error('Windows credential verification failed');return encrypted;}
export function unprotectPassword(encrypted){return transform(encrypted,true);}
