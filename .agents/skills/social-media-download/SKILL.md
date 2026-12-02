---
name: social-media-download
description: 社媒视频采集统一技能——用户发来抖音/B站/百度小视频链接（短链、完整链接、BV/av号、带emoji分享文本、百度 vsearch 聚合页均可），Agent 直接下载视频/图集到配置目录（作者文件夹 + Civitai 式元数据 sidecar），不经插件、不碰用户日常浏览器。另承载插件路线维护知识（扩展部署到 Chrome、抖音改版 DOM 诊断）。适用于「下载这个抖音视频」「下载这个B站视频」「下载百度视频」「把这个链接的视频下下来」「发链接给 Agent」「无水印下载」，以及「装扩展」「扩展部署」「抖音改版按钮不出现」「选择器失效」。触发词：下载抖音、下载B站、百度视频、百度小视频、抖音链接、b23.tv、BV号、v.douyin.com、vsearch、无水印、图集下载、装扩展、抖音改版、data-e2e。
license: MIT
---

# social-media-download

使命只有一件事：**把社媒平台上的视频拉下来**。两条平行维度：

- **Agent 路线**（本技能主体）：用户发链接 → Agent 直接下载。手机上发链接给我时走这条，
  省去部署插件这个步骤
- **插件路线**（维护知识收在本技能 references）：用户自己用电脑刷社媒时，
  用 social-media-copilot 插件手动下载。本仓库是插件源码，也是本技能的家——
  两套产物同路径同命名，互相去重；「装扩展 / DOM 诊断」是插件路线的维护能力

| 平台 | Agent 路线引擎 | 说明 |
|---|---|---|
| 抖音 | 独立 profile 无头 Chrome（页面上下文取数据，未登录可下公开作品） | 强风控，yt-dlp 无官方 extractor |
| B站 | yt-dlp extractor（WBI 签名/DASH 合流由上游维护） | 匿名实测 1080p；**插件不支持 B站，本技能是 B站采集的唯一通道** |
| 百度 | 无头 Chrome 提取聚合页埋点里的原链 → **复用对应平台流水线** | vsearch 聚合页是搬运壳（MSE 播放、无直链）；目前仅原链为 B 站的「B站精选」来源可下 |

命名与产物（两平台一致，与插件互相去重）：**按作者分文件夹**，
`作者名\作者名-唯一ID.mp4` + 同名 `.json` sidecar（作者/标题/标签/原链/下载时间/大小/SHA-256，
`files[].file` 为相对路径，文件夹搬移后溯源不丢）+ 同名 `.png` 封面（B站）。

## 第一屏：直接调用 CLI，不要读代码

**Agent 第一反应 = 直接执行命令**。参数不确定先跑 `--help`；读完帮助仍不明白才读
对应脚本源码（最后手段）。下表 `<CLI>` =
`node .agents/skills/social-media-download/scripts/download-social.mjs`
（技能装到别处时换成宿主告知的安装位置，其余不变）。

| 场景 | 命令 |
|---|---|
| **发来任意抖音/B站链接 → 下载** | `<CLI> "<链接或分享文本>"` |
| 只查信息不下载（仅B站） | `<CLI> info "<链接>"` |
| 环境/配置自检（yt-dlp、ffmpeg、目录） | `<CLI> engine-check` |
| 站点改版批量失败 | `<CLI> engine-update`（升引擎永远是第一动作） |
| 参数/命令不确定 | `<CLI> --help` |
| 改下载目录 | 编辑 `.agents/.env`：`DOUYIN_DOWNLOAD_DIR` / `BILI_DOWNLOAD_DIR` |
| 插件装进 Chrome（调试/持久） | `scripts/extension-tools.mjs`（见 references/extension-deploy.md） |
| 抖音改版按钮失效 | `scripts/probe-dom.mjs` 探测（见 references/dom-compat.md） |

真实示例（本仓库安装位置）：

```bash
node .agents/skills/social-media-download/scripts/download-social.mjs "https://v.douyin.com/PlAhqlgzIdw/"
node .agents/skills/social-media-download/scripts/download-social.mjs "https://b23.tv/BV1N4sG66Eph"
node .agents/skills/social-media-download/scripts/download-social.mjs info "BV1N4sG66Eph"
```

stdout 一行 JSON：`{"ok": true, "data": {...}}` / `{"ok": false, "error": "..."}`；日志走 stderr。
已存在文件默认跳过（跳过时同样补写缺失的 sidecar/封面）；`--force` 覆盖。

## 判断依据

- **路由只认链接特征** —— douyin/iesdouyin/v.douyin/纯数字ID → 抖音脚本
  （`scripts/download-douyin.mjs`）；b23.tv/bilibili.com/BV/av → B站脚本
  （`scripts/download-bilibili.mjs`）；baidu.com → 百度脚本（`scripts/download-baidu.mjs`）；
  都认不出 → 报错并提示用 yt-dlp 探测新平台
- **百度是聚合壳，不直接下载** —— vsearch 聚合页静态 HTML 无数据（实测 0 个媒体直链）、
  播放走 MSE、yt-dlp 不支持；策略是无头 Chrome 播放页面，从播放埋点的 `loc` 提取原链
  （实测：埋点 duration 186.317 与 B站 `-J` 的 186.316 完全一致，证明提取的就是当前视频），
  再复用对应平台脚本（sidecar `originalUrl` 记录用户给的百度链接）。
  原链非 B站（haokan/v.baidu）→ 报错并给出 loc；缺 `--autoplay-policy` 时埋点不产生
- **两平台引擎互不复用** —— 抖音强风控必须走浏览器（页面上下文签名、UA 伪装、
  未登录可下公开作品）；B站走 yt-dlp（签名/DASH 由上游维护）。
  扩展新平台先查 yt-dlp 是否已支持（references/yt-dlp.md 判断流程）
- **抖音红线** —— 独立 profile 不碰用户会话；只按 PID 清理自己起的实例；
  默认无头 + UA 伪装（HeadlessChrome 会被拦）；禁批量；禁签名逆向
- **B站红线** —— cookies 只能用户手动导出（`YT_DLP_COOKIES`），永远不要自动读取
  浏览器登录态；yt-dlp exe 裸文本输出剥非 ASCII，含中文取值必须 `%(...)j` / `-J`
- **产物同路径互相去重** —— 插件与技能下载同一作品产生相同文件名，目录相同时自动跳过
- **浏览器路线的易错逻辑共用一个模块** —— 端口探测抽到 `scripts/port-scan.mjs`
  （抖音/百度两脚本共用，避免同一 bug 修两遍）；带自测门禁：
  `node scripts/port-scan.mjs` 覆盖「空闲端口 / 占用顺延 / 耗尽报错」三用例，
  改端口逻辑后必跑（它已抓到过两个真 bug：undefined 端口、Windows file URL 判断失效）

## 配置（三级 .env 链：系统环境变量 > 当前项目根 .agents/.env > 本技能目录 .env）

| 键 | 必填 | 说明 |
|---|---|---|
| `DOUYIN_DOWNLOAD_DIR` | 抖音必填 | 如 `D:\workspace\ai-video-note\抖音采集` |
| `BILI_DOWNLOAD_DIR` | B站必填 | 如 `D:\workspace\ai-video-note\B站采集` |
| `CHROME_PATH` / `DOUYIN_DEBUG_PORT` / `DOUYIN_PROFILE_DIR` / `DOUYIN_CDP_URL` | 否 | 抖音路线（CDP 接缝可接指纹浏览器） |
| `YT_DLP_PATH` / `YT_DLP_COOKIES` | 否 | B站路线（cookies 须手动导出） |

本项目已配好项目根 `.agents/.env`。**技能目录只放 `.env.example`、不放真实 `.env`**
（技能须可移植、随仓库走）：其他项目/其他目录调用时，把两个下载目录键加入**该项目的**
`.agents/.env`，或设系统环境变量；缺键时脚本会报错并给出要加的确切行，按指引补一次即可。

## §5 参考文件

| 文件 | 什么时候读 |
|---|---|
| `references/douyin-troubleshooting.md` | 抖音下载失败/风控/短链解析失败 |
| `references/douyin-escalation.md` | 担心风控：兜底梯子 L0→L3（人工验证→节奏→指纹浏览器 CDP）、使用红线 |
| `references/bilibili-troubleshooting.md` | B站下载失败/错误码/画质/cookies 升级 |
| `references/yt-dlp.md` | **扩展其他平台前必读**：支持范围、探测流程、命令速查、本机实测坑 |
| `references/extension-deploy.md` | 插件路线：装扩展进 Chrome（调试 load / 持久 UI 装）与验证 |
| `references/cdp-protocol.md` | 扩展部署排障：连不上端口/找不到 target/Chrome 硬限制 |
| `references/dom-compat.md` | 抖音改版导致插件按钮静默失效：实测定位失效选择器 |
| `references/dom-drift-history.md` | 历次改版选择器对照表（改版后先查这里） |
| `references/build-and-verify.md` | 容器构建的坑与改完选择器后的验证流程 |

> 反馈：本技能随 social-media-copilot 项目维护。发现新问题请补进 references。
