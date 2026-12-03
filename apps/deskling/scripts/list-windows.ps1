Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class DesklingWindows {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr hWnd, StringBuilder text, int max);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$procId = (Get-Process deskling -ErrorAction Stop | Select-Object -First 1).Id
$out = New-Object System.Collections.Generic.List[string]
[DesklingWindows]::EnumWindows({
  param($h, $l)
  $p = 0
  [DesklingWindows]::GetWindowThreadProcessId($h, [ref]$p) | Out-Null
  if ($p -eq $procId) {
    $title = New-Object System.Text.StringBuilder 256
    [DesklingWindows]::GetWindowText($h, $title, 256) | Out-Null
    $class = New-Object System.Text.StringBuilder 256
    [DesklingWindows]::GetClassName($h, $class, 256) | Out-Null
    $r = New-Object DesklingWindows+RECT
    [DesklingWindows]::GetWindowRect($h, [ref]$r) | Out-Null
    $visible = [DesklingWindows]::IsWindowVisible($h)
    $out.Add("$h visible=$visible class=$($class.ToString()) title=[$($title.ToString())] rect=$($r.Left),$($r.Top),$($r.Right),$($r.Bottom)")
  }
  return $true
}, [IntPtr]::Zero) | Out-Null
$out
