import { describe, expect, it } from "vitest";
import { renderGzhDesignArticle } from "@/modules/design-themes/renderer";

describe("gzh-design renderer", () => {
  it("renders WeChat-compatible inline component HTML with leaf spans and chapters", () => {
    const html = renderGzhDesignArticle({
      title: "AI 工作流正在重塑公众号生产",
      subtitle: "从选题到发布的自动化实践",
      summary: "一篇面向内容团队的 AI 自动化工作流分析。",
      markdown: [
        "> 把选题、排版和发布连成一条自动化流水线。",
        "## 能力商品",
        "AI 工作流让 **内容团队** 更稳定地产出。",
        "### 三个变化",
        "- 选题更快",
        "- 排版更稳",
        "## 复利飞轮",
        "用 `模板` 固化审美。",
      ].join("\n\n"),
      themeId: "moyu-green",
      author: "甲木编辑部",
      columnName: "产品笔记",
      tags: ["AI 工作流"],
    });

    expect(html).toContain('data-gzh-design-theme="moyu-green"');
    expect(html).toContain('<span leaf="">');
    expect(html).toContain("PART 01");
    expect(html).toContain("PART 02");
    expect(html).toContain("一句话说透");
    expect(html).toContain("border-bottom:2px solid #A7F3D0");
    expect(html).toContain("甲木编辑部");
  });

  it("embeds a generated cover image as a theme-aware article component", () => {
    const html = renderGzhDesignArticle({
      title: "封面进入正文",
      summary: "摘要",
      markdown: "## 第一章\n\n正文。",
      themeId: "moyu-ticket",
      coverImageUrl: "/api/workflows/covers/generated-cover.png",
      coverImageAlt: "封面进入正文",
    });

    expect(html).toContain('data-gzh-component="cover-image"');
    expect(html).toContain('data-gzh-reference-component="image-ticket"');
    expect(html).toContain('src="/api/workflows/covers/generated-cover.png"');
    expect(html).toContain('alt="封面进入正文"');
  });

  it("uses different component treatments when the theme changes", () => {
    const base = {
      title: "模板切换标题",
      summary: "摘要",
      markdown: "## 第一章\n\n正文包含 **关键词**。",
      author: "甲木编辑部",
      columnName: "产品笔记",
    };

    const green = renderGzhDesignArticle({ ...base, themeId: "moyu-green" });
    const red = renderGzhDesignArticle({ ...base, themeId: "red-white" });

    expect(green).toContain('data-gzh-design-theme="moyu-green"');
    expect(red).toContain('data-gzh-design-theme="red-white"');
    expect(green).toContain("#059669");
    expect(red).toContain("#DC2626");
    expect(green).not.toEqual(red);
  });


  it("renders theme-specific structures inspired by the embedded gzh-design component libraries", () => {
    const base = {
      title: "Agent 放大能力差距",
      subtitle: "而 Skill，是这个时代真正的能力商品",
      summary: "用组件化模板固化公众号审美。",
      markdown: [
        "## 第一章",
        "正文包含 **关键词**。",
        "> 这里是一句核心金句。",
        "- 选题",
        "- 排版",
        "```prompt",
        "写一篇公众号文章",
        "```",
        "![示例图](https://example.com/cover.png)",
      ].join("\n\n"),
      author: "甲木编辑部",
      columnName: "产品笔记",
      tags: ["AI 工作流"],
    };

    const green = renderGzhDesignArticle({ ...base, themeId: "moyu-green" });
    expect(green).toContain('data-gzh-reference-component="cover-breaking"');
    expect(green).toContain('max-width:677px');
    expect(green).toContain('data-gzh-reference-component="toc-scroll"');
    expect(green).toContain('data-gzh-component="code-block"');
    expect(green).toContain('data-gzh-component="image-card"');

    const red = renderGzhDesignArticle({ ...base, themeId: "red-white" });
    expect(red).toContain('data-gzh-reference-component="opening-card"');
    expect(red).toContain('box-shadow:0 4px 24px -4px rgba(220,38,38,0.15)');
    expect(red).toContain('data-gzh-reference-component="chapter-red-gradient"');

    const ticket = renderGzhDesignArticle({ ...base, themeId: "moyu-ticket" });
    expect(ticket).toContain('data-gzh-reference-component="ticket-cover"');
    expect(ticket).toContain('border:2px solid #1a1a1a');
    expect(ticket).toContain('border-right:2px dashed #A7F3D0');

    const olive = renderGzhDesignArticle({ ...base, themeId: "olive-journal" });
    expect(olive).toContain('data-gzh-reference-component="hero-card"');
    expect(olive).toContain('background:#1e1f23');
    expect(olive).toContain('data-gzh-reference-component="editors-note"');
  });

});
