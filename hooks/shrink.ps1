param([string]$In, [int]$MaxBytes)
$OutDir = Join-Path $env:TEMP 'claude-inline-images'

# Prints one line of JSON: { path, mime, w, h } for a copy of $In small enough to
# draw inline, or { error } when it cannot be read or made small enough.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Emit($o) { Write-Output ($o | ConvertTo-Json -Compress) }

try {
  $info = Get-Item -LiteralPath $In
  $ext = $info.Extension.ToLowerInvariant()
  $mimes = @{ '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.gif' = 'image/gif'; '.bmp' = 'image/bmp' }

  $src = [System.Drawing.Image]::FromFile($info.FullName)
  try {
    $w = $src.Width; $h = $src.Height

    # Small enough already: draw the original, untouched.
    if ($info.Length -le $MaxBytes -and $mimes.ContainsKey($ext)) {
      Emit @{ path = $info.FullName; mime = $mimes[$ext]; w = $w; h = $h }
      return
    }

    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
    $stem = $info.BaseName + '-' + $info.LastWriteTimeUtc.Ticks + '-' + $info.Length
    $jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }

    foreach ($target in @(1400, 1200, 1000, 900, 800, 700, 600, 500, 400)) {
      if ($target -gt $w) { continue }
      $tw = $target; $th = [int][Math]::Round($h * $tw / $w)
      $bmp = New-Object System.Drawing.Bitmap $tw, $th
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.DrawImage($src, 0, 0, $tw, $th)
      $g.Dispose()
      try {
        # Screenshots of flat UI are often smaller and sharper as PNG; photos as JPEG.
        $png = Join-Path $OutDir ($stem + '-' + $tw + '.png')
        $bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
        if ((Get-Item -LiteralPath $png).Length -le $MaxBytes) {
          Emit @{ path = $png; mime = 'image/png'; w = $tw; h = $th }
          return
        }
        Remove-Item -LiteralPath $png
        foreach ($q in @(85, 70, 55)) {
          $jpg = Join-Path $OutDir ($stem + '-' + $tw + '-q' + $q + '.jpg')
          $params = New-Object System.Drawing.Imaging.EncoderParameters 1
          $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$q)
          $bmp.Save($jpg, $jpegCodec, $params)
          if ((Get-Item -LiteralPath $jpg).Length -le $MaxBytes) {
            Emit @{ path = $jpg; mime = 'image/jpeg'; w = $tw; h = $th }
            return
          }
          Remove-Item -LiteralPath $jpg
        }
      } finally { $bmp.Dispose() }
    }
    Emit @{ error = 'too large to draw inline' }
  } finally { $src.Dispose() }
} catch {
  Emit @{ error = $_.Exception.Message }
}
