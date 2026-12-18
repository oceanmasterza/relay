param([Parameter(Mandatory=$true)][string]$BindAddress,[Parameter(Mandatory=$true)][int]$PortStart,[Parameter(Mandatory=$true)][int]$PortEnd,[Parameter(Mandatory=$true)][string]$Program)
$ErrorActionPreference='Stop'
$address=$null
if(![Net.IPAddress]::TryParse($BindAddress,[ref]$address) -or $address.AddressFamily -ne 'InterNetwork' -or $PortStart -lt 1024 -or $PortEnd -gt 65535 -or $PortEnd -lt $PortStart -or $PortEnd-$PortStart -gt 99){throw 'Invalid DCC listener settings'}
$resolved=(Resolve-Path -LiteralPath $Program).Path
if([IO.Path]::GetFileName($resolved) -ne 'node.exe'){throw 'Expected Relay Node runtime'}
$local=if($BindAddress -eq '0.0.0.0'){'Any'}else{$BindAddress}
$rule=Get-NetFirewallRule -Name 'Relay-XDCC-Passive-DCC' -ErrorAction SilentlyContinue
if($rule){Remove-NetFirewallRule -Name 'Relay-XDCC-Passive-DCC'}
New-NetFirewallRule -Name 'Relay-XDCC-Passive-DCC' -DisplayName 'Relay passive DCC transfers' -Direction Inbound -Action Allow -Protocol TCP -LocalPort "$PortStart-$PortEnd" -LocalAddress $local -RemoteAddress Any -Program $resolved -Profile Any -Enabled True | Out-Null
