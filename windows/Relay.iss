#define AppVersion "0.1.5"
[Setup]
AppId={{E65A2C33-920F-4E31-8981-580945AF0A13}
AppName=Relay XDCC
AppVersion={#AppVersion}
AppPublisher=Relay XDCC
DefaultDirName={localappdata}\Programs\Relay XDCC
DefaultGroupName=Relay XDCC
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\output
OutputBaseFilename=Relay-XDCC-0.1.5-Windows-x64-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupIconFile=..\windows\Relay.ico
UninstallDisplayIcon={app}\Relay.exe
CloseApplications=yes
LicenseFile=..\LICENSE
[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; Flags: unchecked
Name: startup; Description: "Start Relay in the background when I sign in"; Flags: unchecked
[Files]
Source: "..\dist\Relay-XDCC\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{group}\Relay XDCC"; Filename: "{app}\Relay.exe"
Name: "{group}\Uninstall Relay XDCC"; Filename: "{uninstallexe}"
Name: "{userdesktop}\Relay XDCC"; Filename: "{app}\Relay.exe"; Tasks: desktopicon
[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "RelayXDCC"; ValueData: """{app}\Relay.exe"" --background"; Tasks: startup; Flags: uninsdeletevalue
[Run]
Filename: "{app}\Relay.exe"; Description: "Open Relay XDCC"; Flags: nowait postinstall skipifsilent
