import { defineConfig } from "wxt";

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  srcDir: "src",
  outDir: "output",
  manifest: {
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'zh_CN',
    host_permissions: ["*://*.xiaohongshu.com/*", "*://*.douyin.com/*", "*://*.kuaishou.com/*"],
    permissions: ["activeTab", "downloads", "scripting", "storage"],
    options_ui: {
      page: "options.html",
      open_in_tab: true
    },
    web_accessible_resources: [{ resources: ["/icon/*"], matches: ["<all_urls>"] }],
  }
});
