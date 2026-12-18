param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
Import-Module (Join-Path $PSHOME 'Modules\PKI\PKI.psd1')
$password=ConvertTo-SecureString -String ([Console]::In.ReadToEnd()) -AsPlainText -Force
$certificate=$null
try {
  $certificate=New-SelfSignedCertificate -Type Custom -Subject 'CN=Relay DCC' -CertStoreLocation 'Cert:\CurrentUser\My' -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy Exportable -KeyUsage DigitalSignature,KeyEncipherment -NotAfter ([DateTime]::Now.AddYears(2)) -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.1')
  Export-PfxCertificate -Cert $certificate -FilePath (Join-Path $Directory 'relay-dcc.pfx') -Password $password | Out-Null
} finally {
  if($certificate -and $certificate.Thumbprint -match '^[A-Fa-f0-9]{40}$'){Remove-Item -LiteralPath ('Cert:\CurrentUser\My\'+$certificate.Thumbprint) -DeleteKey -Force}
}
