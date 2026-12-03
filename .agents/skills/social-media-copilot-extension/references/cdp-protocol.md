# Chrome 扩展部署 · CDP 协议细节

排查「装不上 / 找不到 target / 连不上」时读这份。

## 持久安装：UI 加载实测持久，其余方式未确证或已失效

| 方式 | 持久？ | 说明 |
|---|---|---|
| `chrome://extensions` → 「加载未打包的扩展程序」 | ✅ 实测持久 | `location: 4` 记录写入 `Secure Preferences`，正常重启后卡片仍在、按钮正常注入 |
| CDP `Extensions.loadUnpacked` | ⚠️ 未确证 | 曾断言「重启即失效」，但该结论的证据通道被污染（见下节），**勿引用** |
| `chrome.exe --load-extension` | ❌ Chrome 137+ 已移除 | 参数会被忽略 |

实测（2026-11-28）：通过 UI 加载后，`Secure Preferences` 的 `extensions.settings`
出现扩展 ID（`location: 4`），此后多次正常重启 Chrome，扩展卡片一直在、
抖音页面按钮正常注入（纯截图验证，无调试端口）。

**已证实的持久安装通道只有 UI 加载这一条**（可自动化，见下节）。
`loadUnpacked` 是否持久未经干净通道验证——需要装一个长期使用的扩展时，别赌它。

### ⚠️ 先自证测量通道干净，再断言外部状态

本技能最贵的一课：曾花数小时断言「重启后扩展不加载」，根因是
**测量工具本身坏了**——启动调试实例时 `--user-data-dir` 的路径含空格被拆分
（详见下文 `http://data/` 一节），Chrome 实际跑在一个新建的空 profile 上。
所有「扩展没加载」的证据都来自这个错误对象。

规则：
- 断言「X 没生效」之前，先确认测量通道指向正确的对象
- 铁证特征：target 列表出现 `http://data/` 页面 = user-data-dir 被拆分中招
- 换了干净的验证方式（正常启动 + 截图）后，同一扩展「一直都在」

### UI 加载是可以自动化的（2026-11-28 实测成功）

`chrome://extensions` 的页面内容**不暴露给 JS**：
递归穿透所有 shadow root 找不到 `extensions-item`，`extensions-manager` 的 shadow root
在 CDP 下读不到内容（`devMode` 也是 undefined）。

**但可以纯靠屏幕坐标 + 系统级自动化完成**：

1. 激活 Chrome 窗口（`SetWindowPos` 置顶 + `SetForegroundWindow`）
2. 用 `PrintWindow` 抓窗口内容图，**从图上量按钮坐标**（不要盲试）
3. 鼠标点击「加载未打包的扩展程序」
4. 系统目录选择器弹出后：
   - **不要往「文件夹名」框里填完整路径** —— Chrome 会把它当文件夹名，
     在 OneDrive 重定向下变成 `~\OneDrivePictures`，报「清单文件缺失或不可读取」
   - 正确做法：`Alt+D` 聚焦**地址栏**，粘贴完整路径，`Enter` 导航进该目录
   - 此时「文件夹名」框显示的是当前目录名，直接点「选择文件夹」即可
5. 「选择文件夹」按钮在 UIA 树里是 `ControlType.Pane` 且 `AutomationId` 为 `1`
   （`2` 是「取消」）。Windows 11 的新选择器把它画在 DirectUI 层，
   `LegacyIAccessible` 模式不可用，只能按 UIA 给出的真实矩形点击。

### 定位元素用 UIA，不要盲试坐标

UI Automation 能拿到 Windows 11 各类自绘控件的真实屏幕矩形：

```powershell
$el = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
$cond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::Pane)
foreach ($p in $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)) {
  Write-Output ($p.Current.AutomationId + ' ' + $p.Current.BoundingRectangle)
}
```

⚠️ **UIA 返回的坐标和 `GetWindowRect` 可能不在同一个 DPI 空间**，
实测两者相差近一倍（对话框 rect 916x772，UIA 里「选择文件夹」却在 1112,1082）。
以 **UIA 的矩形为准**——那是控件自己的真实位置。

### 别盲点坐标

盲试坐标失败时不要换个坐标再试——先截图看清状态。
2026-11-28 的教训：连续盲点导致把用户的 Chrome 窗口拖到屏幕左上角、
反复弹出错误对话框、打开了开发者模式，把桌面搞得一片狼藉。
正确顺序是：**截图 → 从图上量 → 点一次 → 再截图确认**。

### DPI 感知必须开

`GetWindowRect` 在未开 DPI 感知时返回**逻辑坐标**，而 `SetCursorPos` 要物理坐标，
两者混用会点偏。PowerShell 脚本开头加：

```powershell
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class Dpi {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  public static void Enable() { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
}
"@
[Dpi]::Enable()
```

### 用 PrintWindow 抓窗口，不要截全屏

全屏 `CopyFromScreen` 在非交互会话里抓到的是黑屏或其他窗口。
`PrintWindow(hwnd, hdc, 2)` 能直接抓指定窗口内容，坐标与窗口一一对应：

```powershell
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc(); [Win]::PrintWindow($hwnd, $hdc, 2); $g.ReleaseHdc($hdc)
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
```

### MV3 的 service worker 会被回收

空闲约 23 秒后 SW 就消失，`Target.getTargets` 找不到它。
这**不代表扩展没装**——判定扩展是否加载要看：
`Secure Preferences` 的 `extensions.settings`（持久化记录）、
`Local Extension Settings` 目录（运行过的痕迹）、
以及页面上 content script 是否注入（`document.querySelector('扩展的宿主标签')`）。

验证注入**不要依赖 SW**，直接看页面 DOM。

### 零点击验证方案：截图确认注入（2026-11-28 实测成功）

不想开调试端口、不想点任何东西时，用这套只读流程验证扩展在真实浏览器里生效：

1. 取窗口句柄——**每次都重新获取**（用户可能移动/关闭/重开窗口，旧句柄会失效返回 0x0）
2. `ShowWindow(h, 3)` 最大化（小窗口会把页面底部裁掉），`SetForegroundWindow` 激活
3. 剪贴板导航：`Set-Clipboard` 存 URL → `SendKeys ^l` → `^v` → `{ENTER}`
   （douyin 等慢页面等 14 秒再截）
4. `PrintWindow` 截图 → 人工看按钮/DOM 痕迹
5. 截图失败就**重试 3 次，每轮重新取句柄**（窗口状态随时在变）

⚠️ `SendKeys` 打进的是**当前焦点窗口**——`SetForegroundWindow` 失败时
会把 URL 打进别的应用。激活后先确认前台句柄等于目标句柄再发送。
窗口句柄获取用等待循环（每 500ms 轮询，最多 30 秒），Chrome 刚启动时窗口可能还没出来。


## Chrome 137+ 移除了 --load-extension

`chrome.exe --load-extension=<dir>` 不再生效，
`--disable-features=DisableLoadExtensionCommandLineSwitch` 也救不回来。
实测：命令行参数确实传进了 Chrome（`Get-CimInstance Win32_Process` 可见），
但扩展列表为空。

## Chrome 155+ 不带 --user-data-dir 就不开调试端口

实测：带 `--remote-debugging-port=9444` 启动，进程起来了但端口不监听。
加上 `--user-data-dir=<Chrome 用户数据根目录>` 后端口才正常开启。

要用调试端口接管**日常 profile**，就传用户数据根目录
（`%LOCALAPPDATA%\Google\Chrome\User Data`，注意是 Default 的上一层）：

```bash
chrome.exe \
  --remote-debugging-port=9444 \
  --remote-debugging-address=127.0.0.1 \
  --enable-unsafe-extension-debugging \
  --user-data-dir="<本机用户目录>/AppData/Local/Google/Chrome/User Data"
```

| 参数 | 为什么必须有 |
|---|---|
| `--user-data-dir` | Chrome 155+ 没有它就不开调试端口 |
| `--remote-debugging-address=127.0.0.1` | 不加时只绑 IPv6，IPv4 连不上 |
| `--enable-unsafe-extension-debugging` | `Extensions.loadUnpacked` 的前置条件 |

**启动前必须确认所有 Chrome 进程都已退出**：
只要还有一个 Chrome 活着，它就占住默认 profile 的锁，
之后带调试参数启动的实例会把启动请求转交给它，调试参数被忽略、
调试端口根本不开（表现为「进程在但连不上」，且 netstat 查不到监听）。

### ⚠️ user-data-dir 路径含空格会被拆分 —— 最阴险的坑

`User Data` 这个目录名**本身含空格**。用 PowerShell `Start-Process -ArgumentList`
数组传参时元素不加引号直接拼接，命令行变成：

```
--user-data-dir=C:\...\Chrome\User Data <!-- doc-hygiene:allow -->
```

Chrome 把它解析成 `--user-data-dir=C:\...\Chrome\User` + 一个位置参数 `Data`， <!-- doc-hygiene:allow -->
后者被当作要打开的网址——**新建了一个空 profile**，同时 target 列表里
出现一个 `http://data/` 页面。

**`http://data/` 就是中招的铁证。** 症状全是它衍生的：扩展"没加载"、
content script 不注入、`Secure Preferences` 里查不到扩展记录——
因为你查的根本不是用户真实的 profile，而是那个空 profile。

修法：传参时给值手动包引号，或改用 cmd 风格整体字符串。
排查任何「扩展没生效」的问题前，先确认调试实例用的是不是真 profile
（看窗口标题、看 target 列表有没有 http://data/）。

2026-11-28 的教训：这个坑导致误判「重启后扩展不加载」数小时，
进而引发对 `Secure Preferences` 的一系列危险操作。
先排除自己工具链的问题，再怀疑外部环境。

## profile 的 lockfile 残留会让调试端口开不了

进程被 kill 后 `User Data\lockfile` 可能残留。
新实例抢不到锁就退化成「转交请求给已有实例」，调试端口不开。

症状迷惑性很强：Chrome 进程在、命令行完全正确、lockfile 还在（说明拿到了 profile），
但 netstat 查不到监听。删掉 lockfile 再启动就正常。

删的时候要重试几次：Chrome 被杀的瞬间可能正在写回锁文件，立刻删会被覆盖。

## 用 PowerShell 启动 Chrome，别用 Node 的 spawn

实测（Windows）：同一个命令行，PowerShell 的 `Start-Process` 启动的 Chrome
调试端口正常监听，Node `child_process.spawn` 启动的**不开**——
命令行看起来完全正确，lockfile 也正常，就是端口不监听。

Node 启动的 Chrome 命令行里可执行文件路径是正斜杠
（`"C:/Program Files/..."`），PowerShell 是反斜杠。改成反斜杠也没解决。 <!-- doc-hygiene:allow -->

结论：别纠结原因，直接用 PowerShell 起 Chrome，Node 只做 CDP 通信：

```js
const psArgs = args.map(a => `'${a.replace(/'/g, "''")}'`).join(",");
execSync(
  `powershell -NoProfile -Command "Start-Process -FilePath '${chrome}' -ArgumentList ${psArgs}"`,
  { stdio: "ignore", timeout: 30000 }
);
```

**参数引号不要手动加**：Node 的 spawn 会自动给含空格的参数加引号，
手动加会变成双重转义（`"--user-data-dir=\"C:\...\""`），Chrome 解析失败。 <!-- doc-hygiene:allow -->

## 扩展 ID 是稳定的

同一个扩展目录反复 `loadUnpacked` 会得到同一个 ID（内容未变时）。
ID 可用于后续定位：`chrome-extension://<id>/`。

## Service worker 会被回收

MV3 的 service worker 空闲约 30 秒后被 Chrome 回收（实测 23 秒）。
后果：调试时 `Target.getTargets` 找不到它 → 误判「扩展没装上」。

**验证注入不要依赖 service worker**：页面上的 content script 照常工作，
判定注入只需看页面 DOM（扩展 UI 挂在自定义元素的 shadow root 里）。
SW 只在需要发消息时才被唤醒。

## Target.getTargets 默认不返回 service_worker

必须先开 discover，否则 `targetInfos` 里根本没有 service_worker 条目：

```js
await send("Target.setDiscoverTargets", { discover: true });
await new Promise(r => setTimeout(r, 400));
const { result } = await send("Target.getTargets");
```

## 扩展页要用 /json/list 找，不要用 Target.createTarget + attach

`Target.createTarget` 建出来的扩展页，`Target.attachToTarget` 拿到的 session
执行 `Runtime.evaluate` 会返回 `undefined`（没有异常，也没有值）。
改用 `/json/list` 拿 webSocketDebuggerUrl 直接连：

```js
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const extPage = list.find(t => t.url.startsWith(`chrome-extension://${id}/`));
const ws = new WebSocket(extPage.webSocketDebuggerUrl);  // 直接连页面
```

这个差异只在**扩展页**上出现；普通网页 target 用 attach 是正常的。

## background 的 fetch 消息链路

扩展里 service worker 用 `scripting.executeScript({world:"MAIN"})` 代理请求，
好处是能用页面自己的 cookie 和同源策略。

content script 侧看不到 `chrome.runtime`（它在隔离世界），
所以从页面主世界发消息给扩展会失败——那不是扩展的问题，是上下文不对。

## 下载相关的 Chrome 限制

`chrome.downloads.download({filename})` 的 filename：

- 只接受**相对于 Chrome 下载目录**的路径
- 绝对路径、`..` 回退 → 直接抛 `Invalid filename`
- 扩展名不认识时，Chrome 会按服务端 `Content-Type` 改写（请求 `.txt` 存成 `.mp4`）

要写到下载目录之外，只能用 File System Access API
（`showDirectoryPicker` 拿目录句柄 → 存 IndexedDB → service worker 取出后写文件）。

关键约束：

- `showDirectoryPicker` 只能由**用户手势**直接触发，CDP 直接调用报
  `SecurityError: Must be handling a user gesture`；用 `Input.dispatchMouseEvent`
  派发真实鼠标事件可以产生手势
- 目录句柄可存进 IndexedDB，扩展页与 service worker **共享同一个 origin 的 IndexedDB**
- service worker 里 `fetch` **不能带 `credentials`**：跨域带凭据会触发 CORS 预检而失败
- 大文件必须流式写（`response.body.getReader()`），整体读入会爆内存
- 写失败要 `writable.abort()`，否则留下 0 字节半成品
