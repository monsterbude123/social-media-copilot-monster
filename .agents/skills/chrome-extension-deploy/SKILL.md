---
name: chrome-extension-deploy
description: 把本地构建的浏览器扩展装进 Chrome 并验证生效。Chrome 137+ 移除了 --load-extension 命令行开关，装扩展必须走 CDP 的 Extensions.loadUnpacked，且 Chrome 启动时要带 --enable-unsafe-extension-debugging。适用于「本地扩展怎么装到浏览器」「装上了但按钮不出现」「怎么验证扩展注入成功」「把扩展部署到用户日常 Chrome」这类任务。触发词：装扩展、加载扩展、扩展部署、load-extension、chrome://extensions、Extensions.loadUnpacked、扩展没生效、按钮不出现。
license: MIT
---

# chrome-extension-deploy

把本地构建的扩展装进 Chrome，并确认它真的生效了。

> 本副本维护于本仓库 `.agents/skills/`，是**主副本**；
> 全局副本（`~/.agents/skills/chrome-extension-deploy`）为跨项目分发的镜像，改动先落这里。
> 最初的实战经验来自本项目（social-media-copilot）的扩展部署与排障。

**边界**：只管「装 + 验 + 部署到日常浏览器」。
扩展本身的开发（改选择器、加功能、写构建配置）不归它管，那是项目自己的事。

## 第一屏：怎么做

**先分清两件事**：装进去**能用**（调试）vs 装进去**留下来**（部署）。
后者实测只有 UI 一条路（可自动化）。

- **开发期验证** = `run.mjs load --ext <构建输出目录>`，
  再 `run.mjs verify --ext-id <id> --url <网址片段>`
  —— 用独立 profile 起调试实例，不碰用户日常浏览器
- **长期使用（持久）** = 走 `chrome://extensions` 的「加载未打包的扩展程序」选扩展目录。
  这条路**可以自动化**：屏幕坐标 + 系统级自动化，零点击验证见 references
- **失败岔路**：
  - 连不上调试端口 → 缺 `--user-data-dir`（Chrome 155+ 必需），或 profile 锁/lockfile 残留
  - 现象反常（`http://data/` 页面、扩展"没加载"）→ **先查 user-data-dir 路径含空格被拆分**，
    测量通道本身坏了，别下结论（细节见 references）
  - 找不到 service worker → MV3 空闲回收，不代表没装（细节见 references）
  - 按钮不出现 → 装是装上了，但扩展的 DOM 选择器失效了，那是扩展代码的问题不是部署的问题

## 步骤

1. **确认有构建产物** —— 扩展目录里要有 manifest.json；完成判据：文件存在
2. **确认用户要哪种** —— 调试还是长期使用；问清再动手
3. **调试期装入** —— `load` 子命令完成「起 Chrome → 装扩展」；完成判据：返回扩展 id
4. **验证注入** —— `verify` 子命令检查页面里的按钮；完成判据：`buttons` 数组非空
5. **长期安装** —— UI 加载；完成判据：正常重启后扩展卡片仍在且页面能注入
   （`Secure Preferences` 有 `location: 4` 记录）

## 判断依据（挂在步骤上）

- **Step 2 的分叉** —— UI 加载实测持久（`location: 4` 写入 `Secure Preferences`，
  多次正常重启后卡片与注入都在）。
  `loadUnpacked` 的持久性**未确证**——早前「不持久」的证据来自被路径拆分污染的空 profile，
  不可引用。持久安装走 UI 加载，**可以自动化**——
  `chrome://extensions` 的 DOM 不暴露给 JS，得靠 PrintWindow 截图量坐标 + 系统级点击。

- **Step 3 的装法选择** —— Chrome 137+ 移除了 `--load-extension`，
  调试通道是 CDP 的 `Extensions.loadUnpacked`，
  前提是 Chrome 带 `--enable-unsafe-extension-debugging` + `--user-data-dir` 启动。详见 references。

- **Step 4 的判定标准** —— 「装上了」不等于「能用」。
  扩展靠 DOM 选择器把 UI 挂到页面上，网站一改版就静默失效：
  不报错、按钮就是不出现。必须实际检查页面 DOM，不能只看扩展列表里有它。

- **Step 5 的人机边界** —— UI 加载要用到「激活窗口 + 鼠标点击 + 系统对话框」，
  会短暂抢占用户的桌面焦点（抢不到焦点时脚本会失败）；若涉及重启浏览器会中断
  当前会话（关标签页、未保存的表单会丢），须先征得同意。
  **装完后用零点击方案验证**（正常启动 + 剪贴板导航 + PrintWindow 截图），别再开调试端口。

- **别盲试坐标** —— 失败时先截图看清状态，再从图上量。
  盲点会搞乱用户的桌面（拖窗口、乱开对话框）。详见 references 的「别盲点坐标」。

## 循环与退出

```
构建产物 → load → verify → (shadowHosts=0) → 改扩展选择器 → 重新构建 → load
                     └→ (shadowHosts>0) → 需要装日常浏览器？→ 征得同意 → install
```

**退出条件**：扩展在真实页面上生效（verify 通过）；
若用户要求装进日常浏览器，则 install 完成且 Chrome 已重启。

## §4 脚本

**直接执行下面的命令，不要先读脚本源码**；命令报错或输出不符合预期时才读源码，
参数不确定先跑 `--help`，不要靠读源码猜参数。

脚本位于本技能安装目录的 `scripts/run.mjs`，Node ESM ≥ 20.12，零依赖。
四个子命令：`load` / `list` / `verify` / `install`。

```bash
# 起独立调试实例并装入扩展（不碰日常浏览器，仅本会话有效）
node scripts/run.mjs load --ext "<构建输出目录>"

# 检查扩展是否真的注入页面，列出注入的按钮
node scripts/run.mjs verify --ext-id "<扩展id>" --url "<网址片段>"

# 用日常 profile 启动 Chrome 并装入扩展（重启后仍会消失，仅供即时验证）
node scripts/run.mjs install --ext "<构建输出目录>"
```

宿主告知技能安装位置后，把上面的 `scripts/run.mjs` 代入实际路径即可运行。
`install` 会关闭所有 Chrome 进程并重新启动它，执行前须征得用户同意。

stdout 是一行 JSON：`{"ok": true, "data": {...}}` 或 `{"ok": false, "error": "..."}`。
其他日志走 stderr。

## §5 参考文件

- `references/cdp-protocol.md` —— 排查「连不上 / 找不到 target / 扩展不生效」时读，
  含 Chrome 137+ 的具体限制、CDP 调用细节、下载相关的 Chrome 硬限制

> 反馈：本技能来自 [holy-agents-kits](https://github.com/monsterbude123/holy-agents-kits)。发现错误、缺步骤或命令跑不通，直接开 issue：https://github.com/monsterbude123/holy-agents-kits/issues/new
