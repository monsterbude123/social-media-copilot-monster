import type { MediaOption } from "@/components/common/download-media";
import { VisionVideoDetail } from "../api/vision-video-detail";

export const postMediaOptions: MediaOption[] = [{
    value: "video",
    label: "视频/图集"
}, {
    value: "cover",
    label: "封面"
}];

export function getPostMedias(data: VisionVideoDetail, mediaTypes: string[]): TaskDownloadOption[] {
    if (mediaTypes.length === 0) return [];
    const fileInfos: TaskDownloadOption[] = [];
    // 文件命名 = 作者\作者-唯一ID（按作者分文件夹，与抖音/小红书一致）
    const authorDir = getSafeFilename(data.author?.name || '未知作者') || '未知作者';
    const name = `${authorDir}/${authorDir}-${data.photo.id}`;
    if (mediaTypes.includes('video')) {
        fileInfos.push({
            filename: `${name}.mp4`,
            url: data.photo?.photoUrl,
        });
    }
    if (mediaTypes.includes('cover')) {
        fileInfos.push({
            filename: `${name}.jpg`,
            url: data.photo?.coverUrl,
        });
    }
    return fileInfos;
}