---
name: social-media-copilot-extension
description: 社媒助手浏览器扩展的部署与排障技能——把本地构建的扩展装进 Chrome 并验证真的生效（Chrome 137+ 已移除 --load-extension，只能走 CDP 的 Extensions.loadUnpacked 或 UI 加载），以及抖音改版导致扩展按钮静默失效时用实测数据定位失效选择器并修复。适用于「装扩展」「加载未打包的扩展程序」「扩展部署」「装上了但按钮不出现」「怎么验证扩展注入成功」「抖音改版」「data-e2e 选择器还能用吗」「选择器失效」「页面结构变了怎么排查」。触发词：装扩展、扩展部署、扩展没生效、按钮不出现、chrome://extensions、load-extension、Extensions.loadUnpacked、抖音改版、选择器失效、data-e2e、xg-right-grid、feed-active-video、页面结构变了。
license: GPL-3.0
owns: [chrome-extension-deploy-and-dom-compat]
requires-skills: []
requires-optional: []
---

# social-media-copilot-extension

社媒助手扩展的**部署**与**改版排障**。扩展源码在本仓库（`src/`，构建产物 `output/chrome-mv3`）。

> **职责边界**：本技能只管「装 + 验 + 排障」。
> **社媒视频下载采集**不在这里——那是 holy-agents-kits 的 `social-media-video-download`
> （给链接直接下载，免装插件）；本仓库另有一份 `social-media-download` 副本，
> 仅作备份与实现对比，日常下载请用 kit 版。

## 第一屏：直接调用 CLI，不要读代码

**先分清两件事**：装进去**能用**（调试）vs 装进去**留下来**（部署）。后者实测只有 UI 一条路。

- **开发期验证** = `extension-tools.mjs load --ext <构建输出目录>`，
  再 `extension-tools.mjs verify --ext-id <id> --url <网址片段>`
  —— 用独立 profile 起调试实例，不碰用户日常浏览器
- **长期使用（持久）** = 走 `chrome://extensions` 的「加载未打包的扩展程序」选扩展目录；
  这条路可自动化（截图量坐标 + 系统级点击，坑位见 references）
- **抖音改版按钮不出现** = 先分清「没装上」还是「装上了但选择器失效」=
  跑 `probe-dom.mjs`（一次跑完新旧选择器命中数、页面全部 `data-e2e` 值、注入的按钮文本）
- **失败岔路**：
  - 连不上调试端口 → 缺 `--user-data-dir`（Chrome 155+ 必需），或 profile 锁残留
  - 现象反常（`http://data/` 页面、扩展「没加载」）→ **先查 user-data-dir 路径含空格被拆分**，
    测量通道本身坏了，别下结论
  - 找不到 service worker → MV3 空闲回收，不代表没装
  - 按钮不出现 → 装是装上了，但扩展的 DOM 选择器失效了（转 dom-compat 思路）
  - 文件下载了但名字是「下载 N」→ 扩展传了 Chrome 不接受的参数，或服务端 Content-Disposition 覆盖

## 步骤

1. **确认有构建产物** —— 扩展目录里要有 manifest.json；完成判据：文件存在
2. **确认用户要哪种** —— 调试还是长期使用；问清再动手
3. **调试期装入** —— `load` 子命令完成「起 Chrome → 装扩展」；完成判据：返回扩展 id
4. **验证注入** —— `verify` 子命令检查页面里的按钮；完成判据：`buttons` 数组非空
5. **长期安装** —— UI 加载；完成判据：正常重启后扩展卡片仍在且页面能注入
   （`Secure Preferences` 有 `location: 4` 记录）
6. **改版排障（仅在按钮不出现时）** —— 取页面 DOM 事实 → 比对新旧选择器命中数 →
   改选择器 → 重新构建 → 复验 → 端到端点一次下载

## 判断依据

- **调试 vs 持久的分叉** —— UI 加载实测持久（`location: 4` 写入 `Secure Preferences`）；
  `loadUnpacked` 的持久性**未确证**——早前「不持久」的证据来自被路径拆分污染的空 profile，
  不可引用。持久安装走 UI 加载，**可以自动化**
- **装法选择** —— Chrome 137+ 移除了 `--load-extension`，调试通道是 CDP 的
  `Extensions.loadUnpacked`，前提是 Chrome 带 `--enable-unsafe-extension-debugging`
  + `--user-data-dir` 启动
- **「装上了」≠「能用」** —— 扩展靠 DOM 选择器把 UI 挂到页面上，网站一改版就静默失效：
  不报错、按钮就是不出现。必须实际检查页面 DOM，不能只看扩展列表里有它
- **改版排障不能靠猜** —— 抖音前端把 class 名 hash 成无意义字符串，刷新后还可能变；
  只有 `data-e2e` 是稳定的语义标记。失效判定必须显式比较：新选择器命中 > 0 且旧选择器 = 0
- **选择优先级** —— `data-e2e` > 结构关系（父容器/子元素顺序）> 文本内容；
  能用接口字段判断的（如 `media_type`）就别读页面文案
- **人机边界** —— UI 加载会短暂抢占桌面焦点；若涉及重启浏览器会中断当前会话（未保存表单会丢），
  须先征得同意。装完用零点击方案验证，别再开调试端口
- **别盲试坐标** —— 失败时先截图看清状态，再从图上量。盲点会搞乱用户的桌面

## §4 脚本

**直接执行下面的命令，不要先读脚本源码**；命令报错或输出不符合预期时才读源码，
参数不确定先跑 `--help`。

脚本在本技能目录的 `scripts/`（Node ESM ≥ 22，零依赖）：
`extension-tools.mjs`（load / list / verify / install 四个子命令）、
`probe-dom.mjs`（DOM 事实探测）。

```bash
# 起独立调试实例并装入扩展（不碰日常浏览器，仅本会话有效）
node .agents/skills/social-media-copilot-extension/scripts/extension-tools.mjs load --ext "output/chrome-mv3"

# 检查扩展是否真的注入页面，列出注入的按钮
node .agents/skills/social-media-copilot-extension/scripts/extension-tools.mjs verify --ext-id "<扩展id>" --url "<网址片段>"

# 探测当前页面的 DOM 事实（新旧选择器命中数 + data-e2e 清单 + 按钮文本）
node .agents/skills/social-media-copilot-extension/scripts/probe-dom.mjs --port 9444 --url douyin.com
```

`install` 子命令会关闭所有 Chrome 进程并重新启动它，执行前须征得用户同意。
stdout 是一行 JSON；其他日志走 stderr。

## §5 参考文件

| 文件 | 什么时候读 |
|---|---|
| `references/extension-deploy.md` | 装扩展的完整 recipe：调试 vs 持久、UI 自动化的坑位清单 |
| `references/cdp-protocol.md` | 排障「连不上 / 找不到 target / 扩展不生效」：Chrome 版本限制、CDP 调用细节 |
| `references/dom-compat.md` | 抖音改版导致按钮静默失效：实测定位失效选择器的完整方法 |
| `references/dom-drift-history.md` | 历次改版改了哪些选择器、哪些稳定不变；改版后先查这里 |
| `references/build-and-verify.md` | 容器构建的坑与改完选择器后的验证链 |

> 反馈：本技能随 social-media-copilot 项目维护。发现问题或命令跑不通，开 issue：https://github.com/monsterbude123/social-media-copilot-monster/issues
