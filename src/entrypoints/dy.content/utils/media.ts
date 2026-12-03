import type { MediaOption } from "@/components/common/download-media";

export const postMediaOptions: MediaOption[] = [{
    value: "video",
    label: "视频/图集"
}, {
    value: "cover",
    label: "封面"
}, {
    value: "music",
    label: "音乐"
}];

export function getPostMedias(aweme: DouyinAPI.AwemeDetail, mediaTypes: string[]): TaskDownloadOption[] {
    if (mediaTypes.length === 0) return [];
    const fileInfos: TaskDownloadOption[] = [];
    // 文件命名 = 作者\作者-唯一ID（按作者分文件夹，用户选定；
    // 与 douyin-download 技能同构，两套工具产物互相去重）
    const authorDir = getSafeFilename(aweme.author?.nickname || '未知作者') || '未知作者';
    const name = `${authorDir}/${authorDir}-${aweme.aweme_id}`;
    if (mediaTypes.includes('video')) {
        if (aweme.media_type === 2) {
            aweme.images?.forEach((value, index) => {
                fileInfos.push({
                    filename: `${name}-图${index + 1}.png`,
                    url: value.url_list.reverse()[0]
                });
            });
        } else {
            const addr = aweme.video.play_addr;
            let url = `https://www.douyin.com/aweme/v1/play/?video_id=${addr.uri}`;
            fileInfos.push({
                // 播放网关返回 video/mp4。原先取 aweme.video.format（值是 "dash"，播放协议名而非容器格式），
                // Chrome 会因不认识该扩展名而改写文件名，自定义目录写入时则真存成 .dash。
                filename: `${name}.mp4`,
                url: url,
                size: addr.data_size
            });
        }
    }
    if (mediaTypes.includes("cover")) {
        // 导出封面
        const url = aweme.video?.cover?.url_list?.reverse()?.[0];
        if (url) {
            fileInfos.push({
                filename: `${name}.png`,
                url: url
            });
        }
    }
    if (mediaTypes.includes('music')) {
        // 导出音乐
        const url = aweme.music?.play_url?.url_list?.[0];
        if (url) {
            fileInfos.push({
                filename: `${name}.mp3`,
                url: url
            });
        }
    }
    return fileInfos;
}

export function getCommentMedias(comment: DouyinAPI.BaseComment): TaskDownloadOption[] {
    const medias: TaskDownloadOption[] = [];
    const name = `${comment.aweme_id}/${comment.cid}/` + getSafeFilename(comment.text || '无内容');
    if (comment.image_list?.length) {
        comment.image_list?.forEach((o, index) => {
            medias.push({
                filename: `${name}-图${index + 1}.png`,
                url: o.origin_url.url_list.reverse()[0],
            });
        });
    } else if (comment.sticker) {
        const static_url = comment.sticker.static_url?.url_list?.reverse()?.[0];
        if (static_url) {
            medias.push({
                filename: `${name}.png`,
                url: static_url,
            });
        }
    }
    return medias;
}
