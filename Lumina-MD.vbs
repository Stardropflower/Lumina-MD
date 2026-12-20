' Lumina MD Silent Desktop Launcher (Zero Console Window)
' Supports double-clicking directly, Explorer context menu, file association, or drag-and-drop.
Option Explicit

Dim fso, shell, scriptDir, serverScript, nodeExe, arg, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
serverScript = fso.BuildPath(scriptDir, "server.js")

' Resolve node.exe reliably even if Explorer has a minimal PATH
nodeExe = "node"
If fso.FileExists("L:\nodejs\node.exe") Then
  nodeExe = """L:\nodejs\node.exe"""
ElseIf fso.FileExists("C:\Program Files\nodejs\node.exe") Then
  nodeExe = """C:\Program Files\nodejs\node.exe"""
End If

cmd = nodeExe & " """ & serverScript & """ --open"
If WScript.Arguments.Count > 0 Then
  arg = WScript.Arguments(0)
  If Len(arg) > 0 Then
    cmd = cmd & " """ & arg & """"
  End If
End If

' 0 = hide console window, False = do not block caller
shell.Run cmd, 0, False
