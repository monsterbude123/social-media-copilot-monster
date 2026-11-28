/**
 * 下载目录管理：用户选定目录后，文件直接落到该目录，不再走 Chrome 的下载目录。
 *
 * 为什么不用 chrome.downloads.download 的绝对路径：Chrome 会直接抛 "Invalid filename"，
 * downloads API 只允许写到默认下载目录下的相对路径。所以自定义目录必须走
 * File System Access API —— 用 showDirectoryPicker 拿到目录句柄，存进 IndexedDB，
 * 由 service worker 取出后直接写文件。
 */

const DB_NAME = "social-media-copilot";
const DB_VERSION = 1;
const STORE = "handles";
const KEY = "download-dir";

/** IndexedDB 存取：FileSystemDirectoryHandle 只能结构化克隆后存进 IndexedDB */
function openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE)) {
                db.createObjectStore(STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
    const db = await openDb();
    try {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).put(handle, KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

export async function getDirectoryHandle(): Promise<FileSystemDirectoryHandle | undefined> {
    const db = await openDb();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, "readonly");
            const req = tx.objectStore(STORE).get(KEY);
            req.onsuccess = () => resolve(req.result as FileSystemDirectoryHandle | undefined);
            req.onerror = () => reject(req.error);
        });
    } finally {
        db.close();
    }
}

export async function clearDirectoryHandle(): Promise<void> {
    const db = await openDb();
    try {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            tx.objectStore(STORE).delete(KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

/**
 * 把相对路径写成目录下的完整路径，并建出中间目录。
 * filename 形如 "7668629179985923343/描述.mp4"，第一段是作品 ID 子目录。
 */
async function resolveTargetPath(dir: FileSystemDirectoryHandle, filename: string) {
    const parts = filename.split("/").filter(Boolean);
    const fileName = parts.pop() ?? "download";
    let current = dir;
    for (const part of parts) {
        current = await current.getDirectoryHandle(part, { create: true });
    }
    return { dir: current, fileName };
}

/**
 * 用目录句柄写入文件。
 * 视频体积大（可上百 MB），必须流式写，否则内存会爆。
 * data 用于 blob: URL —— 那类 URL 只在创建它的上下文有效，service worker 取不到，
 * 所以由调用方把内容读成字节一并带过来。
 */
export async function writeFileToDirectory(
    dir: FileSystemDirectoryHandle,
    filename: string,
    url: string,
    data?: ArrayBuffer
): Promise<void> {
    const { dir: targetDir, fileName } = await resolveTargetPath(dir, filename);
    const fileHandle = await targetDir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    try {
        if (data) {
            await writable.write(data);
        } else {
            // 不能带 credentials：跨域带凭据会触发 CORS 预检，实测直接 Failed to fetch。
            // 播放网关是公开接口，不依赖 cookie。
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`下载失败：HTTP ${response.status}`);
            }
            if (!response.body) {
                // 无流式响应时退化为整体写入
                const blob = await response.blob();
                await writable.write(blob);
            } else {
                const reader = response.body.getReader();
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    await writable.write(value);
                }
            }
        }
        await writable.close();
    } catch (err) {
        // 写失败必须 abort，否则会留下一个 0 字节的半成品文件
        await writable.abort().catch(() => { });
        throw err;
    }
}
