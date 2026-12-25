; Installer Inno Setup (gratis). Dipanggil oleh GitHub Actions:
;   iscc /DAppVersion=1.0.0 /DSourceDir=..\publish installer.iss
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\publish"
#endif
#define AppName "Keuangan PSCorp"
#define AppExe "KeuanganPSCorp.exe"

[Setup]
AppId={{17012540-2194-4529-9054-50617EA1345D}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Internal
DefaultDirName={localappdata}\Programs\Keuangan PSCorp
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=Keuangan-PSCorp-Setup-{#AppVersion}
SetupIconFile=app.ico
UninstallDisplayIcon={app}\{#AppExe}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Tasks]
Name: "desktopicon"; Description: "Buat ikon di desktop"; GroupDescription: "Ikon tambahan:"
Name: "autostart"; Description: "Jalankan otomatis di tray saat Windows mulai"; GroupDescription: "Notifikasi:"

[Files]
Source: "{#SourceDir}\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "PSCorpKeuangan"; ValueData: """{app}\{#AppExe}"" --tray"; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\{#AppExe}"; Description: "Jalankan {#AppName}"; Flags: nowait postinstall skipifsilent
