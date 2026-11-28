# 抖音 DOM 改版历史与选择器对照

改版后先查这里，能省掉一轮实测。每条都标注了实测日期与验证方式。

## 为什么 class 名不能用

抖音前端构建会把 class 名 hash 成无意义字符串。实测同一页面上的例子：

```
LebMor1Z   PizujT86   OeaWUf2h   vg6ZqNFG   ny627FHf   bnAnKmj1
```

而且这些字符串会随前端发布变化。所以：

- **不要**把 class 名写进选择器
- 历史上 `src/entrypoints/dy.content/utils/media.ts` 等处用过的
  `.account-card` / `.under-title-tag` / `.mix-detail-container` 全部失效，
  原因就是这类

`data-e2e` 是抖音自己打的语义标记，比 class 名稳定，是首选。

## 2026-10 改版（实测于 2026-11-28）

抖音网页端更新，扩展的挂载点全部失效。实测数据：

| 选择器 | 改版前 | 改版后 | 结论 |
|---|---|---|---|
| `div[data-e2e="feed-active-video"] xg-right-grid` | 1 | **0** | 失效 |
| `div[data-e2e="player-container"] xg-right-grid` | — | **1** | 新挂载点 |
| `[data-e2e-vid]`（取作品 ID） | 1 | **0** | 属性整体消失 |
| `[data-aweme-id]` | — | 30（首页卡片） | 首页改瀑布流后出现 |
| `.account-card`（判图文） | 1 | **0** | 失效 |
| `.under-title-tag`（判合集） | 1 | **0** | 失效 |
| `.mix-detail-container`（判合集） | 1 | **0** | 失效 |
| `div[data-e2e="aweme-mix"]`（判合集） | — | **2** | 替代品，仍在 |
| `div[data-e2e="video-detail"]` | — | 存在 | 替代品 |
| `div[data-e2e="user-info"]`（小红书/抖音共用） | 1 | **1** | 未变 |

### 首页架构也变了

- 改版前：`/` 是竖屏推荐流，靠 `feed-active-video` 定位当前激活视频
- 改版后：`/` 直接跳 `/jingxuan`，页面是卡片瀑布流
  （`jingxuanFeedList` + 每张卡带 `data-aweme-id`）
- 旧代码里的首页轮询逻辑（`recommendListener`）因此完全失效，已删除

### 修复后的选择器（2026-11-28 验证）

挂载点：

```js
const scoped = document.querySelectorAll('div[data-e2e="player-container"] xg-right-grid');
if (scoped.length > 0) return scoped[scoped.length - 1];
const anyGrid = document.querySelectorAll('xg-right-grid');
return anyGrid.length > 0 ? anyGrid[anyGrid.length - 1] : null;
```

合集判定（两个旧 class 都没了）：

```js
const isMix = !!document.querySelector('div[data-e2e="aweme-mix"]');
```

图文/视频判定（原来读页面中文文案「图文」，改版后崩了）：

```js
// media_type === 2 即图文。改用接口字段，不再依赖页面文案。
const isNote = aweme ? aweme.media_type === 2 : props.type === "note";
```

## 仍然稳定的锚点（2026-11-28 实测）

这些在改版前后都在，可以放心用：

- `xg-right-grid` —— 视频右侧操作栏（抖音）
- `div[data-e2e="user-info"]` —— 用户信息区（小红书、抖音都有）
- `div[data-e2e="aweme-mix"]` —— 合集容器
- `div[data-e2e="video-detail"]` —— 视频详情容器
- `div[data-e2e="player-container"]` —— 播放器容器

## 接口层：改版不影响

2026-11-28 实测，四个接口全部 `status_code: 0` 且返回真实数据：

| 接口 | 路径 | 返回 |
|---|---|---|
| 作品详情 | `/aweme/v1/web/aweme/detail/` | `aweme_detail` |
| 达人信息 | `/aweme/v1/web/user/profile/other/` | `user` |
| 达人作品 | `/aweme/v1/web/aweme/post/` | `aweme_list` |
| 评论列表 | `/aweme/v1/web/comment/list/` | `comments` |

**结论：抖音改版只动 DOM，不动接口。**
所以「按钮不出现」几乎总是 DOM 层问题，不要一上来就去查接口或签名。

### 但有个字段坑

`aweme.video.format` 返回的是**播放协议名**（实测为 `"dash"`），不是文件容器格式。
拿它拼扩展名会让 Chrome 认不出、回退按 `Content-Type` 改写成 `.mp4`；
走自定义目录写入时则会真的存成 `.dash` 文件。固定用 `.mp4`。

## 各平台选择器速查

### 抖音

| 用途 | 选择器 |
|---|---|
| 视频右侧操作栏（挂载点） | `div[data-e2e="player-container"] xg-right-grid` |
| 视频详情容器 | `div[data-e2e="video-detail"]` |
| 合集 | `div[data-e2e="aweme-mix"]` |
| 用户信息 | `div[data-e2e="user-info"]` |
| 作品 ID（路径） | `location.pathname` 匹配 `/^\/(video\|note)\/(\d+)$/` |
| 作品 ID（弹窗形态） | `url.searchParams.get('modal_id')` |

### 小红书

| 用途 | 选择器 |
|---|---|
| 笔记卡片 | `div[data-e2e="explore-note-container"]` |
| 笔记详情 | `div[data-e2e="note-detail-mask"]` |
| 用户信息 | `div[data-e2e="user-info"]` |

### 快手

| 用途 | 选择器 |
|---|---|
| 作品容器 | `div[data-e2e="photo-container"]` |
| 用户主页 | `div[data-e2e="profile-container"]` |

小红书与快手的选择器**尚未经历同等强度的实测**（本次只修了抖音），
改版后用 `probe-dom.mjs` 跑一遍确认，不要照抄。

## 探测脚本用法

```bash
# 1) 起一个带调试端口的 Chrome 并装入扩展
node "C:\Users\septe\.agents\skills\chrome-extension-deploy\scripts\run.mjs" \
     load --ext "D:/workspace/apps/social-media-copilot/output/chrome-mv3" \
     --port 9444 --url "https://www.douyin.com/video/<作品ID>"

# 2) 探测页面事实
node scripts/probe-dom.mjs --port 9444 --url douyin.com
```

输出里 `selectorHits` 是新旧选择器的命中数对照，`brokenSelectors` 是已失效项，
`api` 是四个接口的状态，`diagnosis.verdict` 给出结论。
