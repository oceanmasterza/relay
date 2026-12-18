param(
  [Parameter(Mandatory=$true)][string]$NodeDirectory,
  [string]$InnoCompiler = 'C:\Program Files (x86)\Inno Setup 6\ISCC.exe'
)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$bundle=Join-Path $projectRoot 'dist\Relay-XDCC'
New-Item -ItemType Directory -Force -Path $bundle,(Join-Path $bundle 'runtime'),(Join-Path $projectRoot 'output') | Out-Null
foreach($part in @('src','web','node_modules','licenses','docs')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $part) -Destination $bundle -Recurse -Force
}
foreach($part in @('package.json','package-lock.json','README.md','LICENSE','THIRD-PARTY-NOTICES.md')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $part) -Destination $bundle -Force
}
Copy-Item -LiteralPath (Join-Path $NodeDirectory 'node.exe') -Destination (Join-Path $bundle 'runtime\node.exe') -Force
Copy-Item -LiteralPath (Join-Path $NodeDirectory 'LICENSE') -Destination (Join-Path $bundle 'licenses\Node-LICENSE.txt') -Force
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' /nologo /target:winexe /platform:x64 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "/win32icon:$projectRoot\windows\Relay.ico" "/out:$bundle\Relay.exe" (Join-Path $projectRoot 'windows\Relay.cs')
if($LASTEXITCODE -ne 0){throw 'Launcher compile failed'}
& $InnoCompiler /Qp (Join-Path $projectRoot 'windows\Relay.iss')
if($LASTEXITCODE -ne 0){throw 'Installer compile failed'}
Get-FileHash (Join-Path $projectRoot 'output\Relay-XDCC-0.1.5-Windows-x64-Setup.exe') -Algorithm SHA256 | Format-List
