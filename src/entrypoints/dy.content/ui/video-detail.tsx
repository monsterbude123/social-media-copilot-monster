import { CopyButton, CopyOption } from "@/components/copy/copy-button";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { defineSocialMediaCopilotUi } from "@/utils/ui";
import { parseTags } from "@/utils/fileinfo";
import { throttle } from "lodash";
import { toast } from "sonner";
import { aweme as awemeApi } from "../api";
import { getPostMedias } from "../utils/media";

export const Component = (props: {
  type: "video" | "note";
  awemeId: string;
  isMix?: boolean;
}) => {
  const [aweme, setAweme] = useState<DouyinAPI.AwemeDetail>();

  const getAweme = async () => {
    if (aweme) return aweme;
    const awemeDetail = await awemeApi.awemeDetail(props.awemeId).then(res => res.aweme_detail);
    setAweme(awemeDetail);
    return awemeDetail;
  }

  // 图文/视频以接口返回的 media_type 为准（media_type === 2 即图文）。
  // 原本靠页面上 .account-card 的中文文案判断，抖音改版后该元素已下线。
  const isNote = aweme ? aweme.media_type === 2 : props.type === "note";


  const handlerDownloadVideo = async () => {
    const aweme = await getAweme();
    const files = getPostMedias(aweme, ["video"]);
    const meta = {
      platform: "douyin" as const,
      contentId: aweme.aweme_id,
      author: aweme.author?.nickname,
      title: aweme.desc,
      tags: parseTags(aweme.desc),
      originalUrl: location.href,
      canonicalUrl: `https://www.douyin.com/video/${aweme.aweme_id}`,
      mediaType: aweme.media_type === 2 ? ("gallery" as const) : ("video" as const),
    };
    for (const file of files) {
      const ok = await sendMessage("download", {
        filename: file.filename,
        url: file.url,
        meta,
      });
      if (!ok) {
        toast.error("下载失败");
        return;
      }
    }
    toast.success("下载成功");
  };

  const handleOpenDialog = async () => {
    const aweme = await getAweme();
    sendMessage('openTaskDialog', {
      name: 'post-comment',
      post: {
        postId: props?.awemeId,
        commentCount: aweme.statistics.comment_count,
        title: aweme.desc,
        url: "https://www.douyin.com/video/" + props?.awemeId
      }
    });
  }

  const handlerDownloadMix = async () => {
    const aweme = await getAweme();
    const mixId = aweme.mix_info?.mix_id;
    if (!mixId) {
      toast.error("获取合集信息失败，当前视频可能并非合集");
      return;
    }
    sendMessage('openTaskDialog', {
      name: 'mix-post',
      mixInfo: aweme.mix_info
    });
  }

  const copyOptions: CopyOption[] = [{
    label: "视频ID",
    value: "aweme_id"
  }, {
    label: "点赞数",
    value: "statistics.digg_count",
    hidden: true
  }, {
    label: "收藏数",
    value: "statistics.collect_count",
    hidden: true
  }, {
    label: "评论数",
    value: "statistics.comment_count",
    hidden: true
  }, {
    label: "分享数",
    value: "statistics.share_count",
    hidden: true
  }, {
    label: "视频描述",
    value: "desc"
  }];

  return (<>
    <Logo />
    <Button size="sm" className="text-xs h-8 px-2" onClick={throttle(handlerDownloadVideo, 2000)}>{isNote ? "下载图集" : "下载无水印视频"}</Button>
    <CopyButton size="sm" className="text-xs h-8 px-2" options={copyOptions} getData={getAweme}>复制视频信息</CopyButton>
    <Button size="sm" className="text-xs h-8 px-2" onClick={throttle(handleOpenDialog, 2000)}>导出评论</Button>
    {props?.isMix && <Button size="sm" className="text-xs h-8 px-2" onClick={throttle(handlerDownloadMix, 2000)}>导出合集</Button>}
  </>);
};

const ui = defineSocialMediaCopilotUi({
  name: 'social-media-copilot-dy-video',
  position: "inline",
  className: "z-50 flex gap-4 bg-transparent mr-8",
  isolateEvents: true,
  anchor: () => {
    // 抖音改版后右侧操作栏挂在 data-e2e="player-container" 下；
    // 旧版的 data-e2e="feed-active-video" 已经下线，命中数为 0。
    const scoped = document.querySelectorAll('div[data-e2e="player-container"] xg-right-grid');
    if (scoped.length > 0) return scoped[scoped.length - 1];
    const anyGrid = document.querySelectorAll('xg-right-grid');
    return anyGrid.length > 0 ? anyGrid[anyGrid.length - 1] : null;
  },
  append: "before",
  matches: ["*://www.douyin.com/video/*", "*://www.douyin.com/note/*", (url) => {
    return /^\d+$/.test(url.searchParams.get('modal_id') ?? "");
  }],
  render: ({ root }) => {
    const pathMatch = location.pathname.match(/^\/(video|note)\/(\d+)$/);
    const modalId = new URL(location.href).searchParams.get("modal_id");
    let type: "video" | "note" = "video";
    let awemeId: string | undefined;
    if (pathMatch) {
      type = pathMatch[1] as "video" | "note";
      awemeId = pathMatch[2];
    } else if (modalId) {
      // 从推荐流点开视频时的弹窗形态，作品 ID 挂在 URL 上。
      awemeId = modalId;
    }
    if (!awemeId) return;
    // 合集判断：.mix-detail-container 与 .under-title-tag 均已下线，
    // data-e2e="aweme-mix" 仍在，且其文本以「合集 ·」开头。
    const isMix = !!document.querySelector('div[data-e2e="aweme-mix"]');
    root.render(<Component type={type} awemeId={awemeId} isMix={isMix} />);
  }
});

export default ui;