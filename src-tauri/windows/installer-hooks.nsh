; Included by Tauri's NSIS template before the pages are defined. The macros are
; expanded later, so they can use the template's defines and variables.

; Do not preselect "Run SnapKey Advanced" on the last page.
!define MUI_FINISHPAGE_RUN_NOTCHECKED

; Remove the "Create desktop shortcut" checkbox from the last page.
!macro NSIS_HOOK_PREFINISHPAGE
  !undef MUI_FINISHPAGE_SHOWREADME
  !undef MUI_FINISHPAGE_SHOWREADME_TEXT
  !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
!macroend

; The template always creates a desktop shortcut in silent and passive installs
; (`/NS` would also drop the start menu entry), so remove it afterwards. Updates
; never create one, so anything found then is the user's own.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $ShortcutTargetMatches
    ${If} $ShortcutTargetMatches = 1
      Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}
!macroend

; The template only removes these when "Delete app data" is ticked. The registry
; key and the WebView2 cache hold no user settings, so always remove them. The
; settings in %APPDATA% stay unless the box is ticked.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUKEY}"
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\${BUNDLEID}"
  ${EndIf}
!macroend
