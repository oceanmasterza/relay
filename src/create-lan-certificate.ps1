param([Parameter(Mandatory=$true)][string]$Directory,[Parameter(Mandatory=$true)][string]$HostAddress)
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
Import-Module (Join-Path $PSHOME 'Modules\PKI\PKI.psd1')
if($HostAddress -notmatch '^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$'){throw 'A private LAN IPv4 address is required'}
$password=ConvertTo-SecureString -String ([Console]::In.ReadToEnd()) -AsPlainText -Force
$certificate=$null
try {
  $certificate=New-SelfSignedCertificate -Type Custom -Subject 'CN=Relay XDCC LAN' -CertStoreLocation 'Cert:\CurrentUser\My' -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy Exportable -KeyUsage DigitalSignature,KeyEncipherment -NotAfter ([DateTime]::Now.AddYears(2)) -TextExtension @("2.5.29.17={text}IPAddress=$HostAddress","2.5.29.37={text}1.3.6.1.5.5.7.3.1")
  Export-PfxCertificate -Cert $certificate -FilePath (Join-Path $Directory 'relay-lan.pfx') -Password $password | Out-Null
  Export-Certificate -Cert $certificate -FilePath (Join-Path $Directory 'relay-lan.cer') -Type CERT | Out-Null
} finally {
  if($certificate -and $certificate.Thumbprint -match '^[A-Fa-f0-9]{40}$'){Remove-Item -LiteralPath ('Cert:\CurrentUser\My\'+$certificate.Thumbprint) -DeleteKey -Force}
}
