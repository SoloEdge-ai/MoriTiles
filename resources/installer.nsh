!macro customCheckAppRunning
  ${If} ${Silent}
    Sleep 1200
  ${EndIf}
  ${nsProcess::FindProcess} "MoriTiles.exe" $0
  ${nsProcess::Unload}
  ${If} $0 == 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "Please exit MoriTiles and close its MCP sessions before continuing." /SD IDOK
    SetErrorLevel 3
    Abort
  ${EndIf}
!macroend

!macro customInit
  ${If} ${FileExists} "$INSTDIR\MoriTiles.exe"
    ExecWait '"$INSTDIR\MoriTiles.exe" --prepare-update ${VERSION}' $0
    ${If} $0 != 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "Backup failed or this installer is older. Your data was not replaced." /SD IDOK
      SetErrorLevel 4
      Abort
    ${EndIf}
  ${EndIf}
!macroend
