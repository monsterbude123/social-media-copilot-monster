# 社媒助手

> **本仓库说明**
>
> 这是基于上游开源项目 [iszhouhua/social-media-copilot](https://github.com/iszhouhua/social-media-copilot) 的衍生版本，沿用其 GPL-3.0 许可证，原始版权归属原作者 Andy Zhou。
>
> 本仓库在此基础上做的事：修复抖音网页端改版导致的插件失效、补齐容器化开发环境、提供一键安装脚本与挂载点回归验证脚本、沉淀 Agent 直采技能 `social-media-download`（发链接即可让 Agent 直接下载，免装插件）。
>
> 本仓库作者：monsterbude123

日常工作中，经常会有从需要各社媒平台采集数据的场景，在使用量不大的情况下，手动处理，太麻烦；用其他产品，可能很贵或需要自己配置非常复杂的开发环境。

所以，本人开发了社媒助手插件，只需在浏览器上安装此插件，即可实现数据采集的自给自足。无需进行任何额外的操作！

目前开源版支持的平台有小红书、抖音、快手，其他平台敬请期待！

## 版本说明

插件目前共分为三个版本，分别是[商店版](https://chromewebstore.google.com/detail/iecafjejbggeoldcjiehgoolokaebpdf)、[开源版](https://github.com/iszhouhua/social-media-copilot/tree/main)、[server版](https://github.com/iszhouhua/social-media-copilot/tree/server)

其中，`商店版`功能最全面，但是不开源。`开源版`和`server版`均开源。

商店版安装地址：[https://chrome.google.com/webstore/detail/iecafjejbggeoldcjiehgoolokaebpdf](https://chrome.google.com/webstore/detail/iecafjejbggeoldcjiehgoolokaebpdf)

开源版安装地址：[https://chrome.google.com/webstore/detail/ahlgeaindbdacjbpapjmdcdeandimhhn](https://chrome.google.com/webstore/detail/ahlgeaindbdacjbpapjmdcdeandimhhn)

### [商店版](https://chromewebstore.google.com/detail/iecafjejbggeoldcjiehgoolokaebpdf)

商店版拥有最完整的功能，开箱即用，优先维护，但是不开源。目前支持的平台有小红书、抖音、哔哩哔哩、快手、TikTok等。

### [server版](https://github.com/iszhouhua/social-media-copilot/tree/server)

通过API进行调用，且支持自定义部署，维护于[server](https://github.com/iszhouhua/social-media-copilot/tree/server)分支中，适合需要通过API获取数据的用户。

该分支**服务器端**对外提供`HTTP`服务，通过[socket.io](https://github.com/socketio/socket.io)将请求代理到**插件端**，由插件端发起实际请求并将结果回调给**服务器端**。


### [开源版（当前分支）](https://github.com/iszhouhua/social-media-copilot/tree/main)

基于社媒助手`v0.x`版本的代码进行开源，维护于[main](https://github.com/iszhouhua/social-media-copilot/tree/main)分支中，会做一些基础功能的维护，供大家学习交流使用。

开源版目前支持的主要功能如下：

|   平台   | 无水印视频/图片下载 | 采集指定作品的数据 | 采集指定作品的评论 | 采集指定创作者的数据 | 采集指定创作者的作品 |
| :------: | :-----------------: | :----------------: | :----------------: | :------------------: | :------------------: |
|  小红书  |          ✅          |         ✅          |         ✅          |          ✅           |          ✅          |
|   抖音   |          ✅          |         ✅          |         ✅          |          ✅           |          ✅          |
|   快手   |          ✅          |         ✅          |         ✅          |           ✅          |          ✅          |

## 项目结构

```text
.
├── src/                    # 源代码
│   ├── assets/             # 资源目录
│   ├── components/         # 公共组件
│   ├── entrypoints/        # 插件入口
│   │   ├── background/     # 插件的background
│   │   ├── popup/          # 插件的popup
│   │   ├── xhs.content/    # 小红书平台相关脚本
│   │   └── dy.content/     # 抖音平台相关脚本
│   │   └── ks.content/     # 快手平台相关脚本
│   ├── public/             # 静态文件
│   └── utils/              # 工具函数
├── output/                 # 项目编译输出目录
├── docs/                   # 文档与截图
│   ├── images/             # 项目截图
│   ├── dy.md               # 抖音功能介绍
│   └── xhs.md              # 小红书功能介绍
│   ├── ks.md               # 快手功能介绍
├── package.json            # 项目依赖配置
├── README.md               # 项目说明
└── wxt.config.ts           # WXT配置文件

```

## 功能说明

 - [点击查看抖音功能说明](./docs/dy.md)

 - [点击查看小红书功能说明](./docs/xhs.md)

## 快速开始

项目运行需要`NodeJS`，请自行安装运行环境。

> 推荐使用pnpm，也可使用其他依赖管理工具，如：npm、yarn、cnpm等

```bash
# 安装依赖
pnpm install
# 运行项目
pnpm dev
```

项目运行成功后，打开自己的Chrome浏览器，进入插件管理面板（`chrome://extensions/`）->开启开发者模式->加载未打包的扩展程序->选择`output/chrome-mv3`目录

项目核心框架为[WXT](https://github.com/wxt-dev/wxt)，具体可见：[WXT文档](https://wxt.dev)

## 容器化开发

仓库内置 [Dev Container](https://containers.dev/) 配置，用 VS Code 打开项目目录后执行
`Dev Containers: Reopen in Container` 即可获得一致的开发环境。

```bash
# 容器内构建
pnpm build          # 产物输出到 output/chrome-mv3
```

Node 版本钉在 `.nvmrc`，容器内的工具链由 `.devcontainer/setup-toolchain.sh` 安装。

## 一键安装到本机 Chrome

Chrome 137 起 `--load-extension` 命令行开关已被移除，命令行挂载扩展的路子失效。
`install-to-chrome.cmd` 通过 DevTools 协议的 `Extensions.loadUnpacked` 完成安装：

```powershell
# 双击 install-to-chrome.cmd，或：
powershell -ExecutionPolicy Bypass -File .\install-to-chrome.ps1
```

脚本会关闭当前 Chrome、带调试参数临时重启、装入插件、再以普通方式重新打开。
装完插件会永久留在你的 Chrome 配置里，以后改了代码重新构建后重跑一次即可覆盖更新。

## 自定义下载目录

默认使用 Chrome 的下载目录。若要采集到 D 盘等指定位置，点插件图标 →「设置」，
在打开的设置页选择目标目录即可（需授权一次）。

选择后文件写入所选目录，**按作者分文件夹**，文件命名为「作者名-视频ID」：

```
D:\workspace\ai-video-note\抖音采集\探影之旅\探影之旅-7668629179985923343.mp4
```

同一作者的作品自动聚在一起，插件与 Agent 下载互相去重。每个作品旁会生成
同名 `.json` 元数据（作者、标题、标签、原链、下载时间、大小、SHA-256），
Civitai 式 sidecar——文件夹整体搬移后溯源信息不丢。

技术上用的是 File System Access API：`chrome.downloads.download` 只接受相对于
Chrome 下载目录的路径，绝对路径会直接报 `Invalid filename`，无法指定到目录之外。

## Agent 采集路线（Skill）

社媒视频下载能力已托管到通用技能合集 **holy-agents-kits**（技能名 `social-media-video-download`）：
把抖音/B站/百度链接直接发给 Agent，它起独立浏览器（抖音）、调用 yt-dlp（B站），
或从聚合页埋点提取原链（百度）完成下载——不经插件、不碰日常浏览器会话。

```bash
npx holy-agents-kits@latest install social-media-video-download --force
node ~/.agents/skills/social-media-video-download/scripts/download-social.mjs "<链接>"
```

本仓库保留两份相关技能：

| 技能 | 定位 |
|---|---|
| `.agents/skills/social-media-download/` | **备份副本**：与 kit 版做实现对比、kit 不可用时应急回退 |
| `.agents/skills/social-media-copilot-extension/` | **插件路线**：装扩展进 Chrome、抖音改版 DOM 诊断、构建验证 |

产物约定三处一致：按作者分文件夹 + 同名 `.json` 元数据（作者/标题/标签/原链/大小/SHA-256）
+ 封面，插件与技能互相去重。

## 抖音挂载点回归验证

插件靠 DOM 选择器把按钮挂到抖音页面上，抖音一改前端就会**静默失效**——不报错，只是按钮不见了。
上游最后一次修复停在 2026-08-31，这类问题会反复出现。

```bash
node scripts/verify-douyin.mjs
```

脚本连到带调试端口的 Chrome，刷新抖音视频页，检查按钮是否真的渲染出来。
抖音再次改版导致失效时，用它对比新旧锚点命中数即可定位。

## Star History

[![Star History Chart](https://star-history.dera.page/svg?repos=iszhouhua/social-media-copilot&type=Date)](https://star-history.dera.page/#iszhouhua/social-media-copilot&Date)

## ⚠️ 免责声明

本项目仅供学习和研究目的，不得用于任何商业活动，请在下载后24小时内删除。用户在使用本项目时应遵守所在地区的法律法规，对于违法使用所导致的后果，本项目及作者不承担任何责任。

本项目可能存在未知的缺陷和风险（包括但不限于设备损坏和账号封禁等），使用者应自行承担使用本项目所产生的所有风险及责任。 作者不保证本项目的准确性、完整性、及时性、可靠性，也不承担任何因使用本项目而产生的任何损失或损害责任。

使用本项目即表示您已阅读并同意本免责声明的全部内容。如果您对上述声明有任何疑问或不同意，请不要使用本项目的代码和功能。如果您使用了本项目的代码和功能，则视为您已完全理解并接受上述免责声明，并自愿承担使用本项目的一切风险和后果。

本项目的知识产权归开发者所有。本项目受到著作权法和国际著作权条约以及其他知识产权法律和条约的保护。用户在遵守本声明及相关法律法规的前提下，可以下载和使用本项目。

关于本项目的最终解释权归开发者所有。开发者保留随时更改或更新本免责声明的权利。
