# 容器构建与验证

改完代码后必读，否则会在构建环节反复卡住。

## 构建

```bash
# 容器内构建，产物输出到宿主的 output/chrome-mv3（bind mount，无需拷贝）
docker run --rm -v "D:/workspace/apps/social-media-copilot:/work" -w /work \
  node:22-alpine sh -c '
    npm i -g pnpm@12 --silent
    pnpm install --allow-build esbuild --allow-build spawn-sync
    pnpm build
  '
```

**用 `node:22-alpine` 而不是 `mcr.microsoft.com/devcontainers/universal`**：
后者镜像 3.9GB，且本地经常被清理需要重拉（拉取时磁盘吃紧会整体卡住）。
alpine 只有 239MB，Node 22.23.x 满足 `.nvmrc` 要求。

项目里的 `.devcontainer/` 仍然保留（给 VS Code Dev Containers 用），
但**命令行构建用 alpine**，两者不冲突。

## 踩过的坑

### 1. lockfile 里 CDN tarball 缺 integrity

`xlsx` 从 `cdn.sheetjs.com` 拉 tarball，lockfile 里没有 integrity 字段，
新版 pnpm 拒绝安装：

```
ERR_PNPM_MISSING_TARBALL_INTEGRITY
  xlsx@https://cdn.sheetjs.com/... has no "integrity" field
```

修法是补上真实 sha512（用 `openssl dgst -sha512 -binary file.tgz | base64` 算）：

```yaml
resolution: {tarball: https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz, integrity: sha512-...}
```

### 2. pnpm 12 不再读 package.json 的 pnpm 字段

```bash
[WARN] The "pnpm" field in package.json is no longer read by pnpm.
      The following keys were ignored: "pnpm.onlyBuiltDependencies"
```

pnpm 12 改用 `--allow-build <包名>` 参数，或写进 `pnpm-workspace.yaml` 的
`allowBuilds:` 字段。命令行加参数最省事：

```bash
pnpm install --allow-build esbuild --allow-build spawn-sync
```

`package.json` 里的 `pnpm.onlyBuiltDependencies` 保留着——宿主机的 pnpm 10 认它。

### 3. `npm install -g pnpm@latest` 要求更高的 Node

```
npm error notsup Not compatible with your version of node/npm: npm@12.2.0
npm error notsup Required: {"node":"^22.22.2 || ^24.15.0 || >=26.0.0"}
```

`.nvmrc` 钉的 22.23.3 满足下限。装 pnpm 时用 `pnpm@12` 而不是 `@latest`。

### 4. 宿主机的 node_modules 装不了原生模块

在 Windows 上 `pnpm install` 装的 rollup 原生二进制是 Linux 版，
`wxt prepare` 会报 `Cannot find module @rollup/rollup-win32-x64-msvc`。

**结论：宿主机的 node_modules 不能用于构建**，一律走容器。

### 5. `.wxt/types` 里的路径是硬编码的

WXT 生成的 `imports.d.ts` 会写成容器内的绝对路径：

```ts
const sendMessage: typeof import('/work/src/utils/messaging')['sendMessage']
```

在宿主机上跑 `tsc` 会解析不到，于是 `sendMessage` / `onMessage` 全变成 `any`，
报出一堆「隐式 any」错误——**这些不是真错误**。

在容器里跑 `pnpm compile` 就正常。宿主机的 tsc 输出不可信。

## 类型检查

```bash
docker run --rm -v "D:/workspace/apps/social-media-copilot:/work" -w /work \
  node:22-alpine sh -c 'npm i -g pnpm@12 --silent && pnpm compile'
```

**当前基线**：`src/entrypoints/xhs.content/utils/parse-url.ts` 有 2 个
`TS7006` 报错（`Parameter 'a'/'b' implicitly has an 'any' type`），
是仓库原有问题，与新改动无关。新增代码不应引入新的报错。

## 验证链

改完选择器后按顺序走，每步都能独立判定成败：

| 步骤 | 命令 | 判据 |
|---|---|---|
| 构建 | `pnpm build` | `output/chrome-mv3/manifest.json` 生成 |
| 装入 | `chrome-extension-deploy` 的 `load` | 返回扩展 id |
| DOM | `probe-dom.mjs` | `buttons` 数组非空 |
| 接口 | `probe-dom.mjs` 的 `api` 字段 | 四个接口 `status_code: 0` |
| 端到端 | 实际点一次下载 | 文件落盘且能播放 |

**只验证到「按钮出现」是不够的**：DOM 层通了不代表接口层通。
抖音改版虽然不动接口，但扩展自己取字段的逻辑可能过期
（比如 `aweme.video.format` 返回 `"dash"` 那类问题，只有真正下载才会暴露）。

## Git 保护分支

直接推 `main` 会被 hook 拦截（`mm-gsd`：保护共享历史的评审闸）。
推特性分支再开 PR：

```bash
git checkout -b feature/xxx
git commit -F -
git push -u origin feature/xxx
gh api repos/<owner>/<repo>/pulls -X POST \
  -f title="..." -f head="feature/xxx" -f base="main" -F body=@body.md
```

注意：`gh pr create` 在本仓库报 `Head sha can't be blank`，用 `gh api` 的 REST 接口能成功。

## 持久安装扩展：只能人点，且会踩这几个坑

### 铁律

`Extensions.loadUnpacked` **不持久**，Chrome 重启即失效。
持久安装只有一条路：`chrome://extensions` → 「加载已打包的扩展程序」。

**这个原生目录选择器无法自动化**（实测 2026-11-28）：
点击按钮后不触发 `Page.fileChooserOpened`，页面里也没有隐藏的 `input[type=file]`，
因为对话框是浏览器进程画的系统窗口，CDP 够不着。必须由人在系统对话框里选目录。

### 可以自动化的部分

`chrome://extensions` 页面在 CDP 下**要等渲染完才能读到 DOM**——
页面加载后立刻探测会得到 `totalButtons: 0`，等 9 秒才拿得到。
（之前误判成「该页面无法自动化」，其实是探得太早。）

自动化能做的是：

1. 打开 `chrome://extensions`
2. 等 9 秒
3. 递归穿透所有 shadow root 找 `#devMode` 开关，CDP 派发鼠标事件点击
4. **开发者模式不开，「加载未打包的扩展程序」按钮 `visible: false`**
5. 点该按钮 → **弹出原生对话框，人工选目录**

`#devMode` 的位置（1440 宽窗口）：`(1203, 28)`；
`#loadUnpacked` 点击后的位置：`(106, 84)`。

### 多用户 Chrome：先搞清装到哪个 profile

Chrome 用户数据目录下有多个 profile（`Default` = 用户1、`Profile 1` = mutoubiao…）。
`Local State` 里 `profile.last_used` 指明上次用的是哪个。

查某个 profile 有哪些扩展：

```bash
node -e "
const fs=require('fs');
const base='C:/Users/<用户>/AppData/Local/Google/Chrome/User Data';
for(const d of fs.readdirSync(base)){
  const p=base+'/'+d+'/Secure Preferences';
  if(!fs.existsSync(p)) continue;
  const j=JSON.parse(fs.readFileSync(p,'utf8'));
  const ext=j.extensions?.settings||{};
  console.log(d, Object.keys(ext).length, '个扩展');
}"
```

注意：扩展配置在 **`Secure Preferences`**，不在 `Preferences` 里
（后者 `extensions.settings` 恒为空）。

`Secure Preferences` 有 `protection.macs` HMAC 签名，
**手改会被 Chrome 拒绝并重置整个扩展列表**，不要尝试。

### 装了之后怎么确认装的是哪个版本

看下载历史的 `by_ext_id`（见 `dom-drift-history.md`）：
本仓库构建的版本 ID 是 `meekcaifbpppmilodfmlbjmpaompobmo`，
商店版是 `ahlgeaindbdacjbpapjmdcdeandimhhn`。

`loadUnpacked` 加载的扩展在下载历史里 `by_ext_id` **为空**——
这是区分「临时加载」和「持久安装」最直接的信号。
