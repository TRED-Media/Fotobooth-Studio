; Inno Setup 6 — bộ cài Fotobooth Studio Bridge. Biên dịch sau khi chạy PyInstaller:
;   iscc packaging\installer.iss     → dist-installer\FotoboothStudio-Setup.exe
#define AppName "Fotobooth Studio"
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

[Setup]
AppId={{6D3B8F7A-5A0E-4C57-9B6E-F0A7B1C2D3E4}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Fotobooth.vn
DefaultDirName={autopf}\Fotobooth Studio
DefaultGroupName={#AppName}
OutputDir=..\dist-installer
OutputBaseFilename=FotoboothStudio-Setup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
WizardStyle=modern
UninstallDisplayName={#AppName} Bridge
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Tạo biểu tượng ngoài Desktop (Start Fotobooth Bridge)"; Flags: checkedonce
Name: "autostart"; Description: "Tự chạy Bridge khi đăng nhập Windows"; Flags: unchecked

[Files]
Source: "..\dist\FotoboothBridge\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion createallsubdirs
Source: "..\Start-Bridge.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\tools\Open-Firewall.bat"; DestDir: "{app}\tools"; Flags: ignoreversion
Source: "..\tools\Enable-HTTPS.bat"; DestDir: "{app}\tools"; Flags: ignoreversion
Source: "..\.env.example"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\.env.example"; DestDir: "{app}"; DestName: ".env"; Flags: onlyifdoesntexist uninsneveruninstall
Source: "..\DEPLOYMENT.md"; DestDir: "{app}\docs"; Flags: ignoreversion

[Icons]
Name: "{group}\Start Fotobooth Bridge"; Filename: "{app}\Start-Bridge.bat"; WorkingDir: "{app}"
Name: "{group}\Bật HTTPS cho iPad/iPhone"; Filename: "{app}\tools\Enable-HTTPS.bat"; WorkingDir: "{app}"
Name: "{group}\Thư mục dữ liệu"; Filename: "{localappdata}\FotoboothStudio\data"
Name: "{autodesktop}\Start Fotobooth Bridge"; Filename: "{app}\Start-Bridge.bat"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{userstartup}\Fotobooth Bridge"; Filename: "{app}\Start-Bridge.bat"; WorkingDir: "{app}"; Tasks: autostart

[Run]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Fotobooth Bridge"""; Flags: runhidden; StatusMsg: "Cấu hình tường lửa..."
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Fotobooth Bridge"" dir=in action=allow protocol=TCP localport=8080,8443 profile=private,domain"; Flags: runhidden; StatusMsg: "Mở cổng 8080/8443 cho mạng nội bộ..."
Filename: "{app}\Start-Bridge.bat"; Description: "Chạy Bridge ngay"; Flags: postinstall nowait skipifsilent unchecked

[UninstallRun]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Fotobooth Bridge"""; Flags: runhidden

; Dữ liệu ảnh/CSDL ở %LOCALAPPDATA%\FotoboothStudio\data được GIỮ LẠI khi gỡ cài đặt (cố ý).
