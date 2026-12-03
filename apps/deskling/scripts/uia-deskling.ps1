param(
  [string]$Cmd = "dump",
  [string]$NameHex = "",
  [string]$Value = "",
  [int]$X = -1,
  [int]$Y = -1
)

# UI Automation helper for the Deskling WebView2 window.
# ASCII-only on purpose: pass Chinese labels as UTF-16 hex code units, e.g.
#   聊天 -> "804A 5929", 发送 -> "53D1 9001", 退出 -> "9000 51FA".
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class DesklingMouse {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
}
"@
[DesklingMouse]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
[DesklingMouse]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null

$name = ""
if ($NameHex) {
  $name = -join ($NameHex.Trim().Split(' ') | Where-Object { $_ } | ForEach-Object { [char][Convert]::ToInt32($_, 16) })
}

function Get-PetWindow {
  $proc = Get-Process deskling -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $proc) { throw "deskling process not running" }
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $cond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $proc.Id)
  $win = $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
  if (-not $win) {
    $win = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
  }
  if (-not $win) { throw "deskling window not found" }
  return $win
}

function Invoke-At($x, $y) {
  [DesklingMouse]::SetCursorPos([int]$x, [int]$y) | Out-Null
  Start-Sleep -Milliseconds 120
  [DesklingMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 60
  [DesklingMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
}

$win = Get-PetWindow

switch ($Cmd) {
  "dump" {
    $all = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    for ($i = 0; $i -lt $all.Count -and $i -lt 400; $i++) {
      $e = $all.Item($i)
      $r = $e.Current.BoundingRectangle
      $n = $e.Current.Name
      $t = $e.Current.ControlType.ProgrammaticName
      if (-not $n -and $t -notmatch "Edit|Button|Text") { continue }
      if ($r.Width -le 0 -or $r.Height -le 0) { continue }
      "{0}|{1}|{2}|{3},{4},{5},{6}" -f $i, $t, $n, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height
    }
  }
  "click" {
    $cond = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::NameProperty, $name)
    $el = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
    if (-not $el) { "not found: $name"; exit 1 }
    try {
      $pattern = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
      $pattern.Invoke()
      "invoked: $name"
    } catch {
      $r = $el.Current.BoundingRectangle
      Invoke-At ($r.X + $r.Width / 2) ($r.Y + $r.Height / 2)
      "clicked: $name at $([int]($r.X + $r.Width / 2)),$([int]($r.Y + $r.Height / 2))"
    }
  }
  "settext" {
    $cond = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
      [System.Windows.Automation.ControlType]::Edit)
    $edits = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
    $el = $null
    for ($i = 0; $i -lt $edits.Count; $i++) {
      $candidate = $edits.Item($i)
      $r = $candidate.Current.BoundingRectangle
      if ($r.Width -gt 0 -and $r.Height -gt 0) { $el = $candidate }
    }
    if (-not $el) { "no visible edit"; exit 1 }
    try {
      $vp = $el.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
      $vp.SetValue($Value)
      "set text on: $($el.Current.Name)"
    } catch {
      $el.SetFocus()
      Start-Sleep -Milliseconds 150
      [System.Windows.Forms.SendKeys]::SendWait($Value)
      "sent keys"
    }
  }
  "read" {
    $all = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    for ($i = 0; $i -lt $all.Count -and $i -lt 400; $i++) {
      $e = $all.Item($i)
      $r = $e.Current.BoundingRectangle
      $n = $e.Current.Name
      $t = $e.Current.ControlType.ProgrammaticName
      if ($r.Width -le 0 -or $r.Height -le 0) { continue }
      if ($t -match "Text|Edit" -and $n) { "{0}|{1}" -f $t, $n }
    }
  }
  "rightclick" {
    [DesklingMouse]::SetCursorPos($X, $Y) | Out-Null
    Start-Sleep -Milliseconds 150
    [DesklingMouse]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 60
    [DesklingMouse]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
    "right-clicked $X,$Y"
  }
  default { "unknown cmd $Cmd" }
}
