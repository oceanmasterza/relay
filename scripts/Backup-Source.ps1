$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$node=Join-Path $env:LOCALAPPDATA 'Programs\Relay XDCC\runtime\node.exe'
$destination='D:\Relay\Backups\Source'
New-Item -ItemType Directory -Force -Path $destination | Out-Null
$ErrorActionPreference='Continue'
& $node (Join-Path $PSScriptRoot 'backup-source.mjs') $destination *> (Join-Path $destination 'last-run.log')
exit $LASTEXITCODE
