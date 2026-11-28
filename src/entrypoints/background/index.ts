/**
 * Copyright (c) Andy Zhou. (https://github.com/iszhouhua)
 *
 * This source code is licensed under the GPL-3.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { getDirectoryHandle, writeFileToDirectory, writeMetadataSidecar } from "@/utils/download-dir";

export default defineBackground(() => {
    onMessage('openPopup', () => {
        return browser.action.openPopup();
    });

    onMessage('openTaskDialog', ({ data, sender }) => {
        return sendMessage('openTaskDialog', data, sender.tab?.id);
    });

    onMessage('fetch', ({ data, sender }) => {
        return browser.scripting.executeScript({
            target: {
                tabId: sender.tab?.id!
            },
            world: "MAIN",
            // @ts-ignore
            func: (data) => window.fetch(data.url, data).then(res => res.json()).catch(() => null),
            args: [data]

        }).then(res => res?.[0]?.result);
    });

    onMessage('mnsv2', ({ data, sender }) => {
        return browser.scripting.executeScript({
            target: {
                tabId: sender.tab?.id!
            },
            world: "MAIN",
            func: (a,b,c) => {
                // @ts-ignore
                return window["mnsv2"](a,b,c);
            },
            args: data

        }).then(res => res?.[0]?.result as any);
    });

    onMessage('download', ({ data }) => {
        return downloadFile(data);
    });
});

/**
 * 下载文件。用户在 options 页指定了目录就直接写进去，否则回退 Chrome 的下载目录。
 * chrome.downloads.download 不接受绝对路径（会抛 Invalid filename），
 * 所以自定义目录只能靠 File System Access API 实现。
 */
async function downloadFile(option: TaskDownloadOption): Promise<boolean> {
    const dir = await getDirectoryHandle();
    if (dir) {
        try {
            const bytes = await writeFileToDirectory(dir, option.filename, option.url, option.data);
            if (option.meta) {
                // 元数据 sidecar 写失败不影响媒体文件本身，仅留档报错
                await writeMetadataSidecar(dir, option.filename, bytes, option.meta)
                    .catch((err) => console.error('[download] 元数据 sidecar 写入失败', err));
            }
            return true;
        } catch (err) {
            console.error('[download] 写入自定义目录失败，回退到默认下载目录', err);
        }
    }
    // downloads API 只认这三个参数（size 是插件自定义的展示用字段，Chrome 不接受）
    const { filename, url } = option;
    const id = await browser.downloads.download({ filename, url });
    return id !== undefined;
}