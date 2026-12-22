@echo off
setlocal
set "SELF=%~f0"
set "QUIET=%~1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = [IO.File]::ReadAllText($env:SELF, [Text.Encoding]::UTF8); & ([scriptblock]::Create($s.Substring($s.IndexOf('#P' + 'S#'))))"
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" if /i not "%QUIET%"=="/q" pause
exit /b %CODE%

#PS# 以下是 PowerShell，上面的 cmd 只負責叫它（cmd 那段不要寫中文，會被當成別的編碼）
# 把 index.html 和它載入的程式合成一個檔：分享\逐日.html。複製那一個檔給別人就能玩（見 開發筆記 D016）
# 雙擊執行，做完會打開資料夾並選好檔案；加 /q 就不開資料夾、失敗也不停下來（給測試用）
$ErrorActionPreference = 'Stop'
try {
  $root = Split-Path $env:SELF
  $utf8 = New-Object Text.UTF8Encoding $false
  $html = [IO.File]::ReadAllText("$root\index.html", $utf8)
  $want = [regex]::Matches($html, '<script').Count
  $done = New-Object Collections.Generic.List[string]
  $html = [regex]::Replace($html, '<script src="([^"]+)"></script>', [Text.RegularExpressions.MatchEvaluator] {
    param($m)
    $f = $m.Groups[1].Value
    $js = [IO.File]::ReadAllText("$root\$f", $utf8)
    $done.Add($f)
    "<script>`n" + $js.Replace('</script', '<\/script') + "`n</script>"      # 程式裡萬一有 </script 會提早結束
  })
  if ($done.Count -eq 0 -or $done.Count -ne $want) { throw "index.html 有 $want 個 script，只合進 $($done.Count) 個" }

  $dir = "$root\分享"
  $out = "$dir\逐日.html"
  [void][IO.Directory]::CreateDirectory($dir)
  [IO.File]::WriteAllText($out, $html, $utf8)
  Write-Host "完成：$out（合進 $($done.Count) 個程式檔，$([Math]::Round((Get-Item $out).Length / 1MB, 2)) MB）"
  if ($env:QUIET -ne '/q') { Start-Process explorer.exe "/select,`"$out`"" }
  exit 0
} catch {
  Write-Host "打包失敗：$($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
