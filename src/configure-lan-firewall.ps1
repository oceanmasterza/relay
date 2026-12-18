param([Parameter(Mandatory=$true)][string]$HostAddress,[Parameter(Mandatory=$true)][int]$Port,[Parameter(Mandatory=$true)][string]$Program)
$ErrorActionPreference='Stop'
if($HostAddress -notmatch '^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$' -or $Port -lt 1024 -or $Port -gt 65535){throw 'Invalid LAN listener'}
$resolved=(Resolve-Path -LiteralPath $Program).Path
if([IO.Path]::GetFileName($resolved) -ne 'node.exe'){throw 'Expected Relay Node runtime'}
$adapter=Get-NetIPAddress -IPAddress $HostAddress -AddressFamily IPv4 -ErrorAction Stop | Select-Object -First 1
$rule=Get-NetFirewallRule -Name 'Relay-XDCC-LAN-HTTPS' -ErrorAction SilentlyContinue
if($rule){Remove-NetFirewallRule -Name 'Relay-XDCC-LAN-HTTPS'}
New-NetFirewallRule -Name 'Relay-XDCC-LAN-HTTPS' -DisplayName 'Relay XDCC HTTPS (local subnet)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -LocalAddress $HostAddress -RemoteAddress LocalSubnet -InterfaceAlias $adapter.InterfaceAlias -Program $resolved -Profile Any -Enabled True | Out-Null
