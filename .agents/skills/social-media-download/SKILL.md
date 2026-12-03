---
name: social-media-download
description: 社媒视频采集的仓库内备份副本——下载能力已迁移到 holy-agents-kits 的 social-media-video-download（给链接直接下载，免装插件）。本副本仅保留下载侧实现，用于与 kit 版做实现对比、以及 kit 不可用时的应急回退；日常下载请用 kit 版。插件路线的部署与改版排障已独立为同仓的 social-media-copilot-extension 技能。
license: MIT
---

# social-media-download（备份副本）

> **这不是日常入口**。下载能力的正式副本在 holy-agents-kits：
> `social-media-video-download`（安装：`npx holy-agents-kits@latest install social-media-video-download --force`）。
> 本副本留在仓库里，用于**实现对比**与**应急回退**（kit 装不上、或 kit 版出问题时临时顶上）。
>
> 插件路线（装扩展、抖音改版 DOM 诊断）已独立为同仓的 `social-media-copilot-extension` 技能。

## 与 kit 版的差异（对比时看这几处）

| 维度 | 本副本（仓库内） | kit 版（正式） |
|---|---|---|
| 位置 | 仓库 `.agents/skills/social-media-download/` | npm 包 `holy-agents-kits` 的 `social-media-video-download/` |
| 脚本 | `scripts/download-social.mjs` 等 5 个（含 `port-scan.mjs`） | 同 5 个 + `runtime-check.mjs`（Node ≥22 预检） |
| Chrome 探测 | 仅 Windows 路径 | 已补 macOS/Linux 候选 |
| 端口探测 | `scripts/port-scan.mjs`（自带自测） | 同一份实现（含自测） |
| 配置 | 三级 .env 链（本仓 `.agents/.env` 已配好） | 三级 .env 链（安装后在技能目录 `.env` 写两个目录键） |

**命名与产物**（两边一致）：按作者分文件夹，`作者名\作者名-唯一ID.mp4` + 同名 `.json`
sidecar（作者/标题/标签/原链/下载时间/大小/SHA-256）+ 同名 `.png` 封面（B站）。
两套产物同路径互相去重——同一作品只会落一份。

## 应急回退用法（kit 不可用时）

```bash
node .agents/skills/social-media-download/scripts/download-social.mjs "<链接或分享文本>"
node .agents/skills/social-media-download/scripts/download-social.mjs info "<链接>"      # 只查不下载
node .agents/skills/social-media-download/scripts/download-social.mjs engine-check      # 环境自检
node .agents/skills/social-media-download/scripts/port-scan.mjs                         # 端口探测自测
```

stdout 一行 JSON：`{"ok": true, "data": {...}}` / `{"ok": false, "error": "..."}`；日志走 stderr。
已存在文件默认跳过（跳过时同样补写缺失的 sidecar/封面）；`--force` 覆盖。

## 判断依据（与 kit 版同源，便于对照排查）

- **路由只认链接特征** —— douyin/iesdouyin/v.douyin/纯数字ID → 抖音脚本
  （`scripts/download-douyin.mjs`）；b23.tv/bilibili.com/BV/av → B站脚本
  （`scripts/download-bilibili.mjs`）；baidu.com → 百度脚本（`scripts/download-baidu.mjs`）
- **百度是聚合壳，不直接下载** —— vsearch 聚合页静态 HTML 无数据、播放走 MSE、
  yt-dlp 不支持；策略是无头 Chrome 播放页面，从播放埋点 `loc` 提取原链再复用 B站流程
- **两平台引擎互不复用** —— 抖音强风控必须走浏览器；B站走 yt-dlp（签名/DASH 由上游维护）
- **抖音红线** —— 独立 profile 不碰用户会话；只按 PID 清理自己起的实例；
  默认无头 + UA 伪装；禁批量；禁签名逆向
- **B站红线** —— cookies 只能用户手动导出（`YT_DLP_COOKIES`），永不自动读浏览器登录态；
  yt-dlp exe 裸文本输出会剥掉非 ASCII 字符，含中文取值必须 `%(...)j` / `-J`
- **端口探测共用一个模块** —— `scripts/port-scan.mjs`（抖音/百度两脚本共用）；
  改端口逻辑后必跑它的自测（覆盖「空闲端口 / 占用顺延 / 耗尽报错」三用例）

## 配置（三级 .env 链：系统环境变量 > 当前项目根 .agents/.env > 本技能目录 .env）

| 键 | 必填 | 说明 |
|---|---|---|
| `DOUYIN_DOWNLOAD_DIR` | 抖音必填 | 抖音下载目录（模板见 `.env.example`） |
| `BILI_DOWNLOAD_DIR` | B站必填 | B站下载目录 |
| `CHROME_PATH` / `DOUYIN_DEBUG_PORT` / `DOUYIN_PROFILE_DIR` / `DOUYIN_CDP_URL` | 否 | 抖音路线（CDP 接缝可接指纹浏览器） |
| `YT_DLP_PATH` / `YT_DLP_COOKIES` | 否 | B站路线（cookies 须手动导出） |

本仓已配好项目根 `.agents/.env`。技能目录只放 `.env.example`、不放真实 `.env`
（技能须可移植）：换项目调用时把两个下载目录键加入该项目的 `.agents/.env`，
或设系统环境变量；缺键时脚本会报错并给出要加的确切行。

## §5 参考文件

| 文件 | 什么时候读 |
|---|---|
| `references/douyin-troubleshooting.md` | 抖音下载失败/风控/短链解析失败 |
| `references/douyin-escalation.md` | 担心风控：兜底梯子（人工验证→节奏→指纹浏览器 CDP）与使用红线 |
| `references/bilibili-troubleshooting.md` | B站下载失败/错误码/画质/cookies 升级 |
| `references/yt-dlp.md` | 扩展其他平台前必读：支持范围、探测流程、命令速查、实测坑 |

> 反馈：本技能随 social-media-copilot 项目维护。发现新问题请补进 references。
