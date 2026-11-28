/**
 * Copyright (c) Andy Zhou. (https://github.com/iszhouhua)
 *
 * This source code is licensed under the GPL-3.0 license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Button } from "@/components/ui/button";
import { clearDirectoryHandle, getDirectoryHandle, saveDirectoryHandle } from "@/utils/download-dir";
import { FolderOpen, RotateCcw } from "lucide-react";
import ReactDOM from "react-dom/client";
import { toast } from "sonner";

declare global {
    interface Window {
        // File System Access API 尚未进入 TS 标准 lib
        showDirectoryPicker(options?: { mode?: "read" | "readwrite" }): Promise<FileSystemDirectoryHandle>;
    }
}

const App = () => {
    const [dirName, setDirName] = useState<string>();

    useEffect(() => {
        getDirectoryHandle().then(handle => setDirName(handle?.name));
    }, []);

    const handleSelect = async () => {
        try {
            // showDirectoryPicker 只能由用户手势直接触发，不能包在 await 之后
            const handle = await window.showDirectoryPicker({ mode: "readwrite" });
            await saveDirectoryHandle(handle);
            setDirName(handle.name);
            toast.success(`下载目录已设为 ${handle.name}`);
        } catch (err: any) {
            if (err?.name === "AbortError") return;
            toast.error(`设置失败：${err?.message || err}`);
        }
    };

    const handleReset = async () => {
        await clearDirectoryHandle();
        setDirName(undefined);
        toast.success("已恢复默认下载目录");
    };

    return (<div className="flex flex-col gap-4">
        <div>
            <h1 className="text-base font-semibold">下载目录</h1>
            <p className="text-xs text-muted-foreground mt-1">
                {dirName
                    ? `文件将保存到 所选目录\\作者名\\ 下，按作者分文件夹。`
                    : `当前使用 Chrome 默认下载目录。选择自定义目录后，采集到的文件会直接写入该目录。`}
            </p>
        </div>
        <div className="flex items-center gap-2">
            <Button size="sm" onClick={handleSelect} className="flex-1">
                <FolderOpen className="h-4 w-4 mr-2" />
                {dirName ? `当前：${dirName}（更改）` : "选择下载目录"}
            </Button>
            {dirName && <Button size="sm" variant="outline" onClick={handleReset} title="恢复默认">
                <RotateCcw className="h-4 w-4" />
            </Button>}
        </div>
        <div>
            <h1 className="text-base font-semibold">文件命名</h1>
            <p className="text-xs text-muted-foreground mt-1">
                按作者分文件夹，文件名为「作者名-视频ID」：例如
                探影之旅\探影之旅-7668629179985923343.mp4。封面为同名 .png，音乐为同名 .mp3。
                每个作品旁生成同名 .json 元数据（作者/标题/标签/原链/时间/大小）。
            </p>
        </div>
    </div>);
};

const root = ReactDOM.createRoot(document.getElementById("root")!);
root.render(<App />);
