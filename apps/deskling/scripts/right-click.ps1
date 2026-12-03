param(
  [Parameter(Mandatory = $true)][int]$X,
  [Parameter(Mandatory = $true)][int]$Y
)

# Right-click at a physical screen point (for the Deskling context menu).
Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class RClick {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
"@

[RClick]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
[RClick]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
[RClick]::SetCursorPos($X, $Y) | Out-Null
Start-Sleep -Milliseconds 150
[RClick]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[RClick]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
Write-Output "right-clicked $X,$Y"
