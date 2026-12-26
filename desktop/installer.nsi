; BeatLy installer for Windows. Installs for the current person only, so it needs no administrator.
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
Name "BeatLy"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\BeatLy"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\BeatLy.exe"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!define REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\BeatLy"
Section
  SetOutPath "$INSTDIR"
  ; an update starts while BeatLy is still closing, so give it a moment
  StrCpy $1 0
  wait:
    IfFileExists "$INSTDIR\BeatLy.exe" 0 free
    ClearErrors
    FileOpen $0 "$INSTDIR\BeatLy.exe" a
    IfErrors 0 closed
    IntOp $1 $1 + 1
    IntCmp $1 60 free
    Sleep 500
    Goto wait
  closed:
    FileClose $0
  free:
  ClearErrors
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall BeatLy.exe"
  CreateShortcut "$SMPROGRAMS\BeatLy.lnk" "$INSTDIR\BeatLy.exe"
  CreateShortcut "$DESKTOP\BeatLy.lnk" "$INSTDIR\BeatLy.exe"
  WriteRegStr HKCU "${REG}" "DisplayName" "BeatLy"
  WriteRegStr HKCU "${REG}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${REG}" "Publisher" "BeatLy"
  WriteRegStr HKCU "${REG}" "DisplayIcon" "$INSTDIR\BeatLy.exe"
  WriteRegStr HKCU "${REG}" "UninstallString" '"$INSTDIR\Uninstall BeatLy.exe"'
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/REOPEN" $1
  IfErrors +2
  Exec '"$INSTDIR\BeatLy.exe"'
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\BeatLy.lnk"
  Delete "$DESKTOP\BeatLy.lnk"
  ; only the program's own files; songs and settings stay in AppData\Roaming\BeatLy
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.dat"
  Delete "$INSTDIR\*.json"
  Delete "$INSTDIR\LICENSE*"
  Delete "$INSTDIR\version"
  Delete "$INSTDIR\BeatLy.exe"
  Delete "$INSTDIR\Uninstall BeatLy.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${REG}"
SectionEnd
