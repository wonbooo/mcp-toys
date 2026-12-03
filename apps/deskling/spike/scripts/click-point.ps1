param(
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y,
  [string]$Expect = "Notepad"
)

# 点一下屏幕上的 (X,Y)，然后报告前台窗口。
# 用法：先开一个铺满屏幕的记事本垫在宠物窗下面，再点宠物窗的透明余量；
# 如果前台变成记事本，说明点击穿透生效。

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class Win32Click {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT pt);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }
}
"@

# 物理像素坐标：进程/线程都要 per-monitor aware，否则 SetCursorPos 会被系统再乘一次缩放。
[Win32Click]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
[Win32Click]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
[Win32Click]::SetCursorPos($X, $Y) | Out-Null
Start-Sleep -Milliseconds 120
$pt = New-Object Win32Click+POINT
[Win32Click]::GetCursorPos([ref]$pt) | Out-Null
Write-Output "cursorAfter=$($pt.X),$($pt.Y) want=$X,$Y"
Start-Sleep -Milliseconds 80
[Win32Click]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[Win32Click]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 450

$hwnd = [Win32Click]::GetForegroundWindow()
[uint32]$procId = 0
[Win32Click]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
$proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
$title = New-Object System.Text.StringBuilder 256
[Win32Click]::GetWindowText($hwnd, $title, 256) | Out-Null

$name = if ($proc) { $proc.ProcessName } else { "?" }
$line = "foreground=$name title=$($title.ToString()) pid=$procId point=$X,$Y"
Write-Output $line

if ($name -like "*$Expect*") { exit 0 } else { exit 1 }
