#!/usr/bin/env node
/**
 * Chrome 扩展部署工具（Node ESM，零依赖，需 Node >= 22——脚本用全局 WebSocket）。
 * stdout 只输出一行 JSON；日志走 stderr；成功退出 0、失败退出 1。
 *
 * 子命令：
 *   load    把本地扩展装进一个独立调试实例（不碰用户日常浏览器）
 *   list    列出调试实例里的扩展页面与 worker
 *   verify  连到已开的调试实例，检查扩展是否注入页面
 *   install 把扩展装进用户日常 Chrome（会关掉并重启浏览器）
 */

import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name, fallback = undefined) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const has = (name) => args.includes(name);

const PORT = Number(opt("--port", "9444"));
const EXT = opt("--ext", "");
const EXT_ID = opt("--ext-id", "");
const PROFILE = opt("--profile", "");
const URL = opt("--url", "");
const NO_RELAUNCH = has("--no-relaunch");

const log = (...a) => console.error("[extension-tools]", ...a);

// 运行时前置检查（Node >= 22 与全局 WebSocket）——别让 Agent 读源码猜
if (typeof WebSocket === "undefined") {
  console.error("[extension-tools] 需要 Node >= 22（脚本用全局 WebSocket），当前 " + process.version);
  process.exit(1);
}
const reply = (payload, code = 0) => {
  process.stdout.write(JSON.stringify(payload) + "\n");
  process.exit(code);
};

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    path.join(os.homedir(), "AppData/Local/Google/Chrome/Application/chrome.exe"),
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error("找不到 chrome.exe");
}

function chromeVersion(chrome) {
  try {
    return execSync(`"${chrome}" --version`, { encoding: "utf8", timeout: 20000 }).trim();
  } catch {
    return "unknown";
  }
}

/** Chrome 用户数据根目录（Default 的上一层） */
function userDataDir() {
  const explicit = opt("--user-data-dir", "");
  if (explicit) return path.resolve(explicit);
  const candidates = [
    path.join(os.homedir(), "AppData", "Local", "Google", "Chrome", "User Data"),
    path.join(os.homedir(), "AppData", "Local", "Microsoft", "Edge", "User Data"),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error("找不到 Chrome 用户数据目录，用 --user-data-dir 指定");
}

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
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve) => {
      const i = ++id;
      pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  return { ws, send, ready };
}

async function waitForEndpoint(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      if (v.webSocketDebuggerUrl) return v.webSocketDebuggerUrl;
    } catch {
      /* 端口还没起来 */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

async function loadExtension(port, extPath) {
  const wsUrl = await waitForEndpoint(port);
  if (!wsUrl) throw new Error("DevTools 端点 30 秒内未就绪");
  const { send, ready, ws } = connectWs(wsUrl);
  await ready;
  const resp = await send("Extensions.loadUnpacked", { path: extPath });
  ws.close();
  if (resp.error) throw new Error(`loadUnpacked 失败：${resp.error.message}`);
  if (!resp.result?.id) throw new Error(`loadUnpacked 未返回扩展 id：${JSON.stringify(resp)}`);
  return resp.result.id;
}

async function cmdLoad() {
  if (!EXT) throw new Error("缺 --ext <扩展目录>");
  const extPath = path.resolve(EXT);
  if (!fs.existsSync(path.join(extPath, "manifest.json"))) {
    throw new Error(`${extPath} 下没有 manifest.json，先构建`);
  }
  const chrome = findChrome();
  const profile = PROFILE
    ? path.resolve(PROFILE)
    : path.join(os.tmpdir(), `chrome-ext-debug-${PORT}`);

  // 用 PowerShell 启动：Node 的 spawn 启动的 Chrome 调试端口不开（实测），Start-Process 正常
  const psArgs = [
    `--remote-debugging-port=${PORT}`,
    "--remote-debugging-address=127.0.0.1",
    "--enable-unsafe-extension-debugging",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    URL || "about:blank",
  ]
    .map((a) => `'${a.replace(/'/g, "''")}'`)
    .join(",");
  try {
    execSync(
      `powershell -NoProfile -Command "Start-Process -FilePath '${chrome.replace(/'/g, "''")}' -ArgumentList ${psArgs}"`,
      { stdio: "ignore", timeout: 30000 }
    );
  } catch (err) {
    throw new Error(`启动 Chrome 失败：${err.message}`);
  }

  const id = await loadExtension(PORT, extPath);
  return {
    ok: true,
    data: {
      extensionId: id,
      port: PORT,
      profile,
      chrome: chromeVersion(chrome),
      note: "已装入独立调试实例。装进日常 Chrome 用 install 子命令。",
    },
  };
}

async function cmdList() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const list = targets
    .filter((t) => (t.url || "").startsWith("chrome-extension://"))
    .map((t) => ({ type: t.type, url: t.url }));
  return { ok: true, data: { port: PORT, extensions: list } };
}

async function cmdVerify() {
  if (!EXT_ID) throw new Error("缺 --ext-id <扩展 id>");
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === "page" && (t.url || "").includes(URL));
  if (!page) {
    throw new Error(
      "没找到目标页面。当前页面：\n" +
        targets.map((t) => `  [${t.type}] ${t.url}`).join("\n")
    );
  }

  // 判定注入只需要看页面 DOM，不依赖 service worker。
  // SW 空闲会被回收，但页面上的 content script 照常工作。
  const pw = connectWs(page.webSocketDebuggerUrl);
  await pw.ready;
  const r = await pw.send("Runtime.evaluate", {
    expression: `JSON.stringify({
      url: location.href,
      shadowHosts: [...document.querySelectorAll('*')].filter(e => e.shadowRoot).length,
      extButtons: (() => {
        const out = [];
        for (const h of document.querySelectorAll('*')) {
          if (!h.shadowRoot) continue;
          for (const b of h.shadowRoot.querySelectorAll('button')) {
            const t = b.textContent.trim();
            if (t) out.push(t);
          }
        }
        return out;
      })()
    })`,
    returnByValue: true,
  });
  pw.ws.close();

  const parsed = JSON.parse(r.result?.result?.value || "{}");
  return {
    ok: true,
    data: {
      page: parsed.url,
      shadowHosts: parsed.shadowHosts,
      buttons: parsed.extButtons,
      note:
        parsed.shadowHosts > 0
          ? "扩展 UI 已注入。buttons 列出注入的按钮文本，为空说明 content script 尚未挂载 UI。"
          : "扩展 UI 未注入页面：content script 没跑，或选择器失效。",
    },
  };
}

/**
 * 把扩展装进用日常 profile 启动的 Chrome 实例。
 * 注意：Extensions.loadUnpacked 只对当前会话有效，Chrome 重启后扩展会消失。
 * 长期使用必须由用户在 chrome://extensions 手动「加载已打包的扩展程序」——
 * 那个页面在 CDP 下是受限上下文，无法自动化。
 *
 * 流程：确认 Chrome 全退 -> 带调试参数和日常 profile 重启 -> CDP 装扩展 -> 保持运行。
 * 装完不自动重启（重启就丢），让用户先验证效果。
 */
async function cmdInstall() {
  if (!EXT) throw new Error("缺 --ext <扩展目录>");
  const extPath = path.resolve(EXT);
  if (!fs.existsSync(path.join(extPath, "manifest.json"))) {
    throw new Error(`${extPath} 下没有 manifest.json，先构建`);
  }
  const chrome = findChrome();

  const taskkill = (force) => {
    try {
      execSync(`taskkill ${force ? "/F " : ""}/IM chrome.exe`, { stdio: "ignore", timeout: 20000 });
    } catch {
      /* 有进程杀不掉是常态 */
    }
  };
  // 必须确认进程真的清零：只要还有一个 Chrome 活着，它就会占住默认 profile 的锁，
  // 之后带调试参数启动的实例会把启动请求转交给它，调试参数被忽略、
  // 调试端口根本不开（表现为「进程在但连不上」）。
  const chromeAlive = () => {
    try {
      const out = execSync(`tasklist /FI "IMAGENAME eq chrome.exe" /NH`, {
        encoding: "utf8",
        timeout: 15000,
        stdio: ["ignore", "pipe", "ignore"],
      });
      return /chrome\.exe/i.test(out);
    } catch {
      return false;
    }
  };
  taskkill(false);
  await new Promise((r) => setTimeout(r, 3000));
  taskkill(true);
  for (let i = 0; i < 15 && chromeAlive(); i++) {
    await new Promise((r) => setTimeout(r, 500));
  }
  if (chromeAlive()) {
    throw new Error("Chrome 进程未清干净，无法接管默认 profile。手动关掉所有 Chrome 后重试。");
  }
  // 必须删掉 profile 的 lockfile：进程被杀后锁文件可能残留，
  // 新实例启动时会因抢不到锁而退化成「把启动请求转交给已有实例」——
  // 结果是进程起来了但调试端口根本不开（netstat 查不到监听）。
  // 删完再等一会：Chrome 被杀时锁文件可能正在被释放，
  // 立刻删掉会被它重新写回来。
  const udd = userDataDir();
  await new Promise((r) => setTimeout(r, 2000));
  for (let i = 0; i < 5; i++) {
    try {
      fs.unlinkSync(path.join(udd, "lockfile"));
    } catch {
      /* 已不存在 */
    }
    await new Promise((r) => setTimeout(r, 800));
    if (!fs.existsSync(path.join(udd, "lockfile"))) break;
  }
  log("lockfile 状态:", fs.existsSync(path.join(udd, "lockfile")) ? "仍存在" : "已清理");

  // 用 PowerShell 启动 Chrome：实测 Node 的 spawn 启动的 Chrome 即使命令行完全正确，
  // 调试端口也不监听（进程在、lockfile 在，就是端口不开），
  // 而 Start-Process 启动的同一个命令行则正常。改用已验证可靠的方式。
  const psArgs = [
    `--remote-debugging-port=${PORT}`,
    "--remote-debugging-address=127.0.0.1",
    "--enable-unsafe-extension-debugging",
    `--user-data-dir=${userDataDir()}`,
  ]
    .map((a) => `'${a.replace(/'/g, "''")}'`)
    .join(",");
  try {
    execSync(
      `powershell -NoProfile -Command "Start-Process -FilePath '${chrome.replace(/'/g, "''")}' -ArgumentList ${psArgs}"`,
      { stdio: "ignore", timeout: 30000 }
    );
  } catch (err) {
    throw new Error(`启动 Chrome 失败：${err.message}`);
  }

  let id;
  try {
    id = await loadExtension(PORT, extPath);
  } catch (err) {
    throw new Error(`${err.message}（Chrome 已关闭，请手动重开）`);
  }

  // 不重启 Chrome：loadUnpacked 装入的扩展只在当前会话有效，重启即丢。
  // 保持当前实例运行，用户可以立刻验证效果。
  // 需要长期使用请在 chrome://extensions 手动「加载已打包的扩展程序」。
  if (NO_RELAUNCH) {
    taskkill(true);
    await new Promise((r) => setTimeout(r, 1500));
    spawn(chrome, [], { detached: true, stdio: "ignore" }).unref();
  }

  return {
    ok: true,
    data: {
      extensionId: id,
      chrome: chromeVersion(chrome),
      keptAlive: !NO_RELAUNCH,
      note: NO_RELAUNCH
        ? "扩展已装入但 Chrome 已按要求重启，扩展已随之消失（loadUnpacked 不持久）。"
        : "扩展已装入当前运行的 Chrome，重启后会消失。长期使用需在 chrome://extensions 手动「加载已打包的扩展程序」。",
    },
  };
}

const handlers = { load: cmdLoad, list: cmdList, verify: cmdVerify, install: cmdInstall };

async function main() {
  if (!cmd || !handlers[cmd]) {
    throw new Error(
      "用法：run.mjs <load|list|verify|install> [选项]\n" +
        "  load    --ext <目录> [--port 9444] [--profile <目录>] [--url <网址>]\n" +
        "  list    [--port 9444]\n" +
        "  verify  --ext-id <id> [--port 9444] [--url <网址片段>]\n" +
        "  install --ext <目录> [--port 9444] [--user-data-dir <Chrome用户数据根目录>] [--no-relaunch]\n" +
        "\n" +
        "  install 用日常 profile 启动 Chrome 并装入扩展，但 loadUnpacked 不持久，\n" +
        "  Chrome 重启后扩展会消失。长期使用请在 chrome://extensions 手动安装。"
    );
  }
  reply(await handlers[cmd]());
}

main().catch((err) => reply({ ok: false, error: err?.message || String(err) }, 1));
