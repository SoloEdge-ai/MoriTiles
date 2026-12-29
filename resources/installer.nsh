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

; Apply the default once, including upgrades from versions without login startup.
; A missing Run value after that can mean the user explicitly opted out.
!macro customInstall
  ReadRegDWORD $0 HKCU "Software\SoloEdge-ai\MoriTiles" "LoginInitialized"
  ${If} $0 != 1
    ClearErrors
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MoriTiles" '"$appExe" --login'
    ${IfNot} ${Errors}
      WriteRegDWORD HKCU "Software\SoloEdge-ai\MoriTiles" "LoginInitialized" 1
    ${EndIf}
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MoriTiles"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "MoriTiles"
    DeleteRegValue HKCU "Software\SoloEdge-ai\MoriTiles" "LoginInitialized"
    DeleteRegKey /ifempty HKCU "Software\SoloEdge-ai\MoriTiles"
    ClearErrors
  ${EndIf}
!macroend
