export type GzhDesignTheme = {
  id: string;
  name: string;
  color: `#${string}`;
  colorLabel: string;
  useCases: string;
  componentLibraryPath: string;
  underlineCss: string;
  previewImageUrl: string;
  source: "isjiamu/gzh-design-skill";
};

const source = "isjiamu/gzh-design-skill" as const;
const releaseBaseUrl = "https://github.com/isjiamu/gzh-design-skill/releases/download/assets-v1";

export const gzhDesignThemes = [
  {
    id: "moyu-green",
    name: "摸鱼绿",
    color: "#059669",
    colorLabel: "emerald",
    useCases: "教程、测评、清单、工具盘点",
    componentLibraryPath: "references/theme-moyu-green.md",
    underlineCss: "border-bottom:2px solid #A7F3D0;font-weight:600;",
    previewImageUrl: `${releaseBaseUrl}/lf-moyu-green.png?v=1`,
    source,
  },
  {
    id: "red-white",
    name: "红白色系",
    color: "#DC2626",
    colorLabel: "正红",
    useCases: "深度分析、观点、力量感话题",
    componentLibraryPath: "references/theme-red-white.md",
    underlineCss: "border-bottom:2px solid #FECACA;font-weight:600;",
    previewImageUrl: `${releaseBaseUrl}/lf-red-white.png?v=1`,
    source,
  },
  {
    id: "graphite-minimal",
    name: "石墨极简风",
    color: "#52525B",
    colorLabel: "石墨灰",
    useCases: "设计、科技评论、专业观点、高端品牌",
    componentLibraryPath: "references/theme-graphite-minimal.md",
    underlineCss: "border-bottom:2px solid #52525B;font-weight:600;",
    previewImageUrl: `${releaseBaseUrl}/lf-graphite-minimal.png?v=1`,
    source,
  },
  {
    id: "zen-whitespace",
    name: "留白禅意风",
    color: "#4A5D52",
    colorLabel: "墨绿",
    useCases: "禅意冥想、极简生活、深度随笔、艺术留白",
    componentLibraryPath: "references/theme-zen-whitespace.md",
    underlineCss: "border-bottom:1.5px solid #B5C8BC;font-weight:500;",
    previewImageUrl: `${releaseBaseUrl}/lf-zen-whitespace.png?v=1`,
    source,
  },
  {
    id: "moyu-ticket",
    name: "摸鱼票据风",
    color: "#059669",
    colorLabel: "emerald",
    useCases: "测评、工具对比、创意评测",
    componentLibraryPath: "references/theme-moyu-ticket.md",
    underlineCss: "border-bottom:2px solid #A7F3D0;font-weight:600;",
    previewImageUrl: `${releaseBaseUrl}/lf-moyu-ticket.png?v=1`,
    source,
  },
  {
    id: "olive-journal",
    name: "橄榄手记",
    color: "#1e1f23",
    colorLabel: "墨黑（配橙 #ed7b2f）",
    useCases: "内刊手记、深度评测、案例复盘、系统性说明文档",
    componentLibraryPath: "references/theme-olive-journal.md",
    underlineCss: "border-bottom:2px solid #ed7b2f;font-weight:600;",
    previewImageUrl: `${releaseBaseUrl}/lf-olive-journal.png?v=1`,
    source,
  },
] satisfies GzhDesignTheme[];

export const defaultGzhDesignTheme = gzhDesignThemes[0];

export function getGzhDesignTheme(id: string) {
  return gzhDesignThemes.find((theme) => theme.id === id);
}
