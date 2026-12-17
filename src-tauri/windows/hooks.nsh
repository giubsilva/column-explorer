; Column Explorer installer: offer Ctrl+Alt+E to open the app.
; The key is set on the app's Start menu shortcut, so Windows handles it with nothing
; running in the background. Same setting as the app's View > "Open with Ctrl+Alt+E"
; (src/hotkey.rs). The answer is remembered, so updates don't ask again.

!define CE_OLD_WINE "Software\Classes\CLSID\{52205fd8-5dfb-447d-801a-d0b52f2e83e1}"

!macro NSIS_HOOK_POSTINSTALL
  ClearErrors
  ReadRegDWORD $0 HKCU "Software\Column Explorer" "Hotkey"
  IfErrors ce_key_ask
  IntCmp $0 1 ce_key_on ce_key_done ce_key_done
  ce_key_ask:
    MessageBox MB_YESNO|MB_ICONQUESTION "Open Column Explorer with Ctrl+Alt+E?$\n$\nYou can turn this off any time in Column Explorer (View menu)." /SD IDNO IDYES ce_key_on
    WriteRegDWORD HKCU "Software\Column Explorer" "Hotkey" 0
    Goto ce_key_done
  ce_key_on:
    WriteRegDWORD HKCU "Software\Column Explorer" "Hotkey" 1
    ; Put the key on the Start menu shortcut (the app also does this when it starts).
    IfFileExists "$SMPROGRAMS\${PRODUCTNAME}.lnk" 0 ce_key_done
      CreateShortCut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${MAINBINARYNAME}.exe" 0 SW_SHOWNORMAL "CONTROL|ALT|E"
  ce_key_done:
  ; The earlier Windows+E setting doesn't work on current Windows 11: remove it if it's ours.
  ReadRegStr $1 HKCU "${CE_OLD_WINE}\shell\opennewwindow\command" ""
  StrCmp $1 '"$INSTDIR\${MAINBINARYNAME}.exe"' 0 ce_old_keep
    DeleteRegKey HKCU "${CE_OLD_WINE}\shell\opennewwindow"
    DeleteRegKey /ifempty HKCU "${CE_OLD_WINE}\shell"
    DeleteRegKey /ifempty HKCU "${CE_OLD_WINE}"
  ce_old_keep:
!macroend

; Uninstall, step 1: turn instant search off. Its helper runs with admin rights from Program
; Files, so removing it needs one admin prompt, and only when the task exists. Not for
; updates or silent uninstalls: then the helper removes itself at the next sign-in, when it
; finds the app's exe gone (src-tauri/src/search/helper.rs). Runs before the files go.
!macro NSIS_HOOK_PREUNINSTALL
  Push $R8
  Push $R9
  ${If} $UpdateMode <> 1
    IfSilent ce_helper_done
    nsExec::ExecToStack '"$SYSDIR\schtasks.exe" /Query /TN "Column Explorer Search"'
    Pop $R8
    Pop $R9
    StrCmp $R8 "0" 0 ce_helper_done
      ExecShellWait "runas" "$INSTDIR\${MAINBINARYNAME}.exe" "--uninstall-search-helper" SW_HIDE
  ${EndIf}
  ce_helper_done:
  Pop $R9
  Pop $R8
!macroend

; Uninstall, step 2: remove the "Keep ready in the background" sign-in entry (Settings → Start-up).
; After an update the app adds it back the next time it starts, if the setting is on.
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Column Explorer"
!macroend
