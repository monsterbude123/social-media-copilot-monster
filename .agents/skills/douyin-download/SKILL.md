---
name: douyin-download
description: Agent 直接下载抖音视频/图集——用户发来抖音链接（手机分享短链、完整链接、纯作品 ID、带 emoji 的分享文本均可），驱动独立浏览器取数据并流式下载到 .agents/.env 配置的目录，全程不经插件、不碰用户日常 Chrome 会话。适用于「下载这个抖音视频」「把这个链接的视频下下来」「发抖音链接给 Agent」「v.douyin.com 短链下载」「无水印下载」这类任务。触发词：下载抖音、抖音链接、视频下下来、v.douyin.com、无水印、图集下载。
license: MIT
---

# douyin-download

用户发来抖音链接，Agent 直接把视频/图集下载到配置目录。与插件（social-media-copilot 扩展）是**两套独立工具**：
- **用户在手机上发链接给 Agent** → 用本技能
- **用户自己用电脑刷抖音** → 用插件手动下载

命名规则与插件一致：**按作者分文件夹**，文件为 `作者名\作者名-唯一ID.mp4`
（作者名清洗去符号、截 20 字；插件与 Agent 产物同路径互相去重）。

每个作品旁生成同名 `.json` 元数据 sidecar（Civitai 模式）：
作者、标题、标签、originalUrl（用户给的链接）、canonicalUrl、下载时间、
大小、SHA-256。`files[].file` 为相对路径——文件夹整体搬移后溯源不丢。
schema 有版本号（当前 1），后续字段演进向后兼容。

## 第一屏：怎么做

- **下载一个作品** = `node .agents/skills/douyin-download/scripts/download-douyin.mjs "<链接或分享文本>"`
  —— 从技能安装位置运行；成功返回 JSON（含文件路径、字节、作者、标题）
- **改下载目录** = 编辑 `.agents/.env` 的 `DOUYIN_DOWNLOAD_DIR`（改完即生效，无需重启）
- **失败岔路**：
  - 提示未配置下载目录 → 把 `DOUYIN_DOWNLOAD_DIR=D:\你的目录` 加进 `.agents/.env`
  - 拿不到作品数据 → 已删除/私密/需登录的作品，或触发风控；稍后重试或引导用户用插件
  - 短链解析不出 ID → 脚本会自动跟随重定向；仍失败则让用户发完整链接或纯 ID
  - 默认无头模式不弹窗口；若风控突然拦截（"Blocked by"），加 `--show-browser` 用有头重试

## 步骤

1. **解析输入** —— 支持完整链接、`v.douyin.com` 短链、`?modal_id=`、纯数字 ID、
   含 emoji 的整段分享文本；短链自动跟随重定向取作品 ID；完成判据：拿到 10 位以上数字 ID
2. **起独立浏览器** —— 临时 profile + 调试端口（自动选空闲端口）+ 默认无头（不弹窗）；
   完成判据：DevTools 端点就绪
3. **取作品数据** —— 页面上下文调 detail 接口（未登录可下公开作品，重试 3 次等 cookie 预热）；
   完成判据：`status_code === 0` 且有 `aweme_detail`
4. **流式下载** —— 播放网关不需要 cookie；图集逐张下载；已存在默认跳过（`--force` 覆盖）；
   完成判据：文件落盘且字节数 > 0
5. **汇报结果** —— 把 JSON 里的文件路径、大小、作者、标题转述给用户

## 判断依据（挂在步骤上）

- **Step 2 用独立 profile** —— 不碰用户日常 Chrome 会话与插件配置；
  **默认无头模式**（远程/无人值守场景不弹窗），下载完自动关闭
  （只按 PID 清理自己起的实例）。裸 headless 的 UA 带 HeadlessChrome 标记
  会被抖音风控拦（实测 "Blocked by"），脚本自动用真实 UA 覆盖后才导航；
  风控若升级导致失败，加 `--show-browser` 有头重试
- **Step 3 未登录即可用** —— 公开作品的 detail 接口在未登录页面上下文实测返回
  `status_code: 0`；私密/删除/需登录作品会拿不到数据，属预期失败
- **Step 3 重试的意义** —— 首次进抖音域 cookie 未预热会拿不到数据；
  并发/高频请求会触发风控（`Failed to fetch`），本技能每次只发 1 个请求 + 重试
- **命名与插件一致** —— 两套工具下载同一作品产生相同文件名，
  下载目录相同时自动跳过已存在文件，不会重复占空间

## 配置（三级 .env 链：系统环境变量 > 项目根 .agents/.env > 技能目录 .env）

| 键 | 必填 | 说明 |
|---|---|---|
| `DOUYIN_DOWNLOAD_DIR` | 是 | 下载目录，如 `D:\workspace\ai-video-note\抖音采集` |
| `CHROME_PATH` | 否 | chrome.exe 完整路径（默认自动探测） |
| `DOUYIN_DEBUG_PORT` | 否 | 调试端口起始值（默认 9777，被占自动 +1） |
| `DOUYIN_PROFILE_DIR` | 否 | 独立 profile 目录（默认系统临时目录，跨运行复用 cookie） |
| `DOUYIN_CDP_URL` | 否 | **升级接缝**：外部浏览器 CDP 端点（如指纹浏览器）。设置后连它取数据，不再自己起浏览器 |

查找顺序：脚本先从**当前工作目录**向上找 `.agents/.env`（即你所在项目的根配置），
找不到再看**技能安装目录**下的 `.env`。本项目已配好项目根 `.agents/.env`；
其他项目/机器部署时，把 `.env.example` 的内容复制到对应位置改值即可。

缺 `DOUYIN_DOWNLOAD_DIR` 时脚本会报错并给出要加的确切行——引导用户去对应位置配置
（对照本技能目录下 `.env.example`）。

## §4 脚本

**直接执行下面的命令，不要先读脚本源码**；命令报错或输出不符合预期时才读源码，
参数不确定先跑 `--help`，不要靠读源码猜参数。

脚本位于**本技能安装目录**的 `scripts/download-douyin.mjs`（宿主会告知安装位置），
Node ESM ≥ 20.12，零依赖。已展开的真实示例（本仓库内的安装位置）：

```bash
node .agents/skills/douyin-download/scripts/download-douyin.mjs "https://v.douyin.com/xxxx/"
node .agents/skills/douyin-download/scripts/download-douyin.mjs "https://www.douyin.com/video/7668629179985923343" --dir "D:\其他目录"
```

技能装到别处时，把上面两行的脚本路径换成宿主告知的安装位置即可，其余不变。

stdout 是一行 JSON：`{"ok": true, "data": {...}}` 或 `{"ok": false, "error": "..."}`。
其他日志走 stderr。

## §5 参考文件

- `references/troubleshooting.md` —— 下载失败、风控、短链解析失败、文件名为
  未知作者时读；含 detail 接口参数集与错误码对照
- `references/escalation.md` —— 经常使用担心风控时读：兜底梯子（人工过验证 →
  节奏调整 → 指纹浏览器接入）、升级触发器、已证伪的兜底路径、使用红线

> 反馈：本技能随 social-media-copilot 项目维护。发现新问题请补进 references。
