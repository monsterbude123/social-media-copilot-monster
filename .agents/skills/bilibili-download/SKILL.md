---
name: bilibili-download
description: Agent 直接下载 B 站视频——用户发来 B 站链接（b23.tv 短链、bilibili.com 链接、BV/av 号、带【】的分享文本均可），复用 yt-dlp 引擎下载到 .agents/.env 配置目录并生成元数据 sidecar，全程不经插件、不碰用户浏览器。适用于「下载这个B站视频」「把这个链接的视频下下来」「b23.tv」「BV号下载」。触发词：B站下载、bilibili、b23.tv、BV号、下载B站视频。
license: MIT
---

# bilibili-download

用户发来 B 站链接，Agent 直接把视频下载到配置目录。**插件（social-media-copilot）不支持
B 站**——本技能是 B 站采集的唯一通道（与抖音的「插件 + Agent 两套」不同）。

引擎 = **yt-dlp 的 bilibili extractor**：WBI 签名、DASH 音视频合流、风控参数全由上游维护，
本技能零请求逻辑；B 站改版时第一动作是 `yt-dlp -U` 升级引擎，而不是改我们这层。

命名与抖音采集一致：**按作者分文件夹**，文件为 `作者名\作者名-BV号.mp4`（实测匿名可到
1080p h264）。每个作品旁生成同名 `.json` 元数据 sidecar（作者/标题/标签/原链/UP主ID/
时长/下载时间/大小/SHA-256）+ 同名 `.png` 封面。

## 第一屏：怎么做

- **下载一个作品** = `node .agents/skills/bilibili-download/scripts/download-bilibili.mjs "<链接或分享文本>"`
- **改下载目录** = 编辑 `.agents/.env` 的 `BILI_DOWNLOAD_DIR`（改完即生效）
- **失败岔路**：
  - 找不到 yt-dlp → 安装并加入 PATH，或在 `.agents/.env` 配 `YT_DLP_PATH=<完整路径>`
  - 下载报错 → 对照 `references/troubleshooting.md` 错误表（-412 风控、ffmpeg 缺失、地区限制等）
  - B 站改版导致批量失败 → 先 `yt-dlp -U` 升级引擎再重试
- **多 P 视频** 默认只下 P1；`--all` 下全部分 P；分享链接带 `?p=N` 只下第 N P

## 步骤

1. **解析输入** —— BV/av 号直接构造链接；b23.tv 短链跟随重定向；
   完成判据：拿到 BV 或 av 号或合法 bilibili URL
2. **读元数据** —— `yt-dlp -J`（模拟不下载，签名/风控由 extractor 处理）；
   完成判据：拿到 title 与 uploader
3. **下载** —— h264+aac 优先、容器 mp4、DASH 合流（需 ffmpeg）；已存在自动跳过（`--force` 覆盖）；
   完成判据：after_move filepath 存在且字节数 > 0
4. **元数据 + 封面** —— 写 sidecar（已存在不覆盖）、封面 .png（失败不致命）
5. **汇报** —— 把 JSON 里的文件路径、大小、作者、标题转述给用户

## 判断依据（挂在步骤上）

- **Step 2 为什么用 yt-dlp** —— B 站 playurl 需要 WBI 签名、DASH 需要音视频合流，
  自己实现昂贵且会随 B 站改版失效；yt-dlp extractor 是社区维护的核心实现。
  我们这层只做解析/目录/元数据，改版风险收敛在上游
- **画质与登录** —— 匿名实测可到 1080p；更高（1080P 高码率/4K/HDR）需登录 cookie：
  让用户**手动**导出 cookies.txt 后配 `YT_DLP_COOKIES=<路径>`。
  红线：**永远不要自动读取用户浏览器的登录态**（不碰用户会话）
- **多 P** —— `-J` 对多 P 视频返回 playlist 结构，`entries[]` 是各分 P（含 null 占位需过滤）；
  `--all` 时文件名加 `-P<序号>`，sidecar 按 P 各写一个（`part` 字段记序号）
- **stdout 编码（实测）** —— yt-dlp exe 的**裸文本输出会把非 ASCII 全部剥掉**
  （本机 PYTHONIOENCODING/PYTHONUTF8 已是 utf-8 也无效；磁盘文件名不受影响）。
  凡从 yt-dlp 输出里取含中文的值，必须用 `%(...)j` JSON 转义（ensure_ascii 纯 ASCII）
  再 JSON.parse——`-J` 元数据天然免疫正是同一机制。路径解析失败时按 -J 元数据
  推导预期路径兜底
- **网络失败要 fail-fast** —— 默认 `--retries 10` 且 `--quiet` 会静音重试告警，
  CDN 一次抖动被放大成几分钟静默挂死；脚本已配 `--retries 3 --socket-timeout 20`

## 配置（三级 .env 链：系统环境变量 > 项目根 .agents/.env > 技能目录 .env）

| 键 | 必填 | 说明 |
|---|---|---|
| `BILI_DOWNLOAD_DIR` | 是 | 下载目录，如 `D:\workspace\ai-video-note\B站采集` |
| `YT_DLP_PATH` | 否 | yt-dlp 完整路径（默认从 PATH 找） |
| `YT_DLP_COOKIES` | 否 | 手动导出的 cookies.txt 路径（提升画质；禁止自动读取浏览器） |

查找顺序：脚本先从**当前工作目录**向上找 `.agents/.env`，找不到再看**技能安装目录**下的
`.env`。本项目已配好项目根 `.agents/.env`；其他项目/机器部署时把 `.env.example` 的内容
复制到对应位置改值即可。

## §4 脚本

**直接执行下面的命令，不要先读脚本源码**；命令报错或输出不符合预期时才读源码，
参数不确定先跑 `--help`，不要靠读源码猜参数。

```bash
node .agents/skills/bilibili-download/scripts/download-bilibili.mjs "https://b23.tv/BV1N4sG66Eph"
node .agents/skills/bilibili-download/scripts/download-bilibili.mjs "BV1N4sG66Eph" --dir "D:\其他目录" --all
```

stdout 一行 JSON：`{"ok": true, "data": {...}}` 或 `{"ok": false, "error": "..."}`；
日志走 stderr。已存在的文件默认跳过（跳过路径同样会补写缺失的 sidecar/封面）。

## §5 参考文件

- `references/troubleshooting.md` —— 下载失败、错误码对照、画质/cookies 升级、
  引擎升级策略、多 P 说明

> 反馈：本技能随 social-media-copilot 项目维护。发现新问题请补进 references。
