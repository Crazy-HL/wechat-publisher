import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { WorkflowsWorkspace } from "@/app/workflows/workflows-workspace";
import type { BrandProfile } from "@/modules/brand/service";
import type {
  WorkflowRunWithSteps,
  WorkflowStepDefinition,
  WorkflowTemplate,
  WorkflowTopicPlanWithItems,
} from "@/modules/workflows/schema";

const routerPushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock }),
}));

const steps = [
  { key: "topic", name: "选题", type: "topic", executorType: "manual" },
  { key: "writing", name: "写作", type: "writing", executorType: "manual" },
  { key: "review", name: "审核", type: "review", executorType: "manual" },
] satisfies WorkflowStepDefinition[];

const baseDate = new Date("2026-07-16T08:00:00.000Z");


const topicPlan = {
  items: [
    {
      id: "topic-day-1",
      dayIndex: 1,
      title: "为什么新品上架前要做 IP 风险预检",
      logic: "系列开篇，先建立风险认知。",
      columnName: "合规预检",
      angle: "从上架失败和申诉成本切入",
      readerValue: "知道为什么要提前检查商标、专利和图片版权风险。",
    },
    {
      id: "topic-day-2",
      dayIndex: 2,
      title: "商标风险应该怎么查",
      logic: "承接 Day 1，进入第一个具体风险点。",
      columnName: "商标合规",
      angle: "用清单解释基础商标排查",
      readerValue: "掌握上架前商标检索的基础步骤。",
    },
  ],
};

const brandProfile: BrandProfile = {
  id: "brand-1",
  name: "甲木科技",
  audience: "关注 AI 工具和自动化的内容团队",
  positioning: "帮助内容团队用 AI 提升公众号生产效率",
  tone: "专业、克制、可落地",
  columns: ["产品笔记", "AI 观察"],
  keywords: ["AI 工作流", "公众号自动化"],
  forbiddenPhrases: ["绝对领先"],
  defaultAuthor: "甲木编辑部",
  defaultTheme: "moyu-green",
  defaultColor: "#059669",
  createdAt: baseDate,
  updatedAt: baseDate,
};

function template(overrides: Partial<WorkflowTemplate> = {}): WorkflowTemplate {
  return {
    id: "template-1",
    name: "公众号日更",
    description: "每天产出一篇文章",
    status: "active",
    automationMode: "manual",
    publishMethod: "api",
    defaultAuthor: "小编",
    defaultTheme: "default",
    defaultColor: "#ee7246",
    steps,
    createdAt: baseDate,
    updatedAt: baseDate,
    ...overrides,
  };
}

function run(overrides: Partial<WorkflowRunWithSteps> = {}): WorkflowRunWithSteps {
  const runId = overrides.id ?? "run-1";
  const currentStepKey = overrides.currentStepKey ?? "writing";
  return {
    id: runId,
    templateId: "template-1",
    templateName: "公众号日更",
    title: "第一篇文章",
    topic: "从人工流程开始",
    columnName: "产品笔记",
    status: "running",
    currentStepKey,
    scheduledPublishAt: null,
    sourceUrl: "",
    articlePath: "",
    coverPath: "",
    notes: "",
    createdAt: baseDate,
    updatedAt: baseDate,
    steps: steps.map((step, index) => ({
      id: `${runId}-step-${step.key}`,
      runId,
      stepKey: step.key,
      name: step.name,
      type: step.type,
      executorType: step.executorType,
      status:
        step.key === currentStepKey
          ? "running"
          : index === 0
            ? "completed"
            : "pending",
      orderIndex: index,
      startedAt: index <= 1 ? baseDate : null,
      completedAt: index === 0 ? baseDate : null,
      errorMessage: "",
      notes: "",
      outputJson: "{}",
      createdAt: baseDate,
      updatedAt: baseDate,
    })),
    ...overrides,
  };
}

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}


function topicPlanWithDraft(draft: Record<string, unknown>, itemOverrides: Record<string, unknown> = {}): WorkflowTopicPlanWithItems {
  return {
    id: "plan-with-draft",
    title: "七天连续发布计划",
    items: [
      {
        id: "topic-day-1",
        dayIndex: 1,
        title: String(draft.title ?? "Day 1 主题"),
        topicTitle: String(draft.topic ?? draft.title ?? "Day 1 主题"),
        logic: "从品牌档案出发，先确定第一天的切入。",
        columnName: String(draft.columnName ?? "产品笔记"),
        angle: String(draft.angle ?? "品牌视角"),
        readerValue: "读者能理解这一篇在系列中的位置。",
        draftJson: JSON.stringify(draft),
        articleHtml: String(draft.articleHtml ?? ""),
        coverPath: String(draft.coverPath ?? ""),
        coverUrl: String(draft.coverUrl ?? ""),
        status: draft.coverPath || draft.coverUrl ? "cover_ready" : "drafted",
        workflowRunId: "",
        ...itemOverrides,
      },
    ],
  } as unknown as WorkflowTopicPlanWithItems;
}

async function openArticleWorkspace(title: string | RegExp = /Day 1|主题|标题/) {
  await waitFor(() => expect(screen.getByRole("heading", { name: "七天发布大纲树" })).toBeInTheDocument());
  fireEvent.click(screen.getByRole("link", { name: "进入 Day 1 单篇工作台" }));
  await waitFor(() => expect(screen.getByLabelText("单篇文章工作流树")).toBeInTheDocument());
  if (typeof title === "string") {
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
  }
}

afterEach(() => {
  routerPushMock.mockClear();
  vi.unstubAllGlobals();
});

describe("WorkflowsWorkspace", () => {


  it("keeps the workflows landing page focused on the seven-day outline tree", async () => {
    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft({ title: "Day 1 已有文章", articleHtml: "<h1>Day 1 已有文章</h1>", articleMarkdown: "# Day 1 已有文章", summary: "摘要", columnName: "产品笔记", topic: "主题", angle: "角度", themeId: "moyu-green", themeName: "摸鱼绿", themeReason: "适合", tags: [], publishNote: "备注" })} />);

    expect(screen.getByRole("heading", { name: "七天发布大纲树" })).toBeInTheDocument();
    expect(screen.queryByLabelText("单篇文章工作流树")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "进入 Day 1 单篇工作台" })).toHaveAttribute("href", "/workflows/items/topic-day-1");
  });

  it("keeps workflow controls in the top and main flow instead of sidebars", async () => {
    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft({ title: "Day 1 已有文章", articleHtml: "<h1>Day 1 已有文章</h1>", articleMarkdown: "# Day 1 已有文章", summary: "摘要", columnName: "产品笔记", topic: "主题", angle: "角度", themeId: "moyu-green", themeName: "摸鱼绿", themeReason: "适合", tags: [], publishNote: "备注" })} />);

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.getByLabelText("工作流顶部操作栏")).toBeInTheDocument();
    expect(screen.queryByLabelText("AI 生成控制")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("顶部计划状态和预览控制")).not.toBeInTheDocument();
    expect(screen.getByLabelText("工作流顶部操作栏")).toHaveTextContent("正文 1/1");
    expect(screen.getByLabelText("工作流顶部操作栏")).toHaveTextContent("封面 0/1");
  });

  it("can open the single article workflow from the item route directly", async () => {
    const itemDraft = {
      title: "独立路由文章标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 独立路由文章标题",
      articleHtml: "<h1>独立路由文章标题</h1>",
      coverPrompt: "封面",
      coverPath: "",
      coverUrl: "",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };

    render(
      <WorkflowsWorkspace
        initialBrand={brandProfile}
        initialTemplates={[template()]}
        initialRuns={[]}
        initialTopicPlan={topicPlanWithDraft(itemDraft)}
        initialWorkspaceMode="article"
        initialSelectedTopicItemId="topic-day-1"
      />,
    );

    expect(screen.getByLabelText("单篇文章工作流树")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "返回七天大纲树" })).toHaveAttribute("href", "/workflows");
    expect(screen.getAllByText("独立路由文章标题").length).toBeGreaterThan(0);
  });

  it("generates a logical daily topic plan first and turns a selected day into an article draft", async () => {
    const dayTwoDraft = {
      title: "商标风险应该怎么查",
      subtitle: "新品上架前的第二道检查",
      summary: "用清单方式完成基础商标排查。",
      columnName: "商标合规",
      topic: "商标风险应该怎么查",
      angle: "用清单解释基础商标排查",
      articleMarkdown: "# 商标风险应该怎么查",
      articleHtml: "<h1>商标风险应该怎么查</h1>",
      coverPrompt: "商标检索封面",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合清单型内容",
      tags: ["商标风险"],
      publishNote: "建议作为系列第二篇发布",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ topicPlan }))
      .mockResolvedValueOnce(jsonResponse({ draft: dayTwoDraft }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} />);

    await waitFor(() => expect(screen.getByRole("heading", { name: "七天发布大纲树" })).toBeInTheDocument());
    expect(screen.getByText("D1")).toBeInTheDocument();
    expect(screen.getByText("为什么新品上架前要做 IP 风险预检")).toBeInTheDocument();
    expect(screen.getByText(/承接 Day 1，进入第一个具体风险点。/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "进入 Day 2 单篇工作台" }));
    await waitFor(() => expect(screen.getByLabelText("单篇文章工作流树")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "生成这一天的文章" }));

    await waitFor(() => expect(screen.getAllByText(dayTwoDraft.title).length).toBeGreaterThan(0));
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/workflows/topic-plans/generate",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ days: 7, instruction: "" }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/workflows/topic-plans/items/topic-day-2/draft",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ instruction: "" }),
      }),
    );
  });

  it("starts from a brand-profile driven seven-day outline workspace without required upfront article fields", () => {
    const pendingPlan = new Promise<Response>(() => undefined);
    const fetchMock = vi.fn().mockReturnValue(pendingPlan);
    vi.stubGlobal("fetch", fetchMock);

    render(
      <WorkflowsWorkspace
        initialBrand={brandProfile}
        initialTemplates={[template()]}
        initialRuns={[]}
      />,
    );

    expect(screen.getByRole("heading", { name: "公众号自动发布工作台" })).toBeInTheDocument();
    expect(screen.getByText(/已读取设置中的品牌档案/)).toBeInTheDocument();
    expect(screen.queryByText("甲木科技")).not.toBeInTheDocument();
    expect(screen.queryByText("产品笔记、AI 观察")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "先生成连续 7 天发布大纲" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "七天发布大纲树" })).toBeInTheDocument();
    expect(screen.queryByLabelText("可选要求")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("文章标题")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "AI 正在生成 7 天主题计划…" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "创建模板" })).not.toBeInTheDocument();
  });

  it("renders a single-article workflow tree with editable nodes and a WeChat preview", async () => {
    const generatedDraft = {
      title: "品牌档案自动生成的标题",
      subtitle: "自动副标题",
      summary: "根据品牌定位自动生成摘要。",
      columnName: "产品笔记",
      topic: "AI 自动化公众号工作流",
      angle: "品牌视角",
      articleMarkdown: "# 品牌档案自动生成的标题",
      articleHtml: "<h1>品牌档案自动生成的标题</h1><p>正文预览</p>",
      coverPrompt: "品牌风格封面",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "贴合品牌风格",
      tags: ["AI 工作流"],
      publishNote: "自动生成后可编辑",
    };
    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(generatedDraft)} />);

    await openArticleWorkspace(generatedDraft.title);
    expect(screen.getByRole("heading", { name: "1. 题目" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2. 文章内容" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "3. 封面生成" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "4. 排版模板" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "5. 整体预览" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "6. 发布" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "修改题目卡片" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "修改摘要卡片" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "修改正文卡片" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "正文效果" }));
    const preview = screen.getByTestId("wechat-phone-preview");
    expect(within(preview).getByText("公众号预览")).toBeInTheDocument();
    expect(within(preview).getByRole("heading", { name: generatedDraft.title, level: 2 })).toBeInTheDocument();
    expect(within(preview).getByText("甲木编辑部 · 产品笔记")).toBeInTheDocument();
    expect(within(preview).getByText("正文预览")).toBeInTheDocument();
    expect(within(preview).queryByText(/封面提示词/)).not.toBeInTheDocument();
    expect(within(preview).queryByText(/标签：/)).not.toBeInTheDocument();
  });

  it("switches visual design template cards locally and updates the WeChat preview without another AI request", async () => {
    const generatedDraft = {
      title: "模板切换标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 模板切换标题",
      articleHtml: "<h1>模板切换标题</h1>",
      coverPrompt: "封面",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(generatedDraft)} />);

    await openArticleWorkspace(generatedDraft.title);
    const templateCards = screen.getAllByTestId("template-preview-card");
    expect(templateCards.length).toBeGreaterThan(3);
    expect(screen.getByRole("button", { name: "选择排版模板 摸鱼绿" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "选择排版模板 红白色系" }));
    expect(screen.getByRole("button", { name: "选择排版模板 红白色系" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "正文效果" }));
    const preview = screen.getByTestId("wechat-phone-preview");
    expect(preview).toHaveAttribute("data-theme-id", "red-white");
    expect(within(preview).getByText("红白色系")).toBeInTheDocument();
    expect(within(preview).queryByText(/封面提示词/)).not.toBeInTheDocument();
    expect(within(preview).queryByText(/标签：/)).not.toBeInTheDocument();
    const articlePreview = screen.getByTestId("article-preview-html");
    expect(articlePreview.innerHTML).toContain('data-gzh-design-theme="red-white"');
    expect(articlePreview.innerHTML).toContain('data-gzh-component="title-deck"');
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("/drafts/generate"))).toBe(false);
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("/drafts/regenerate"))).toBe(false);
  });

  it("regenerates from a specific editable title card prompt", async () => {
    const firstDraft = {
      title: "原标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 原标题",
      articleHtml: "<h1>原标题</h1>",
      coverPrompt: "封面",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const revisedDraft = { ...firstDraft, title: "新标题", articleHtml: "<h1>新标题</h1>" };
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ draft: revisedDraft }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    fireEvent.click(screen.getByRole("button", { name: "修改题目卡片" }));
    fireEvent.change(screen.getByLabelText("题目卡片修改提示词"), { target: { value: "标题更有冲突感" } });
    fireEvent.click(screen.getByRole("button", { name: "只重写题目卡片" }));

    await waitFor(() => expect(screen.getAllByText(revisedDraft.title).length).toBeGreaterThan(0));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/drafts/regenerate",
      expect.objectContaining({
        body: JSON.stringify({
          currentDraft: firstDraft,
          instruction: "请重点重写【标题】卡片：标题更有冲突感",
        }),
      }),
    );
  });

  it("generates a cover image from the cover node and shows it in the WeChat preview", async () => {
    const firstDraft = {
      title: "封面测试标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 封面测试标题",
      articleHtml: "<h1>封面测试标题</h1>",
      coverPrompt: "绿色自动化工作台封面",
      coverPath: "",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const coveredDraft = { ...firstDraft, coverPath: "/covers/generated-cover.png" };
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ draft: coveredDraft }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    fireEvent.change(screen.getByLabelText("封面调整提示词"), { target: { value: "更像公众号头图" } });
    fireEvent.click(screen.getByRole("button", { name: "生成封面图" }));

    await waitFor(() => expect(screen.getByTestId("wechat-message-preview")).toBeInTheDocument());
    expect(screen.getByText("图文消息预览")).toBeInTheDocument();
    expect(screen.getByAltText("图文消息封面预览")).toHaveAttribute("src", "/covers/generated-cover.png");
    expect(screen.queryByAltText("正文头图预览")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "正文效果" }));
    expect(screen.getByTestId("article-preview-html").innerHTML).toContain('data-gzh-component="cover-image"');
    expect(screen.getByTestId("article-preview-html").innerHTML).toContain('src="/covers/generated-cover.png"');
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/drafts/cover",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentDraft: firstDraft,
          instruction: "更像公众号头图",
          topicPlanItemId: "topic-day-1",
        }),
      }),
    );
  });

  it("maps a generated local cover file path to the public cover route in previews", async () => {
    const firstDraft = {
      title: "本地封面路径标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 本地封面路径标题",
      articleHtml: "<h1>本地封面路径标题</h1>",
      coverPrompt: "绿色自动化工作台封面",
      coverPath: "",
      coverUrl: "",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const coveredDraft = {
      ...firstDraft,
      coverPath: "/Users/hl/Documents/gzh-skill/.worktrees/ai-draft-workflow/data/covers/local-cover.png",
      coverUrl: "",
    };
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ draft: coveredDraft }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    fireEvent.click(screen.getByRole("button", { name: "生成封面图" }));

    await waitFor(() => expect(screen.getByAltText("图文消息封面预览")).toBeInTheDocument());
    expect(screen.getByAltText("图文消息封面预览")).toHaveAttribute("src", "/api/workflows/covers/local-cover.png");
    expect(screen.queryByAltText("正文头图预览")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "正文效果" }));
    expect(screen.getByTestId("article-preview-html").innerHTML).toContain('src="/api/workflows/covers/local-cover.png"');
    fireEvent.click(screen.getByRole("button", { name: "封面效果" }));
    expect(screen.getByAltText("封面卡片图片预览")).toHaveAttribute("src", "/api/workflows/covers/local-cover.png");
  });

  it("lets users generate a missing cover from the cover workflow node and shows cover readiness", async () => {
    const firstDraft = {
      title: "预览区生成封面标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 预览区生成封面标题",
      articleHtml: "<h1>预览区生成封面标题</h1>",
      coverPrompt: "绿色自动化工作台封面",
      coverPath: "",
      coverUrl: "",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const coveredDraft = {
      ...firstDraft,
      coverPath: "/Users/hl/Documents/gzh-skill/.worktrees/ai-draft-workflow/data/covers/preview-cover.png",
      coverUrl: "",
    };
    let resolveCover!: (response: Response) => void;
    const coverPromise = new Promise<Response>((resolve) => {
      resolveCover = resolve;
    });
    const fetchMock = vi.fn().mockReturnValueOnce(coverPromise);
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    expect(screen.getByText("发布前必须先生成封面")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "生成封面图" }));
    expect(screen.getByRole("button", { name: "正在生成封面图…" })).toBeDisabled();

    resolveCover(jsonResponse({ draft: coveredDraft }));

    await waitFor(() => expect(screen.getByText("封面已生成，可用于发布")).toBeInTheDocument());
    expect(screen.getByAltText("图文消息封面预览")).toHaveAttribute("src", "/api/workflows/covers/preview-cover.png");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/drafts/cover",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ currentDraft: firstDraft, instruction: "", topicPlanItemId: "topic-day-1" }),
      }),
    );
  });

  it("warns when a generated cover image cannot be loaded in the preview", async () => {
    const generatedDraft = {
      title: "封面加载失败标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 封面加载失败标题",
      articleHtml: "<h1>封面加载失败标题</h1>",
      coverPrompt: "绿色自动化工作台封面",
      coverPath: "/api/workflows/covers/broken.png",
      coverUrl: "/api/workflows/covers/broken.png",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(generatedDraft)} />);

    await openArticleWorkspace(generatedDraft.title);
    await waitFor(() => expect(screen.getByAltText("图文消息封面预览")).toBeInTheDocument());
    fireEvent.error(screen.getByAltText("图文消息封面预览"));

    expect(screen.getByText("图片加载失败，请重新生成封面")).toBeInTheDocument();
  });

  it("automatically generates an initial seven-day topic plan from the brand profile", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ topicPlan }));
    vi.stubGlobal("fetch", fetchMock);

    render(
      <WorkflowsWorkspace
        initialBrand={brandProfile}
        initialTemplates={[template()]}
        initialRuns={[]}
      />,
    );

    await waitFor(() => expect(screen.getByText("为什么新品上架前要做 IP 风险预检")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/topic-plans/generate",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ days: 7, instruction: "" }),
      }),
    );
  });

  it("generates, revises, and saves an AI draft from the article workspace", async () => {
    const firstDraft = {
      title: "AI 工作流正在重塑公众号生产",
      subtitle: "从选题到发布",
      summary: "面向内容团队的自动化实践。",
      columnName: "产品笔记",
      topic: "AI 自动化公众号工作流",
      angle: "效率",
      articleMarkdown: "# AI 工作流正在重塑公众号生产",
      articleHtml: "<h1>AI 工作流正在重塑公众号生产</h1>",
      coverPrompt: "科技感封面",
      coverPath: "/api/workflows/covers/existing.png",
      coverUrl: "/api/workflows/covers/existing.png",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合工具盘点",
      tags: ["AI 工作流"],
      publishNote: "建议复核",
    };
    const revisedDraft = { ...firstDraft, title: "更尖锐的新标题", articleHtml: "<h1>更尖锐的新标题</h1>", coverPath: "/api/workflows/covers/revised.png", coverUrl: "/api/workflows/covers/revised.png" };
    const confirmedRun = run({
      id: "run-confirmed",
      title: revisedDraft.title,
      topic: revisedDraft.topic,
      columnName: revisedDraft.columnName,
      status: "ready_to_publish",
      currentStepKey: "publish",
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ draft: revisedDraft }))
      .mockResolvedValueOnce(jsonResponse({ run: confirmedRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    expect(screen.getByText(/角度：效率/)).toBeInTheDocument();
    expect(screen.queryByText(/封面提示词：科技感封面/)).not.toBeInTheDocument();
    expect(screen.queryByText(/标签：AI 工作流/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("修改提示词"), { target: { value: "标题更尖锐" } });
    fireEvent.click(screen.getByRole("button", { name: "按提示词重新生成" }));

    await waitFor(() => expect(screen.getAllByText(revisedDraft.title).length).toBeGreaterThan(0));
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/workflows/drafts/regenerate",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentDraft: firstDraft, instruction: "标题更尖锐", topicPlanItemId: "topic-day-1" }),
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "保存到公众号草稿箱" }));

    await waitFor(() => expect(screen.getByTestId("workflow-run-run-confirmed")).toBeInTheDocument());
    expect(screen.getAllByText(revisedDraft.title).length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/workflows/drafts/confirm",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
    );
  });

  it("allows regenerating a draft without a revision instruction", async () => {
    const firstDraft = {
      title: "初稿标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 初稿标题",
      articleHtml: "<h1>初稿标题</h1>",
      coverPrompt: "封面",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const secondDraft = { ...firstDraft, title: "第二版", articleHtml: "<h1>第二版</h1>" };
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ draft: secondDraft }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    fireEvent.click(screen.getByRole("button", { name: "按提示词重新生成" }));

    await waitFor(() => expect(screen.getAllByText(secondDraft.title).length).toBeGreaterThan(0));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/drafts/regenerate",
      expect.objectContaining({
        body: JSON.stringify({ currentDraft: firstDraft, instruction: "", topicPlanItemId: "topic-day-1" }),
      }),
    );
  });

  it("disables saving and publishing while a cover image is being generated", async () => {
    const firstDraft = {
      title: "封面生成中标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 封面生成中标题",
      articleHtml: "<h1>封面生成中标题</h1>",
      coverPrompt: "封面",
      coverPath: "/api/workflows/covers/old.png",
      coverUrl: "/api/workflows/covers/old.png",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    let resolveCover: (value: Response) => void = () => undefined;
    const coverPromise = new Promise<Response>((resolve) => {
      resolveCover = resolve;
    });
    const fetchMock = vi.fn().mockImplementationOnce(() => coverPromise);
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    fireEvent.click(screen.getByRole("button", { name: "重新生成封面" }));

    expect(screen.getByRole("button", { name: "保存到公众号草稿箱" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "一键发布" })).toBeDisabled();

    resolveCover(jsonResponse({ draft: firstDraft }));
  });

  it("does not save the same draft twice from rapid clicks", async () => {
    const firstDraft = {
      title: "待确认标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 待确认标题",
      articleHtml: "<h1>待确认标题</h1>",
      coverPrompt: "封面",
      coverPath: "/api/workflows/covers/confirmed.png",
      coverUrl: "/api/workflows/covers/confirmed.png",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const confirmedRun = run({ id: "confirmed-once", title: firstDraft.title, status: "ready_to_publish", coverPath: firstDraft.coverPath });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ run: confirmedRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    const confirmButton = screen.getByRole("button", { name: "保存到公众号草稿箱" });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    await waitFor(() => expect(screen.getByTestId("workflow-run-confirmed-once")).toBeInTheDocument());
    expect(fetchMock.mock.calls.filter((call) => call[0] === "/api/workflows/drafts/confirm")).toHaveLength(1);
  });



  it("shows a publish console and auto-saves the draft before one-click publishing", async () => {
    const firstDraft = {
      title: "一键发布标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 一键发布标题",
      articleHtml: "<h1>一键发布标题</h1>",
      coverPrompt: "封面",
      coverPath: "/api/workflows/covers/publish.png",
      coverUrl: "/api/workflows/covers/publish.png",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const confirmedRunBase = run({
      id: "run-auto-confirmed",
      title: firstDraft.title,
      status: "ready_to_publish",
      currentStepKey: "publish",
      coverPath: firstDraft.coverPath,
    });
    const confirmedRun = {
      ...confirmedRunBase,
      steps: [
        ...confirmedRunBase.steps,
        {
          id: "run-auto-confirmed-step-publish",
          runId: "run-auto-confirmed",
          stepKey: "publish",
          name: "发布到公众号",
          type: "publish",
          executorType: "wechat_publish",
          status: "running",
          orderIndex: confirmedRunBase.steps.length,
          startedAt: baseDate,
          completedAt: null,
          errorMessage: "",
          notes: "",
          outputJson: "{}",
          createdAt: baseDate,
          updatedAt: baseDate,
        },
      ],
    } satisfies WorkflowRunWithSteps;
    const publishedRun = run({
      ...confirmedRun,
      status: "published",
      currentStepKey: "publish",
      steps: confirmedRun.steps.map((step) =>
        step.stepKey === "publish"
          ? { ...step, status: "completed", outputJson: JSON.stringify({ mediaId: "MEDIA_AUTO", url: "https://mp.weixin.qq.com/s/auto" }) }
          : step,
      ),
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ run: confirmedRun }))
      .mockResolvedValueOnce(jsonResponse({ run: publishedRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    const publishConsole = screen.getByLabelText("发布控制台");
    expect(publishConsole).toHaveTextContent("发布前检查");
    expect(publishConsole).toHaveTextContent("正文已生成");
    expect(publishConsole).toHaveTextContent("封面已生成");
    expect(publishConsole).toHaveTextContent("草稿箱未保存");

    fireEvent.click(within(publishConsole).getByRole("button", { name: "一键发布" }));

    await waitFor(() => expect(screen.getByText("已发布到公众号")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/workflows/drafts/confirm",
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/workflows/runs/run-auto-confirmed/publish",
      expect.objectContaining({ method: "POST" }),
    );
    expect(screen.getByText("已发布")).toBeInTheDocument();
    expect(screen.getByText("MEDIA_AUTO")).toBeInTheDocument();
  });

  it("saves a local scheduled publish plan from the publish console", async () => {
    const firstDraft = {
      title: "定时发布标题",
      subtitle: "",
      summary: "摘要",
      columnName: "产品笔记",
      topic: "主题",
      angle: "角度",
      articleMarkdown: "# 定时发布标题",
      articleHtml: "<h1>定时发布标题</h1>",
      coverPrompt: "封面",
      coverPath: "/api/workflows/covers/scheduled.png",
      coverUrl: "/api/workflows/covers/scheduled.png",
      themeId: "moyu-green",
      themeName: "摸鱼绿",
      themeReason: "适合",
      tags: [],
      publishNote: "备注",
    };
    const scheduledAt = new Date("2026-07-20T09:30:00.000Z");
    const scheduledRun = run({
      id: "run-scheduled",
      title: firstDraft.title,
      status: "ready_to_publish",
      currentStepKey: "publish",
      scheduledPublishAt: scheduledAt,
      coverPath: firstDraft.coverPath,
    });
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ run: scheduledRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialBrand={brandProfile} initialTemplates={[template()]} initialRuns={[]} initialTopicPlan={topicPlanWithDraft(firstDraft)} />);

    await openArticleWorkspace(firstDraft.title);
    const publishConsole = screen.getByLabelText("发布控制台");
    fireEvent.change(within(publishConsole).getByLabelText("定时发布时间"), {
      target: { value: "2026-07-20T17:30" },
    });
    fireEvent.click(within(publishConsole).getByRole("button", { name: "保存定时计划" }));

    await waitFor(() => expect(screen.getByText("已定时发布计划")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/drafts/confirm",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentDraft: firstDraft,
          topicPlanItemId: "topic-day-1",
          scheduledPublishAt: new Date("2026-07-20T17:30").getTime(),
        }),
      }),
    );
    expect(screen.getByText("已定时")).toBeInTheDocument();
  });

  it("renders summary, templates, runs, theme labels, and step progress from initial props", () => {
    render(
      <WorkflowsWorkspace
        initialTemplates={[template({ defaultTheme: "moyu-green", defaultColor: "#059669" })]}
        initialRuns={[run()]}
      />,
    );

    expect(screen.getByRole("heading", { name: "工作流工作台" })).toBeInTheDocument();
    expect(screen.getByText("1 个模板")).toBeInTheDocument();
    expect(screen.getByText("1 个进行中")) .toBeInTheDocument();
    expect(screen.getByText("0 个阻塞")) .toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "公众号日更" })).toBeInTheDocument();
    expect(screen.getByText("摸鱼绿 · #059669")).toBeInTheDocument();

    const runCard = screen.getByTestId("workflow-run-run-1");
    expect(within(runCard).getByRole("heading", { name: "第一篇文章" })).toBeInTheDocument();
    expect(within(runCard).getByText("公众号日更")).toBeInTheDocument();
    expect(within(runCard).getByText("运行中")) .toBeInTheDocument();
    expect(within(runCard).getByText("1 / 3 步完成")) .toBeInTheDocument();
    expect(within(runCard).getByText("选题 · 已完成")) .toBeInTheDocument();
    expect(within(runCard).getByText("写作 · 进行中")) .toBeInTheDocument();
    expect(within(runCard).getByText("审核 · 待处理")) .toBeInTheDocument();
  });

  it("offers gzh-design-skill themes as selectable workflow template themes", () => {
    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[]} />);

    const themeSelect = screen.getByLabelText("排版主题");
    expect(within(themeSelect).getByRole("option", { name: "摸鱼绿 · 教程、测评、清单、工具盘点" })).toHaveValue("moyu-green");
    expect(within(themeSelect).getByRole("option", { name: "红白色系 · 深度分析、观点、力量感话题" })).toHaveValue("red-white");
    expect(within(themeSelect).getByRole("option", { name: "石墨极简风 · 设计、科技评论、专业观点、高端品牌" })).toHaveValue("graphite-minimal");
    expect(within(themeSelect).getByRole("option", { name: "留白禅意风 · 禅意冥想、极简生活、深度随笔、艺术留白" })).toHaveValue("zen-whitespace");
    expect(within(themeSelect).getByRole("option", { name: "摸鱼票据风 · 测评、工具对比、创意评测" })).toHaveValue("moyu-ticket");
    expect(within(themeSelect).getByRole("option", { name: "橄榄手记 · 内刊手记、深度评测、案例复盘、系统性说明文档" })).toHaveValue("olive-journal");
  });

  it("creates a template through the API and appends it to the template list", async () => {
    const created = template({ id: "template-2", name: "专题流程", description: "深度稿件" });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ template: created }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[]} />);

    fireEvent.change(screen.getByLabelText("模板名称"), {
      target: { value: "专题流程" },
    });
    fireEvent.change(screen.getByLabelText("模板描述"), {
      target: { value: "深度稿件" },
    });
    fireEvent.change(screen.getByLabelText("排版主题"), {
      target: { value: "red-white" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建模板" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "专题流程" })).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/templates",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "专题流程",
          description: "深度稿件",
          automationMode: "manual",
          publishMethod: "api",
          defaultAuthor: "",
          defaultTheme: "red-white",
          defaultColor: "#DC2626",
        }),
      }),
    );
  });

  it("creates a run through the API and appends it to the run board", async () => {
    const createdRun = run({ id: "run-2", title: "新产品发布", status: "draft", currentStepKey: "topic" });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ run: createdRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[]} />);

    fireEvent.change(screen.getByLabelText("文章标题"), {
      target: { value: "新产品发布" },
    });
    fireEvent.change(screen.getByLabelText("选题说明"), {
      target: { value: "介绍本周产品进展" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建运行" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "新产品发布" })).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/runs",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateId: "template-1",
          title: "新产品发布",
          topic: "介绍本周产品进展",
          columnName: "",
          sourceUrl: "",
          notes: "",
        }),
      }),
    );
  });

  it("transitions a draft run with start and replaces it with the returned run", async () => {
    const draftRun = run({
      status: "draft",
      currentStepKey: "topic",
      steps: run({ currentStepKey: "topic" }).steps.map((step) => ({
        ...step,
        status: "pending",
        startedAt: null,
        completedAt: null,
      })),
    });
    const runningRun = run({ status: "running", currentStepKey: "topic" });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ run: runningRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[draftRun]} />);

    fireEvent.click(screen.getByRole("button", { name: "开始/继续" }));

    await waitFor(() => expect(screen.getByText("运行中")).toBeInTheDocument());
    expect(screen.queryByText("草稿")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/runs/run-1/transition",
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "start", notes: "" }),
      }),
    );
  });

  it.each([
    ["完成当前步骤", "complete_current_step"],
    ["标记阻塞", "block"],
    ["取消", "cancel"],
  ] as const)("calls the transition API for %s", async (buttonLabel, action) => {
    const nextRun = run({
      status:
        action === "block"
          ? "blocked"
          : action === "cancel"
            ? "cancelled"
            : "reviewing",
      currentStepKey: action === "complete_current_step" ? "review" : "writing",
      steps: run({ currentStepKey: "writing" }).steps.map((step) => ({
        ...step,
        status:
          action === "block" && step.stepKey === "writing"
            ? "blocked"
            : action === "complete_current_step" && step.stepKey === "writing"
              ? "completed"
              : action === "complete_current_step" && step.stepKey === "review"
                ? "running"
                : step.status,
      })),
    });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ run: nextRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[run()]} />);

    fireEvent.click(screen.getByRole("button", { name: buttonLabel }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/workflows/runs/run-1/transition",
        expect.objectContaining({
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, notes: "" }),
        }),
      ),
    );
  });

  it("calls the transition API for resume on a blocked run", async () => {
    const blockedRun = run({
      status: "blocked",
      steps: run().steps.map((step) => ({
        ...step,
        status: step.stepKey === "writing" ? "blocked" : step.status,
      })),
    });
    const resumedRun = run({ status: "running" });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ run: resumedRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[blockedRun]} />);

    fireEvent.click(screen.getByRole("button", { name: "恢复" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/workflows/runs/run-1/transition",
        expect.objectContaining({
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "resume", notes: "" }),
        }),
      ),
    );
  });

  it("shows one-click publish for ready runs and calls the publish API", async () => {
    const readyRun = run({
      status: "ready_to_publish",
      currentStepKey: "publish",
      steps: [
        ...run().steps.map((step) => ({ ...step, status: "completed" as const, completedAt: baseDate })),
        {
          id: "run-1-step-publish",
          runId: "run-1",
          stepKey: "publish",
          name: "发布草稿",
          type: "publish" as const,
          executorType: "wechat_publish" as const,
          status: "running" as const,
          orderIndex: 3,
          startedAt: baseDate,
          completedAt: null,
          errorMessage: "",
          notes: "",
          outputJson: "{}",
          createdAt: baseDate,
          updatedAt: baseDate,
        },
      ],
    });
    const publishedRun = {
      ...readyRun,
      status: "published" as const,
      steps: readyRun.steps.map((step) =>
        step.stepKey === "publish"
          ? { ...step, status: "completed" as const, completedAt: baseDate }
          : step,
      ),
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ run: publishedRun }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[readyRun]} />);

    expect(screen.queryByRole("button", { name: "完成当前步骤" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "一键发布" }));

    await waitFor(() => expect(screen.getByText("已发布")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/runs/run-1/publish",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });

  it("keeps manual publish steps on the normal completion action", () => {
    const readyRun = run({
      status: "ready_to_publish",
      currentStepKey: "publish",
      steps: [
        ...run().steps.map((step) => ({ ...step, status: "completed" as const, completedAt: baseDate })),
        {
          id: "run-1-step-publish",
          runId: "run-1",
          stepKey: "publish",
          name: "发布草稿",
          type: "publish" as const,
          executorType: "manual" as const,
          status: "running" as const,
          orderIndex: 3,
          startedAt: baseDate,
          completedAt: null,
          errorMessage: "",
          notes: "",
          outputJson: "{}",
          createdAt: baseDate,
          updatedAt: baseDate,
        },
      ],
    });

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[readyRun]} />);

    expect(screen.getByRole("button", { name: "完成当前步骤" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "一键发布" })).not.toBeInTheDocument();
  });

  it("surfaces API errors without crashing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: "模板名称已存在" }, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template()]} initialRuns={[]} />);

    fireEvent.change(screen.getByLabelText("模板名称"), {
      target: { value: "公众号日更" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建模板" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("模板名称已存在"),
    );
    expect(screen.getByRole("heading", { name: "工作流工作台" })).toBeInTheDocument();
  });
});
