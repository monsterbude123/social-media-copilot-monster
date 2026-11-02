/**
 * 抖音网页端挂载点回归验证。
 *
 * 抖音改前端是常态，上游最后一次修复停在 2026-08-31。插件靠 DOM 选择器把按钮挂到页面上，
 * 抖音一改选择器就整站失效，且失效方式是「静默不出现」——不报错，只是按钮没了。
 * 这个脚本在真实 Chrome 里跑一遍，检查按钮是否真的渲染出来了。
 *
 * 前置：Chrome 需带调试端口启动，且已装好本插件。
 *   chrome.exe --remote-debugging-port=9444 --remote-debugging-address=127.0.0.1 \
 *              --enable-unsafe-extension-debugging \
 *              --user-data-dir=<临时目录> \
 *              --load-extension=<项目>/output/chrome-mv3
 * 注意 Chrome 137+ 已移除 --load-extension，装插件请用 install-to-chrome.ps1。
 *
 * 用法：
 *   node scripts/verify-douyin.mjs                      # 用默认端口 9444
 *   CDP_PORT=9444 node scripts/verify-douyin.mjs        # 指定端口
 */

const PORT = process.env.CDP_PORT || 9444;
const HOST_SELECTOR = "social-media-copilot-dy-video";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page" && t.url.includes("douyin.com"));
if (!page) {
  console.error("未找到抖音标签页。当前打开的页面：");
  for (const t of targets) console.error(`  [${t.type}] ${t.url}`);
  console.error("\n请先在带调试端口的 Chrome 里打开一个抖音视频页。");
  process.exit(1);
}
console.log("目标页：", page.url);

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++id;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) {
    return "EXCEPTION: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  }
  return r.result?.result?.value;
};

// 刷新页面，让 content script 重新注入
await send("Page.enable");
await send("Page.reload", { ignoreCache: false });
console.log("已刷新页面，等待 content script 注入…");
await new Promise((r) => setTimeout(r, 12000));

const report = await evaluate(`(async () => {
  await new Promise(r => setTimeout(r, 3000));
  const host = document.querySelector(${JSON.stringify(HOST_SELECTOR)});
  const out = {
    url: location.href,
    // 当前有效的挂载点
    anchor_player_container_grid: document.querySelectorAll('div[data-e2e="player-container"] xg-right-grid').length,
    // 已下线的旧挂载点，保留用于确认改版历史
    anchor_legacy_feed_grid: document.querySelectorAll('div[data-e2e="feed-active-video"] xg-right-grid').length,
    aweme_mix: document.querySelectorAll('div[data-e2e="aweme-mix"]').length,
    host_exists: !!host,
  };
  if (host && host.shadowRoot) {
    const btns = [...host.shadowRoot.querySelectorAll('button')];
    out.buttons = btns.map(b => b.textContent.trim()).filter(Boolean);
    out.button_count = btns.length;
    const r = host.getBoundingClientRect();
    out.host_rect = { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left) };
    out.visible = r.width > 0 && r.height > 0;
  }
  return JSON.stringify(out, null, 2);
})()`);

console.log("=== 验证结果 ===");
console.log(report);
ws.close();

const parsed = JSON.parse(report);
if (!parsed.host_exists || !parsed.button_count) {
  console.error("\n[FAIL] 插件按钮没有渲染出来。");
  console.error("最常见原因：抖音又改了 DOM，锚点选择器需要更新。");
  console.error("对照 src/entrypoints/dy.content/ui/video-detail.tsx 里的 anchor 函数。");
  process.exit(1);
}
console.log(`\n[PASS] 按钮已渲染：${parsed.buttons.join(" / ")}`);
