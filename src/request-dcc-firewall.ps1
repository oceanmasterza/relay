param([Parameter(Mandatory=$true)][string]$BindAddress,[Parameter(Mandatory=$true)][int]$PortStart,[Parameter(Mandatory=$true)][int]$PortEnd,[Parameter(Mandatory=$true)][string]$Program)
$ErrorActionPreference='Stop'
$script=Join-Path $PSScriptRoot 'configure-dcc-firewall.ps1'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$principal=New-Object Security.Principal.WindowsPrincipal($identity)
if($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { & $script -BindAddress $BindAddress -PortStart $PortStart -PortEnd $PortEnd -Program $Program; exit }
function Quote-Literal([string]$Value){return "'"+$Value.Replace("'","''")+"'"}
$command='& '+(Quote-Literal $script)+' -BindAddress '+(Quote-Literal $BindAddress)+' -PortStart '+$PortStart+' -PortEnd '+$PortEnd+' -Program '+(Quote-Literal $Program)
$encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
$process=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -EncodedCommand '+$encoded) -Verb RunAs -WindowStyle Hidden -PassThru -Wait
if($process.ExitCode -ne 0){throw 'Windows firewall configuration did not complete'}
