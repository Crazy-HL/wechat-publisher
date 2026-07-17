import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { WorkflowsWorkspace } from "@/app/workflows/workflows-workspace";
import type {
  WorkflowRunWithSteps,
  WorkflowStepDefinition,
  WorkflowTemplate,
} from "@/modules/workflows/schema";

const steps = [
  { key: "topic", name: "选题", type: "topic", executorType: "manual" },
  { key: "writing", name: "写作", type: "writing", executorType: "manual" },
  { key: "review", name: "审核", type: "review", executorType: "manual" },
] satisfies WorkflowStepDefinition[];

const baseDate = new Date("2026-07-16T08:00:00.000Z");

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WorkflowsWorkspace", () => {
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
