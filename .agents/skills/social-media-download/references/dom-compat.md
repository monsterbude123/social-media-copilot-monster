# 插件路线：抖音改版 DOM 诊断（原 douyin-dom-compat 技能，合并入本技能）

抖音改前端时，扩展的按钮会**静默消失**——不报错、控制台干净、扩展列表里也正常。
因为插件是按 DOM 选择器把 UI 挂到页面上的，选择器一失效，挂载点找不到就什么都不做。

本篇教**用实测数据定位**，而不是靠猜。（随仓库 GPL-3.0。）

## 怎么做

- **第一件事：确认用户测的是哪个版本** —— 查下载历史的 `by_ext_id`，
  商店版 ID 是 `ahlgeaindb...`，本仓库构建的是 `meekcaifb...`。
  测错版本的话后面全是白忙
- **分清是「没装上」还是「装上了但选择器失效」** = 在目标页面上跑 `scripts/probe-dom.mjs`
  —— 一次跑完新旧选择器命中数、页面所有 `data-e2e` 值、注入的按钮文本
- **改完验证** = 重新构建 → `probe-dom.mjs` → `buttons` 数组非空即通过
- **失败岔路**：
  - 页面连得上但 `buttons` 为空 → content script 没注入，或挂载点失效
  - `buttons` 非空但按钮点了没反应 → 是 API 层的问题，不是 DOM 层
  - 文件下载了但名字是「下载 N」→ 扩展传了 Chrome 不接受的参数，或服务端
    Content-Disposition 覆盖
  - 页面打不开（需登录）→ 用 `--url` 手工指定页面

## 步骤

1. **确认用户测的版本** —— 查下载历史 `by_ext_id`；是商店版就先装本仓库版本再测；
   完成判据：确认 `by_ext_id` 是本仓库的 ID
2. **确认扩展已装且 content script 在跑** —— 打开目标页，检查扩展的宿主元素是否存在；
   完成判据：能看到扩展 UI 的宿主节点
3. **取当前页面的 DOM 事实** —— 跑探测脚本，拿到新旧选择器命中数与页面全部 `data-e2e`；
   完成判据：拿到对照数据
4. **区分失效点** —— 命中数为 0 的选择器即失效点；页面已改名的属性用新名；
   完成判据：每个失效选择器都有替代方案
5. **改选择器** —— 优先用稳定的 `data-e2e`，其次用结构关系；避免用 class 名
6. **构建并复验** —— 容器内构建 → 重新探测；完成判据：`buttons` 数组非空
   （构建的坑见 `build-and-verify.md`）
7. **端到端验证** —— 实际点一次下载，确认文件真的落盘；完成判据：产物存在且能播放

## 判断依据

- **版本确认为什么最先做** —— 用户常常一直在测**商店版**而不是你刚构建的版本
  （2026-11-28 实测就是这样）。商店版在 Chrome 158 上下载功能本身是坏的
  （传了 Chrome 不接受的 `size` 参数），表现是「文件生成了但叫『下载 N』」。
  不先确认版本，后面所有诊断都指向错误的方向。
- **为什么不能靠猜** —— 抖音前端把 class 名 hash 成无意义字符串
  （`LebMor1Z`、`PizujT86`），同一个页面刷新后还可能变。
  只有 `data-e2e` 是稳定的语义标记，靠它判断才靠谱。
- **对照方法** —— 扩展失效时页面**不会报错**，「看不出问题」不等于「没问题」。
  必须显式比较：新选择器命中数 > 0 且旧选择器命中数 = 0，才算定位到失效点。
- **选择优先级** —— `data-e2e` > 结构关系（父容器/子元素顺序）> 文本内容。
  最后一项最脆弱：文案一改就失效（历史上靠 `.account-card` 文本 === "图文" 判断图文/视频，
  改版后直接崩）。能用接口字段判断的（如 `media_type`），就别读页面文案。
- **为什么不能只验证按钮出现** —— 按钮出现只证明 DOM 层通了。接口层和下载层可能
  独立地坏掉：抖音接口返回 `status_code: 0` 但数据结构变了，扩展取的字段名过期了，
  或者传给 `downloads.download` 的参数 Chrome 不接受。必须实际点一次，并检查落盘文件名。

## 脚本

**直接执行下面的命令，不要先读脚本源码**；命令报错或输出不符合预期时才读源码。

脚本：本技能目录的 `scripts/probe-dom.mjs`（Node ESM ≥ 20.12，零依赖）。

```bash
# 1) 起一个带调试端口的 Chrome 并装入扩展（本技能 extension-tools.mjs）
node .agents/skills/social-media-download/scripts/extension-tools.mjs \
     load --ext "D:/workspace/apps/social-media-copilot/output/chrome-mv3" \
     --port 9444 --url "https://www.douyin.com/video/<作品ID>"

# 2) 探测当前已开着的抖音页面的 DOM 事实
node .agents/skills/social-media-download/scripts/probe-dom.mjs --port 9444 --url douyin.com
```

stdout 一行 JSON；日志走 stderr。改版后先查 `dom-drift-history.md`（历次改版对照表），
能省掉一轮实测；改完选择器后的构建与验证链见 `build-and-verify.md`。
