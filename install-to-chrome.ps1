<#
    把构建好的插件装进本机日常使用的 Chrome。

    背景：Chrome 137 之后 --load-extension 命令行开关已被移除，命令行挂载插件的路子失效。
    目前唯一能自动安装的官方通道是 DevTools 协议里的 Extensions.loadUnpacked，
    而该命令要求 Chrome 启动时携带 --enable-unsafe-extension-debugging。
    所以本脚本的流程是：关掉 Chrome -> 带调试参数重启 -> 通过 CDP 安装 -> 关掉 -> 正常重启。

    用法：
        双击 install-to-chrome.cmd
        或在终端执行： powershell -ExecutionPolicy Bypass -File .\install-to-chrome.ps1

    参数：
        -ExtensionPath  插件目录，默认 output\chrome-mv3
        -DebugPort      临时调试端口，默认 9444（被占用时自动换端口）
        -Force          跳过关闭 Chrome 前的确认
        -NoRelaunch     安装完成后不自动重新打开 Chrome
#>

[CmdletBinding()]
param(
    [string]$ExtensionPath = (Join-Path $PSScriptRoot "output\chrome-mv3"),
    [int]$DebugPort = 9444,
    [switch]$Force,
    [switch]$NoRelaunch
)

$ErrorActionPreference = "Stop"

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "    [OK] $msg" -ForegroundColor Green }
function Write-Err($msg)  { Write-Host "    [!!] $msg" -ForegroundColor Red }

function Stop-ChromeProcess([switch]$Force) {
    # taskkill 只要有一个进程终止不了就会返回非零并写 stderr，
    # 在 $ErrorActionPreference = "Stop" 下这会让脚本直接崩在清理阶段，
    # 导致后面「重新打开 Chrome」和成功提示都不执行。清理属于 best-effort，吞掉错误。
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        if ($Force) { & taskkill /F /IM chrome.exe 2>&1 | Out-Null }
        else        { & taskkill /IM chrome.exe 2>&1 | Out-Null }
    } catch {
        # 忽略
    } finally {
        $ErrorActionPreference = $prev
    }
}

# ---------- 1. 定位 Chrome ----------
Write-Step "定位 Chrome"
$candidates = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$chrome = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { Write-Err "找不到 chrome.exe，请手动指定路径"; exit 1 }
Write-Ok $chrome

# ---------- 2. 校验插件目录 ----------
Write-Step "校验插件目录"
# 先 Test-Path 再 Resolve-Path：Resolve-Path 遇到不存在的路径会直接抛异常，
# 在 Stop 模式下会打印一坨红字，而不是下面这句友好提示。
if (-not (Test-Path $ExtensionPath)) {
    Write-Err "目录不存在：$ExtensionPath"
    Write-Host "    请先在项目根目录执行 pnpm build 生成 output\chrome-mv3" -ForegroundColor Yellow
    exit 1
}
$ExtensionPath = (Resolve-Path $ExtensionPath).Path
if (-not (Test-Path (Join-Path $ExtensionPath "manifest.json"))) {
    Write-Err "$ExtensionPath 下没有 manifest.json，请先执行 pnpm build"
    exit 1
}
Write-Ok $ExtensionPath

# ---------- 3. 选一个空闲端口 ----------
function Test-PortFree([int]$Port) {
    try {
        $c = New-Object System.Net.Sockets.TcpClient
        $iar = $c.BeginConnect("127.0.0.1", $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(300)) { $c.Close(); return $true }
        $c.Close(); return $false
    } catch { return $true }
}

Write-Step "选择调试端口"
$port = $DebugPort
while (-not (Test-PortFree $port)) { $port++ }
if ($port -ne $DebugPort) { Write-Ok "端口 $DebugPort 被占用，改用 $port" } else { Write-Ok "端口 $port" }

# ---------- 4. 关闭正在运行的 Chrome ----------
Write-Step "关闭正在运行的 Chrome"
$running = Get-Process chrome -ErrorAction SilentlyContinue
if ($running) {
    if (-not $Force) {
        Write-Host "    检测到 Chrome 正在运行，$($running.Count) 个进程。" -ForegroundColor Yellow
        Write-Host "    继续将关闭它，未保存的表单内容会丢失，标签页通常能恢复。" -ForegroundColor Yellow
        $ans = Read-Host "    确认继续？(y/N)"
        if ($ans -ne "y") { Write-Host "已取消。"; exit 0 }
    }
    # 先温和关闭，等最多 8 秒，不行再强杀
    Stop-ChromeProcess
    $deadline = (Get-Date).AddSeconds(8)
    while ((Get-Date) -lt $deadline) {
        if (-not (Get-Process chrome -ErrorAction SilentlyContinue)) { break }
        Start-Sleep -Milliseconds 400
    }
    if (Get-Process chrome -ErrorAction SilentlyContinue) {
        Write-Ok "仍有残留进程，强制结束"
        Stop-ChromeProcess -Force
        Start-Sleep -Seconds 2
    }
    Write-Ok "Chrome 已关闭"
} else {
    Write-Ok "Chrome 未在运行"
}

# ---------- 5. CDP 调用封装 ----------
function Invoke-CdpCommand {
    param(
        [System.Net.WebSockets.ClientWebSocket]$Socket,
        [int]$CallId,
        [string]$Method,
        $Params
    )
    $payload = @{ id = $CallId; method = $Method; params = $Params } | ConvertTo-Json -Depth 10 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
    $seg = New-Object System.ArraySegment[byte] -ArgumentList @(, $bytes)
    $Socket.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, [System.Threading.CancellationToken]::None).Wait() | Out-Null

    $buffer = New-Object byte[] 65536
    while ($true) {
        $mem = New-Object System.IO.MemoryStream
        do {
            $res = $Socket.ReceiveAsync(
                (New-Object System.ArraySegment[byte] -ArgumentList @(, $buffer)),
                [System.Threading.CancellationToken]::None).Result
            $mem.Write($buffer, 0, $res.Count)
        } while (-not $res.EndOfMessage)
        $text = [System.Text.Encoding]::UTF8.GetString($mem.ToArray())
        $obj = $text | ConvertFrom-Json
        if ($obj.id -eq $CallId) { return $obj }
    }
}

$tempProc = $null
try {
    # ---------- 6. 带调试参数启动 Chrome ----------
    Write-Step "以调试模式启动 Chrome（端口 $port）"
    $args = @(
        "--remote-debugging-port=$port",
        "--remote-debugging-address=127.0.0.1",
        "--enable-unsafe-extension-debugging"
    )
    $tempProc = Start-Process -FilePath $chrome -ArgumentList $args -PassThru
    Write-Ok "已启动"

    # ---------- 7. 等待 DevTools 端点就绪 ----------
    Write-Step "等待 DevTools 端点就绪"
    $wsUrl = $null
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline) {
        try {
            $v = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/version" -TimeoutSec 2
            $wsUrl = $v.webSocketDebuggerUrl
            if ($wsUrl) { break }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $wsUrl) { throw "DevTools 端点在 30 秒内没有就绪" }
    Write-Ok $wsUrl

    # ---------- 8. 安装插件 ----------
    Write-Step "安装插件（Extensions.loadUnpacked）"
    $ws = New-Object System.Net.WebSockets.ClientWebSocket
    $ws.ConnectAsync([Uri]$wsUrl, [System.Threading.CancellationToken]::None).Wait() | Out-Null
    $resp = Invoke-CdpCommand -Socket $ws -CallId 1 -Method "Extensions.loadUnpacked" -Params @{ path = $ExtensionPath }
    $ws.Dispose()

    if ($resp.error) {
        throw "CDP 返回错误： $($resp.error.message)"
    }
    if (-not $resp.result.id) {
        throw "CDP 没有返回扩展 id，响应： $($resp | ConvertTo-Json -Depth 5 -Compress)"
    }
    Write-Ok "扩展已装入，id = $($resp.result.id)"

} catch {
    Write-Err $_.Exception.Message
    Write-Host ""
    Write-Host "安装失败，Chrome 仍会被关闭，可用下面的命令手动恢复：" -ForegroundColor Yellow
    Write-Host "    `"$chrome`"" -ForegroundColor Yellow
    exit 1
} finally {
    # ---------- 9. 关掉带调试参数的临时实例 ----------
    Write-Step "关闭临时实例"
    Stop-ChromeProcess -Force
    Start-Sleep -Seconds 2
    Write-Ok "已关闭（调试端口不再监听）"
}

# ---------- 10. 正常方式重新打开 Chrome ----------
if (-not $NoRelaunch) {
    Write-Step "重新打开 Chrome"
    Start-Process -FilePath $chrome | Out-Null
    Write-Ok "完成"
}

Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host " 插件已装入日常 Chrome" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host ""
Write-Host "下一步：打开抖音的视频页或博主主页，页面右侧应该出现插件按钮。"
Write-Host "如果想核对：chrome://extensions/ 里能看到「社媒助手（开源版）」。"
Write-Host "若要回退，直接在同一个页面点「移除」即可。"
Write-Host ""
Write-Host "以后改了代码重新构建后，重跑本脚本即可覆盖更新。"
