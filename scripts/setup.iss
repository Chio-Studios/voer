; Setup for Windows with Inno Setup 6: only for the signed-in person, without administrator rights. Built by scripts/make-setup.mjs.
; The program is in a folder of its own, {app}\voer-program, which an update swaps and the uninstaller deletes as a whole. Its name is chosen so that nobody has one like it. Settings are in %APPDATA%\Voer and stay.
#define Version GetEnv("VOER_SETUP_VERSION")
#define Source GetEnv("VOER_SETUP_SOURCE")
#define Output GetEnv("VOER_SETUP_OUTPUT")
#if Version == "" || Source == "" || Output == ""
  #error Please build with: node scripts/make-setup.mjs
#endif

[Setup]
; Never change it: updates and the entry in the list of programs depend on it, see src/main/platform/windows/release.ts.
AppId={{6E0C7E0B-52C5-4E0B-9C1E-6B8B1B0A9D37}
AppName=Vör
AppVersion={#Version}
AppVerName=Vör {#Version}
AppPublisher=Chio Studios
AppPublisherURL=https://github.com/Chio-Studios/voer
AppSupportURL=https://github.com/Chio-Studios/voer/issues
VersionInfoVersion={#Version}
DefaultDirName={localappdata}\Programs\Voer
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir={#Output}
OutputBaseFilename=Voer-{#Version}-windows-x64-setup
SetupIconFile=..\assets\icons\voer.ico
UninstallDisplayName=Vör
UninstallDisplayIcon={app}\voer.ico
; The app is asked politely below. Windows itself would end it hard after a while.
CloseApplications=no
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[CustomMessages]
en.StillRunning=Vör is still running, or a session is working in it. Please finish there and close Vör, then try again.
de.StillRunning=Vör läuft noch oder eine Session arbeitet darin. Bitte beende dort alles und schließe Vör, dann versuch es noch einmal.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "{#Source}\*"; DestDir: "{app}\voer-program"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "..\assets\icons\voer.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\Vör"; Filename: "{app}\voer-program\Voer.exe"; WorkingDir: "{app}"; IconFilename: "{app}\voer.ico"; AppUserModelID: "de.chio-studios.voer"
Name: "{userdesktop}\Vör"; Filename: "{app}\voer-program\Voer.exe"; WorkingDir: "{app}"; IconFilename: "{app}\voer.ico"; AppUserModelID: "de.chio-studios.voer"; Tasks: desktopicon

[Run]
Filename: "{app}\voer-program\Voer.exe"; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,Vör}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; An update may have brought files the setup does not know.
Type: filesandordirs; Name: "{app}\voer-program"
Type: filesandordirs; Name: "{app}\voer-program.voer-update-new"
Type: filesandordirs; Name: "{app}\voer-program.voer-update-old"
; Only copies of the program. Settings, windows and approvals stay, and nothing outside this folder is touched.
Type: filesandordirs; Name: "{userappdata}\Voer\updates.noindex"
Type: filesandordirs; Name: "{userappdata}\Voer\switch\before"

[Code]
{ The program waits for the end of the running app and answers 0. With a working session the app asks the person first. }
function VoerHasEnded: Boolean;
var
  Program_: String;
  Code: Integer;
begin
  Program_ := ExpandConstant('{app}\voer-program\Voer.exe');
  Result := not FileExists(Program_);
  if not Result then
    Result := Exec(Program_, '--quit', ExpandConstant('{app}'), SW_SHOWNORMAL, ewWaitUntilTerminated, Code) and (Code = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  while not VoerHasEnded do
    if SuppressibleMsgBox(CustomMessage('StillRunning'), mbError, MB_RETRYCANCEL, IDCANCEL) <> IDRETRY then
    begin
      Result := CustomMessage('StillRunning');
      Exit;
    end;
end;

function InitializeUninstall: Boolean;
begin
  Result := True;
  while Result and not VoerHasEnded do
    Result := SuppressibleMsgBox(CustomMessage('StillRunning'), mbError, MB_RETRYCANCEL, IDCANCEL) = IDRETRY;
end;
