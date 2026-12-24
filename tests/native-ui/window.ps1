# Looks at the window of SnapKey Advanced from the outside. Used by window.ts.
#   window.ps1 state | capture <file.png> | drag @<x,y,dx,dy> | altf4
# Coordinates are physical pixels from the top left corner of the visible window.
param([string]$Action, [string]$Value)
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Drawing; using System.Runtime.InteropServices;
public static class Win {
  public struct RECT { public int L, T, R, B; }
  public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, IntPtr e);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
}
'@
[void][Win]::SetProcessDpiAwarenessContext([IntPtr](-4))
$h = [Win]::FindWindow([NullString]::Value, 'SnapKey Advanced')
if ($h -eq [IntPtr]::Zero) { '{"exists":false}'; exit 0 }
$r = New-Object Win+RECT
[void][Win]::DwmGetWindowAttribute($h, 9, [ref]$r, 16)  # without the invisible borders

switch ($Action) {
  'state' {
    $style = [Win]::GetWindowLong($h, -16)
    [pscustomobject]@{
      exists = $true; visible = [Win]::IsWindowVisible($h)
      maximized = [Win]::IsZoomed($h); minimized = [Win]::IsIconic($h)
      resizable = ($style -band 0x40000) -ne 0
      x = $r.L; y = $r.T; width = $r.R - $r.L; height = $r.B - $r.T
    } | ConvertTo-Json -Compress
  }
  'capture' {
    $o = New-Object Win+RECT
    [void][Win]::GetWindowRect($h, [ref]$o)
    $bitmap = New-Object Drawing.Bitmap ($o.R - $o.L), ($o.B - $o.T)
    $g = [Drawing.Graphics]::FromImage($bitmap)
    $dc = $g.GetHdc(); [void][Win]::PrintWindow($h, $dc, 2); $g.ReleaseHdc($dc)
    # Only the visible part, without the invisible borders for resizing.
    $part = New-Object Drawing.Rectangle ($r.L - $o.L), ($r.T - $o.T), ($r.R - $r.L), ($r.B - $r.T)
    $bitmap.Clone($part, $bitmap.PixelFormat).Save($Value, [Drawing.Imaging.ImageFormat]::Png)
    '{}'
  }
  'drag' {
    # Starts with an @, because PowerShell takes a leading minus for a parameter name.
    $x, $y, $dx, $dy = [int[]]($Value.TrimStart('@') -split ',')
    [void][Win]::SetForegroundWindow($h)
    Start-Sleep -Milliseconds 200
    $old = New-Object Win+POINT
    [void][Win]::GetCursorPos([ref]$old)
    $p = New-Object Win+POINT
    $p.X = $r.L + $x; $p.Y = $r.T + $Y
    [void][Win]::SetCursorPos($p.X, $p.Y)
    Start-Sleep -Milliseconds 150
    # Never press on somebody else's window.
    if ([Win]::GetAncestor([Win]::WindowFromPoint($p), 2) -ne $h) { '{"covered":true}'; exit 0 }
    [Win]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero)
    try {
      Start-Sleep -Milliseconds 250
      foreach ($i in 1..10) {
        [void][Win]::SetCursorPos($p.X + $dx * $i / 10, $p.Y + $dy * $i / 10)
        Start-Sleep -Milliseconds 25
      }
    } finally {
      [Win]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero)
      Start-Sleep -Milliseconds 200
      [void][Win]::SetCursorPos($old.X, $old.Y)
    }
    '{}'
  }
  'altf4' {
    [void][Win]::SetForegroundWindow($h)
    Start-Sleep -Milliseconds 300
    if ([Win]::GetForegroundWindow() -ne $h) { '{"covered":true}'; exit 0 }
    foreach ($k in @(0x12, 0), @(0x73, 0), @(0x73, 2), @(0x12, 2)) {
      [Win]::keybd_event($k[0], 0, $k[1], [IntPtr]::Zero)
    }
    '{}'
  }
}
