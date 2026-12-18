param([Parameter(Mandatory=$true)][string]$HostAddress,[Parameter(Mandatory=$true)][int]$Port,[Parameter(Mandatory=$true)][string]$Program)
$ErrorActionPreference='Stop'
$script=Join-Path $PSScriptRoot 'configure-lan-firewall.ps1'
function Quote-Literal([string]$Value){return "'"+$Value.Replace("'","''")+"'"}
$command='& '+(Quote-Literal $script)+' -HostAddress '+(Quote-Literal $HostAddress)+' -Port '+$Port+' -Program '+(Quote-Literal $Program)
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
$process=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -EncodedCommand '+$encoded) -Verb RunAs -WindowStyle Hidden -PassThru -Wait
if($process.ExitCode -ne 0){throw 'Windows firewall configuration did not complete'}
