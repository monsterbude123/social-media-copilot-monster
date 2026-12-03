#!/usr/bin/env node
/**
 * 探测抖音页面当前的 DOM 事实，定位扩展失效的选择器。
 *
 * 输出：新旧选择器命中数对照、页面全部 data-e2e 值、扩展注入的按钮文本、
 *       以及接口层的连通性（四个接口各返回什么）。
 *
 * stdout 只输出一行 JSON；日志走 stderr；成功退出 0、失败退出 1。
 * Node ESM >= 22（脚本用全局 WebSocket）。
 *
 * 前置：Chrome 需带调试端口启动且已装入扩展。
 *   node .agents/skills/social-media-download/scripts/extension-tools.mjs \
 *        load --ext "<项目>/output/chrome-mv3" --port 9444 --url "<抖音视频页>"
 */

const args = process.argv.slice(2);
const opt = (name, fallback = undefined) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const PORT = Number(opt("--port", "9444"));
const URL_MATCH = opt("--url", "douyin.com");
const EXT_ID = opt("--ext-id", "");

const log = (...a) => console.error("[probe-dom]", ...a);

// 运行时前置检查（Node >= 22 与全局 WebSocket）——别让 Agent 读源码猜
if (typeof WebSocket === "undefined") {
  console.error("[probe-dom] 需要 Node >= 22（脚本用全局 WebSocket），当前 " + process.version);
  process.exit(1);
}
const reply = (payload, code = 0) => {
  process.stdout.write(JSON.stringify(payload) + "\n");
  process.exit(code);
};

/**
 * 各平台/各版本的选择器对照。
 * 改版后跑一次就能看出哪些变了、哪些还能用。
 */
const SELECTORS = {
  // 抖音
  "dy.anchor.new": 'div[data-e2e="player-container"] xg-right-grid',
  "dy.anchor.legacy": 'div[data-e2e="feed-active-video"] xg-right-grid',
  "dy.anchor.anyGrid": "xg-right-grid",
  "dy.detail.container": 'div[data-e2e="video-detail"]',
  "dy.mix": 'div[data-e2e="aweme-mix"]',
  "dy.user.info": 'div[data-e2e="user-info"]',
  "dy.awemeIdAttr": "[data-e2e-vid]",
  "dy.awemeIdAttr2": "[data-aweme-id]",
  "dy.legacy.cardClass": ".account-card",
  "dy.legacy.mixClass": ".mix-detail-container",
  "dy.legacy.tagClass": ".under-title-tag",
  // 小红书
  "xhs.explore": 'div[data-e2e="explore-note-container"]',
  "xhs.note": 'div[data-e2e="note-detail-mask"]',
  "xhs.user": 'div[data-e2e="user-info"]',
  // 快手
  "ks.photo": 'div[data-e2e="photo-container"]',
  "ks.profile": 'div[data-e2e="profile-container"]',
};

function connectWs(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const ready = new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", rej, { once: true });
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const i = ++id;
      pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  return { ws, send, ready };
}

async function main() {
  let targets;
  try {
    targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  } catch (e) {
    reply(
      {
        ok: false,
        error: `连不上 ${PORT} 端口的 Chrome：${e.message}。先用本技能 extension-tools.mjs 的 load 子命令起一个带调试端口的实例。`,
      },
      1
    );
  }

  const page = targets.find((t) => t.type === "page" && (t.url || "").includes(URL_MATCH));
  if (!page) {
    reply(
      {
        ok: false,
        error: `没找到含 "${URL_MATCH}" 的页面。当前页面：\n` +
          targets.map((t) => `  [${t.type}] ${t.url}`).join("\n"),
      },
      1
    );
  }

  const pw = connectWs(page.webSocketDebuggerUrl);
  await pw.ready;

  const selectors = JSON.stringify(SELECTORS);
  const r = await pw.send("Runtime.evaluate", {
    expression: `(async () => {
      const SELECTORS = ${selectors};
      const out = { url: location.href, title: document.title };

      // 1) 选择器命中数
      out.selectorHits = {};
      for (const [k, sel] of Object.entries(SELECTORS)) {
        try { out.selectorHits[k] = document.querySelectorAll(sel).length; }
        catch (e) { out.selectorHits[k] = 'ERR:' + e.message; }
      }

      // 2) 页面当前全部 data-e2e 值
      out.dataE2e = [...new Set(
        [...document.querySelectorAll('[data-e2e]')].map(e => e.getAttribute('data-e2e'))
      )].sort();

      // 3) 扩展注入的按钮
      out.buttons = [];
      out.shadowHosts = 0;
      for (const h of document.querySelectorAll('*')) {
        if (!h.shadowRoot) continue;
        out.shadowHosts++;
        for (const b of h.shadowRoot.querySelectorAll('button')) {
          const t = b.textContent.trim();
          if (t) out.buttons.push(t);
        }
      }

      // 4) 扩展宿主元素（扩展一般用自定义标签名做宿主）
      out.extHosts = [...document.querySelectorAll('*')]
        .filter(e => e.tagName.toLowerCase().includes('social-media-copilot'))
        .map(e => e.tagName.toLowerCase());

      // 5) 接口层连通性：四个接口各返回什么
      const common = {
        aid: 6383, device_platform: 'webapp', channel: 'channel_pc_web',
        version_code: '170400', update_version_code: '170400', version_name: '17.4.0',
        pc_client_type: 1, pc_libra_divert: 'Windows', support_dash: 1, support_h265: 1,
        cookie_enabled: true, platform: 'PC', browser_language: navigator.language,
        browser_platform: navigator.platform, browser_online: navigator.onLine,
        screen_width: window.screen.width, screen_height: window.screen.height
      };
      const awemeId = (location.pathname.match(/\\d+/) || [])[0];
      out.awemeId = awemeId || null;
      out.api = {};
      if (awemeId) {
        const calls = [
          ['detail', '/aweme/v1/web/aweme/detail/?', { aweme_id: awemeId }],
          ['profile', '/aweme/v1/web/user/profile/other/?', {
            sec_user_id: 'MS4wLjABAAAAVVigDqX7V1yQHVYYavf6a5m_3jpN0eKla3TdqOs4BwetOYWo4qUWcvXVZIC6XkaT',
            source: 'channel_pc_web', publish_video_strategy_type: '2',
            personal_center_strategy: '1', profile_other_record_enable: '1', land_to: '1' }],
          ['post', '/aweme/v1/web/aweme/post/?', {
            sec_user_id: 'MS4wLjABAAAAVVigDqX7V1yQHVYYavf6a5m_3jpN0eKla3TdqOs4BwetOYWo4qUWcvXVZIC6XkaT',
            max_cursor: '0', count: '20', cut_version: '1' }],
          ['comment', '/aweme/v1/web/comment/list/?', {
            aweme_id: awemeId, cursor: '0', count: '20', item_type: '0' }],
        ];
        for (const [name, path, params] of calls) {
          try {
            const res = await fetch('https://www.douyin.com' + path +
              new URLSearchParams({ ...common, ...params }), { credentials: 'include' });
            const j = await res.json();
            const payload = j.aweme_detail || j.user || j.aweme_list || j.comments;
            out.api[name] = {
              http: res.status,
              status_code: j.status_code,
              status_msg: j.status_msg ?? null,
              items: Array.isArray(payload) ? payload.length : (payload ? 1 : 0),
            };
          } catch (e) { out.api[name] = { err: String(e).slice(0, 120) }; }
        }
        // 作品详情里的关键字段（判断图文/视频判定逻辑是否还成立）
        try {
          const res = await fetch('https://www.douyin.com/aweme/v1/web/aweme/detail/?' +
            new URLSearchParams({ ...common, aweme_id: awemeId }), { credentials: 'include' });
          const j = await res.json();
          const d = j.aweme_detail;
          out.detailFields = d ? {
            media_type: d.media_type,
            video_format: d.video?.format,
            has_play_addr: !!d.video?.play_addr,
            play_uri: d.video?.play_addr?.uri?.slice(0, 30),
            has_images: !!d.images?.length,
          } : null;
        } catch (e) { out.detailFields = { err: String(e).slice(0, 120) }; }
      }

      return JSON.stringify(out);
    })()`,
    returnByValue: true,
    awaitPromise: true,
  });
  pw.ws.close();

  if (r.result?.exceptionDetails) {
    reply(
      {
        ok: false,
        error: "页面内执行异常：" +
          (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text),
      },
      1
    );
  }

  const data = JSON.parse(r.result?.result?.value || "{}");
  const hits = data.selectorHits || {};

  // 判定：旧选择器命中 0 而新选择器命中 > 0 = 已定位到改版点
  const broken = [];
  for (const [k, v] of Object.entries(hits)) {
    if (v === 0 && k.includes("legacy")) broken.push(k);
  }

  reply({
    ok: true,
    data: {
      ...data,
      diagnosis: {
        buttonsInjected: (data.buttons || []).length,
        brokenSelectors: broken,
        apiHealthy: Object.values(data.api || {}).every(
          (a) => a.status_code === 0 && !a.err
        ),
        verdict:
          (data.buttons || []).length === 0
            ? "扩展 UI 未注入：先确认扩展已装上（extension-tools.mjs load），再查 selectorHits 里哪个该用哪个已归零"
            : broken.length
              ? "扩展已注入，但有选择器已失效：" + broken.join(", ")
              : "扩展注入正常，选择器无失效",
      },
    },
  });
}

main().catch((err) => reply({ ok: false, error: err?.message || String(err) }, 1));
