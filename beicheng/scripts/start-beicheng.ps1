$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host ""
Write-Host "========================================" -ForegroundColor Yellow
Write-Host "   《北城》西門町 3D 開放世界一鍵啟動器" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Yellow
Write-Host ""

function Refresh-Path {
  $machine = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
  $user = [System.Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$machine;$user"
  $defaultNode = "C:\Program Files\nodejs"
  if ((Test-Path $defaultNode) -and ($env:Path -notlike "*$defaultNode*")) {
    $env:Path = "$defaultNode;$env:Path"
  }
}

function Ensure-Node {
  Refresh-Path
  if ((Get-Command node -ErrorAction SilentlyContinue) -and (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    $ver = (& node -v)
    Write-Host "[1/4] 已偵測到 Node.js ($ver)" -ForegroundColor Green
    return
  }
  Write-Host "[1/4] 未偵測到 Node.js，正在透過 winget 自動安裝 Node.js LTS..." -ForegroundColor Cyan
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Host "找不到 winget，請先至 https://nodejs.org/ 下載並安裝 Node.js LTS 後重新執行。" -ForegroundColor Red
    exit 1
  }
  & winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  Refresh-Path
  if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js 已安裝完成，請重新雙擊啟動器以載入新的系統環境變數。" -ForegroundColor Yellow
    exit 1
  }
  $ver = (& node -v)
  Write-Host "[1/4] Node.js ($ver) 安裝完成！" -ForegroundColor Green
}

function Resolve-AppDir {
  $candidates = @()
  if ($PSScriptRoot) {
    $parent = Split-Path -Parent $PSScriptRoot
    $candidates += $parent
    $candidates += (Join-Path $parent "beicheng")
  }
  $candidates += (Get-Location).Path
  $candidates += (Join-Path (Get-Location).Path "beicheng")
  $candidates += (Join-Path $HOME "Cursor-main\beicheng")
  $candidates += (Join-Path $HOME "Cursor\beicheng")

  foreach ($dir in $candidates) {
    if ($dir -and (Test-Path (Join-Path $dir "package.json")) -and (Test-Path (Join-Path $dir "public\map.json"))) {
      Write-Host "[2/4] 使用本機專案資料夾：$dir" -ForegroundColor Green
      return $dir
    }
  }

  $zipPath = Join-Path $HOME "Cursor-beicheng.zip"
  $targetRoot = Join-Path $HOME "Cursor-main"
  $appDir = Join-Path $targetRoot "beicheng"
  Write-Host "[2/4] 正在下載《北城》最新專案檔案（無需安裝 Git）..." -ForegroundColor Cyan
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri "https://github.com/MarsLin99/Cursor/archive/refs/heads/main.zip" -OutFile $zipPath
  Write-Host "      正在解壓縮至 $HOME ..." -ForegroundColor Cyan
  Expand-Archive -Path $zipPath -DestinationPath $HOME -Force
  Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
  if (-not (Test-Path (Join-Path $appDir "package.json"))) {
    Write-Host "下載或解壓縮失敗，請確認網路連線後再試一次。" -ForegroundColor Red
    exit 1
  }
  Write-Host "[2/4] 專案下載完成：$appDir" -ForegroundColor Green
  return $appDir
}

function Find-RunningOrFreePort {
  for ($p = 5174; $p -le 5184; $p++) {
    try {
      $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$p/" -UseBasicParsing -TimeoutSec 1 -ErrorAction Stop
      if (($resp.Content -match 'id="view"') -and ($resp.Content -match 'id="loading-bar"')) {
        return @{ Running = $true; Port = $p }
      }
    } catch {
      # 該埠非《北城》或未啟動，繼續檢查
    }
  }
  for ($p = 5174; $p -le 5199; $p++) {
    $listener = $null
    try {
      $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
      $listener.Start()
      $listener.Stop()
      return @{ Running = $false; Port = $p }
    } catch {
      if ($listener) { $listener.Stop() }
    }
  }
  return @{ Running = $false; Port = 5174 }
}

Ensure-Node
$appDir = Resolve-AppDir
Set-Location $appDir

$portInfo = Find-RunningOrFreePort
if ($portInfo.Running) {
  $url = "http://127.0.0.1:$($portInfo.Port)"
  Write-Host "[3/4] 偵測到《北城》已在執行中：$url" -ForegroundColor Green
  Write-Host "[4/4] 正在為您開啟瀏覽器..." -ForegroundColor Cyan
  Start-Process $url
  exit 0
}

$needInstall = -not (Test-Path (Join-Path $appDir "node_modules\.bin\vite.cmd"))
if ($needInstall) {
  Write-Host "[3/4] 正在安裝遊戲相依套件（首次執行約需數十秒）..." -ForegroundColor Cyan
  & npm.cmd install
  if ($LASTEXITCODE -ne 0) {
    Write-Host "套件安裝失敗，請檢查上方錯誤訊息。" -ForegroundColor Red
    exit 1
  }
  Write-Host "[3/4] 相依套件安裝完成！" -ForegroundColor Green
} else {
  Write-Host "[3/4] 相依套件已就緒，略過安裝。" -ForegroundColor Green
}

$port = $portInfo.Port
$url = "http://127.0.0.1:$port"
Write-Host "[4/4] 正在啟動《北城》伺服器並自動開啟瀏覽器：$url" -ForegroundColor Green
Write-Host "      （遊玩期間請保持此視窗開啟；關閉此視窗即可停止遊戲伺服器）" -ForegroundColor DarkGray
Write-Host ""

& npx.cmd vite --host 127.0.0.1 --port $port --open
