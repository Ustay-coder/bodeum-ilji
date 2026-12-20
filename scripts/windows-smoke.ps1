# S8 Windows 실행 점검 (PRD AC-22·AC-23 · Tech Spec I). GitHub Actions windows-latest에서 설치 파일을 만든 뒤 돈다.
# 1) 설치 파일을 조용히 설치 → 현재 사용자 폴더·HKCU에 들어갔는지, 관리자 권한을 요구하지 않는지
# 2) 앱을 띄워 창이 뜨고 암호화 DB·키 파일이 생기는지 (일반 SQLite 머리글이 아닌지)
# 3) 앱과 WebView2 자식 프로세스가 떠 있는 동안 바깥(루프백이 아닌) 연결이 0건인지.
#    예외: 켤 때 업데이트 확인 (GitHub 릴리스의 latest.json, 12-20). GitHub 주소로 간 연결은 따로 세고 실패로 보지 않는다
# 4) 화면 사진을 남긴다. 가상 데이터만 쓰며 실제 학생 정보는 없다.
$ErrorActionPreference = 'Stop'
$out = Join-Path $PWD 'smoke'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$report = New-Object System.Collections.Generic.List[string]
$fail = New-Object System.Collections.Generic.List[string]
function Note($s) { $report.Add($s); Write-Host $s }

# ---- 1. 설치 ----
$setup = Get-ChildItem 'src-tauri/target/release/bundle/nsis/*.exe' | Select-Object -First 1
if (-not $setup) { throw '설치 파일이 없음' }
Note "설치 파일: $($setup.Name) ($([math]::Round($setup.Length / 1MB, 1)) MB)"
$bytes = [System.IO.File]::ReadAllBytes($setup.FullName)
$text = [System.Text.Encoding]::ASCII.GetString($bytes)
if ($text -match 'requestedExecutionLevel\s+level="(\w+)"') {
  Note "설치 파일 권한 요청: $($Matches[1])"
  if ($Matches[1] -ne 'asInvoker') { $fail.Add("설치 파일이 $($Matches[1]) 권한을 요구함") }
} else { Note '설치 파일 권한 요청: 매니페스트에서 찾지 못함' }

$t = [Diagnostics.Stopwatch]::StartNew()
Start-Process -FilePath $setup.FullName -ArgumentList '/S' -Wait
Note "조용히 설치: $([math]::Round($t.Elapsed.TotalSeconds, 1))초"
$exe = Get-ChildItem -Path $env:LOCALAPPDATA -Filter 'bodeum-ilji.exe' -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $exe) { throw '설치된 bodeum-ilji.exe를 LOCALAPPDATA에서 찾지 못함' }
Note "설치 위치: $($exe.DirectoryName.Replace($env:LOCALAPPDATA, '%LOCALAPPDATA%'))"
$hkcu = Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' | Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -like '*보듬일지*' }
$hklm = Get-ChildItem 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue | Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -like '*보듬일지*' }
Note "제거 정보: HKCU $(@($hkcu).Count)개, HKLM $(@($hklm).Count)개"
if (@($hkcu).Count -eq 0) { $fail.Add('현재 사용자(HKCU) 제거 정보가 없음') }
if (@($hklm).Count -gt 0) { $fail.Add('모든 사용자(HKLM)에 설치됨') }

# ---- 2. 실행 ----
$data = Join-Path $env:LOCALAPPDATA 'kr.bodeum.ilji'
$t.Restart()
$app = Start-Process -FilePath $exe.FullName -PassThru
$window = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 500
  $app.Refresh()
  if ($app.MainWindowHandle -ne 0) { $window = $true; break }
}
Note "창 뜸: $window ($([math]::Round($t.Elapsed.TotalSeconds, 1))초)"
if (-not $window) { $fail.Add('창이 30초 안에 뜨지 않음') }

# 자식 프로세스(WebView2)까지 모아 연결을 본다
function Tree($root) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name
  $ids = @($root); $grew = $true
  while ($grew) {
    $grew = $false
    foreach ($p in $all) { if ($ids -contains $p.ParentProcessId -and -not ($ids -contains $p.ProcessId)) { $ids += $p.ProcessId; $grew = $true } }
  }
  return $ids
}
$loop = @('127.0.0.1', '::1', '0.0.0.0', '::')
$seen = @{}
$procNames = @{}
for ($i = 0; $i -lt 40; $i++) {
  $ids = Tree $app.Id
  foreach ($p in Get-Process -Id $ids -ErrorAction SilentlyContinue) { $procNames[$p.ProcessName] = 1 }
  foreach ($c in Get-NetTCPConnection -ErrorAction SilentlyContinue | Where-Object { $ids -contains $_.OwningProcess }) {
    if ($loop -notcontains $c.RemoteAddress -and $c.State -ne 'Listen' -and $c.State -ne 'Bound') {
      $seen["TCP $($c.RemoteAddress):$($c.RemotePort) $($c.State)"] = 1
    }
  }
  foreach ($u in Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Where-Object { $ids -contains $_.OwningProcess }) {
    if ($loop -notcontains $u.LocalAddress) { $seen["UDP 열림 $($u.LocalAddress):$($u.LocalPort)"] = 1 }
  }
  Start-Sleep -Seconds 1
}
Note "살펴본 프로세스: $(($procNames.Keys | Sort-Object) -join ', ')"
# 업데이트 확인 연결: DNS 캐시에서 GitHub 이름으로 받은 주소면 따로 센다
$gh = @{}
foreach ($d in Get-DnsClientCache -ErrorAction SilentlyContinue) {
  if (($d.Entry -match '(^|\.)github\.com$|(^|\.)githubusercontent\.com$') -or ($d.Name -match '(^|\.)github\.com$|(^|\.)githubusercontent\.com$')) {
    if ($d.Data -match '^[0-9a-fA-F:.]+$') { $gh[$d.Data] = $d.Entry }
  }
}
# GitHub가 공개하는 주소 범위(api.github.com/meta)에 들면 업데이트 확인으로 본다 (DNS 캐시에 안 남는 때가 있음)
$ghNets = @()
try {
  $meta = Invoke-RestMethod -Uri 'https://api.github.com/meta' -TimeoutSec 20
  foreach ($k in 'web', 'api', 'pages', 'packages') { foreach ($c in @($meta.$k)) { if ($c) { $ghNets += [System.Net.IPNetwork]::Parse($c) } } }
} catch { Note "GitHub 주소 범위를 받지 못함: $($_.Exception.Message)" }
function IsGitHub($ip) {
  if ($gh.ContainsKey($ip)) { return $true }
  $a = $null
  if (-not [System.Net.IPAddress]::TryParse($ip, [ref]$a)) { return $false }
  if ($a.IsIPv4MappedToIPv6) { $a = $a.MapToIPv4() }
  foreach ($n in $ghNets) { if ($n.BaseAddress.AddressFamily -eq $a.AddressFamily -and $n.Contains($a)) { return $true } }
  return $false
}
$updateConn = @($seen.Keys | Where-Object { $_ -match '^TCP (.+):\d+ ' -and (IsGitHub $Matches[1]) })
foreach ($k in $updateConn) { $seen.Remove($k) }
Note "업데이트 확인 연결(GitHub): $($updateConn.Count)건"
foreach ($k in $updateConn) { Note "  - $k" }
if ($seen.Count -eq 0) { Note '그 밖의 바깥 연결: 0건 (40초 동안 1초마다 확인)' }
else {
  Note "그 밖의 바깥 연결: $($seen.Count)건"
  foreach ($k in $seen.Keys) { Note "  - $k" }
  $fail.Add("바깥 연결 $($seen.Count)건")
}

# 암호화 DB·키 파일
$db = Join-Path $data 'counseling.db'
$key = Join-Path $data 'db.key'
Note "데이터 폴더: %LOCALAPPDATA%\kr.bodeum.ilji, DB $(Test-Path $db), 키 $(Test-Path $key)"
if (-not (Test-Path $db) -or -not (Test-Path $key)) { $fail.Add('DB 또는 키 파일이 생기지 않음') }
else {
  $fs = [System.IO.File]::Open($db, 'Open', 'Read', 'ReadWrite')
  $head = New-Object byte[] 16; [void]$fs.Read($head, 0, 16); $fs.Close()
  $plain = [System.Text.Encoding]::ASCII.GetString($head, 0, 15) -eq 'SQLite format 3'
  Note "DB 머리글이 일반 SQLite인가: $plain"
  if ($plain) { $fail.Add('DB가 암호화되지 않음') }
}

# ---- 3. 화면 사진 ----
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save((Join-Path $out 'first-run.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Note "화면 사진: smoke/first-run.png ($($b.Width)x$($b.Height))"

Stop-Process -Id (Tree $app.Id) -Force -ErrorAction SilentlyContinue

$md = @('## S8 Windows 실행 점검', '') + ($report | ForEach-Object { "- $_" })
if ($fail.Count) { $md += @('', '**실패:** ' + ($fail -join ', ')) } else { $md += @('', '**모두 통과**') }
$md | Out-File -FilePath (Join-Path $out 'report.md') -Encoding utf8
if ($env:GITHUB_STEP_SUMMARY) { $md | Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8 }
if ($fail.Count) { Write-Error ("실패: " + ($fail -join ', ')) }
