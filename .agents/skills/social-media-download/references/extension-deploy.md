# 插件路线：扩展部署到 Chrome（原 chrome-extension-deploy 技能，合并入本技能）

把本地构建的扩展装进 Chrome，并确认它真的生效了。
本仓库 `.agents/skills/social-media-download/` 是**唯一副本**（原独立技能与全局镜像均已删除）。

**边界**：只管「装 + 验 + 部署到日常浏览器」。扩展本身的开发（改选择器、加功能、
写构建配置）不归它管——那是项目自己的事（改选择器见 `dom-compat.md`）。

## 怎么做

**先分清两件事**：装进去**能用**（调试）vs 装进去**留下来**（部署）。
后者实测只有 UI 一条路（可自动化）。

- **开发期验证** = `extension-tools.mjs load --ext <构建输出目录>`，
  再 `extension-tools.mjs verify --ext-id <id> --url <网址片段>`
  —— 用独立 profile 起调试实例，不碰用户日常浏览器
- **长期使用（持久）** = 走 `chrome://extensions` 的「加载未打包的扩展程序」选扩展目录。
  这条路**可以自动化**：屏幕坐标 + 系统级自动化，零点击验证见 `cdp-protocol.md`
- **失败岔路**：
  - 连不上调试端口 → 缺 `--user-data-dir`（Chrome 155+ 必需），或 profile 锁/lockfile 残留
  - 现象反常（`http://data/` 页面、扩展"没加载"）→ **先查 user-data-dir 路径含空格被拆分**，
    测量通道本身坏了，别下结论（细节见 `cdp-protocol.md`）
  - 找不到 service worker → MV3 空闲回收，不代表没装
  - 按钮不出现 → 装是装上了，但扩展的 DOM 选择器失效了 → 转 `dom-compat.md`

## 步骤

1. **确认有构建产物** —— 扩展目录里要有 manifest.json；完成判据：文件存在
2. **确认用户要哪种** —— 调试还是长期使用；问清再动手
3. **调试期装入** —— `load` 子命令完成「起 Chrome → 装扩展」；完成判据：返回扩展 id
4. **验证注入** —— `verify` 子命令检查页面里的按钮；完成判据：`buttons` 数组非空
5. **长期安装** —— UI 加载；完成判据：正常重启后扩展卡片仍在且页面能注入
   （`Secure Preferences` 有 `location: 4` 记录）

## 判断依据

- **调试 vs 持久的分叉** —— UI 加载实测持久（`location: 4` 写入 `Secure Preferences`）。
  `loadUnpacked` 的持久性**未确证**——早前「不持久」的证据来自被路径拆分污染的空 profile，
  不可引用。持久安装走 UI 加载，**可以自动化**——`chrome://extensions` 的 DOM 不暴露给 JS，
  得靠 PrintWindow 截图量坐标 + 系统级点击。
- **装法选择** —— Chrome 137+ 移除了 `--load-extension`，调试通道是 CDP 的
  `Extensions.loadUnpacked`，前提是 Chrome 带 `--enable-unsafe-extension-debugging`
  + `--user-data-dir` 启动。
- **「装上了」≠「能用」** —— 扩展靠 DOM 选择器把 UI 挂到页面上，网站一改版就静默失效：
  不报错、按钮就是不出现。必须实际检查页面 DOM（`probe-dom.mjs`），不能只看扩展列表。
- **人机边界** —— UI 加载要用「激活窗口 + 鼠标点击 + 系统对话框」，会短暂抢占桌面焦点；
  若涉及重启浏览器会中断当前会话，须先征得同意。装完后用零点击方案验证
  （正常启动 + 剪贴板导航 + PrintWindow 截图），别再开调试端口。
- **别盲试坐标** —— 失败时先截图看清状态，再从图上量。盲点会搞乱用户的桌面
  （拖窗口、乱开对话框）。详见 `cdp-protocol.md` 的「别盲点坐标」。

## 循环与退出

```
构建产物 → load → verify → (shadowHosts=0) → 改扩展选择器 → 重新构建 → load
                     └→ (shadowHosts>0) → 需要装日常浏览器？→ 征得同意 → install
```

**退出条件**：扩展在真实页面上生效（verify 通过）；
若用户要求装进日常浏览器，则 install 完成且 Chrome 已重启。

## 脚本

**直接执行下面的命令，不要先读脚本源码**；命令报错或输出不符合预期时才读源码。

脚本：本技能目录的 `scripts/extension-tools.mjs`（Node ESM ≥ 20.12，零依赖）。
四个子命令：`load` / `list` / `verify` / `install`。

```bash
# 起独立调试实例并装入扩展（不碰日常浏览器，仅本会话有效）
node .agents/skills/social-media-download/scripts/extension-tools.mjs load --ext "<构建输出目录>"

# 检查扩展是否真的注入页面，列出注入的按钮
node .agents/skills/social-media-download/scripts/extension-tools.mjs verify --ext-id "<扩展id>" --url "<网址片段>"

# 用日常 profile 启动 Chrome 并装入扩展（重启后仍会消失，仅供即时验证）
node .agents/skills/social-media-download/scripts/extension-tools.mjs install --ext "<构建输出目录>"
```

`install` 会关闭所有 Chrome 进程并重新启动它，执行前须征得用户同意。
stdout 是一行 JSON；其他日志走 stderr。

排障细节（Chrome 版本限制、CDP 调用、下载相关硬限制）见同目录 `cdp-protocol.md`。
