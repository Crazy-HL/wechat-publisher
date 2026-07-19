"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { BrandProfile } from "@/modules/brand/service";
import { defaultGzhDesignTheme, getGzhDesignTheme, gzhDesignThemes } from "@/modules/design-themes/catalog";
import { renderGzhDesignArticle } from "@/modules/design-themes/renderer";
import type { ArticleDraft, TopicPlanItem } from "@/modules/workflows/drafts";
import type {
  WorkflowRunStatus,
  WorkflowRunWithSteps,
  WorkflowStepStatus,
  WorkflowTemplate,
  WorkflowTransitionAction,
  WorkflowTopicPlanWithItems,
} from "@/modules/workflows/schema";

export type WorkflowsWorkspaceProps = {
  initialBrand?: BrandProfile | null;
  initialTemplates: WorkflowTemplate[];
  initialRuns: WorkflowRunWithSteps[];
  initialTopicPlan?: WorkflowTopicPlanWithItems | null;
  initialWorkspaceMode?: WorkspaceMode;
  initialSelectedTopicItemId?: string | null;
};

type ApiTemplateResponse = { template?: WorkflowTemplate; error?: string };
type ApiRunResponse = { run?: WorkflowRunWithSteps; error?: string };
type ClientTopicPlanItem = {
  id?: string;
  dayIndex: number;
  title?: string;
  topicTitle: string;
  logic: string;
  columnName: string;
  angle: string;
  readerValue: string;
  draftJson?: string;
  articleHtml?: string;
  coverPath?: string;
  coverUrl?: string;
  status?: string;
  workflowRunId?: string;
};

type ClientTopicPlan = {
  id?: string;
  title?: string;
  items: ClientTopicPlanItem[];
};

type ApiDraftResponse = {
  draft?: ArticleDraft;
  item?: ClientTopicPlanItem;
  topicPlan?: ClientTopicPlan;
  run?: WorkflowRunWithSteps;
  error?: string;
};
type ApiTopicPlanResponse = { topicPlan?: ClientTopicPlan | { items?: TopicPlanItem[] }; draft?: ArticleDraft; error?: string };

type WorkspaceMode = "outline" | "article";
type PreviewMode = "article" | "cover";

type PendingAction =
  | { kind: "template" }
  | { kind: "run" }
  | { kind: "topic-plan" }
  | { kind: "draft-generate" }
  | { kind: "draft-regenerate" }
  | { kind: "cover-generate" }
  | { kind: "draft-confirm" }
  | { kind: "schedule" }
  | { kind: "publish"; runId: string }
  | { kind: "transition"; runId: string; action: WorkflowTransitionAction }
  | null;

const cardStyle = {
  padding: "clamp(18px, 3vw, 26px)",
  border: "1px solid var(--line)",
  borderRadius: 18,
  background: "var(--surface)",
  boxShadow: "var(--shadow-warm)",
} satisfies CSSProperties;

const fieldStyle = {
  display: "grid",
  gap: 6,
  color: "var(--muted)",
  fontSize: 13,
  fontWeight: 700,
} satisfies CSSProperties;

const inputStyle = {
  width: "100%",
  minHeight: 42,
  padding: "10px 12px",
  border: "1px solid var(--line)",
  borderRadius: 10,
  background: "#fffaf4",
  color: "var(--ink)",
  font: "inherit",
} satisfies CSSProperties;

const buttonStyle = {
  minHeight: 40,
  padding: "9px 14px",
  border: "1px solid #d9633e",
  borderRadius: 10,
  background: "#fff1e8",
  color: "#a84224",
  font: "inherit",
  fontWeight: 800,
  cursor: "pointer",
} satisfies CSSProperties;

const subtleButtonStyle = {
  ...buttonStyle,
  borderColor: "var(--line)",
  background: "#fffaf4",
  color: "var(--ink)",
} satisfies CSSProperties;

const runStatusLabels: Record<WorkflowRunStatus, string> = {
  draft: "草稿",
  running: "运行中",
  blocked: "已阻塞",
  reviewing: "审核中",
  ready_to_publish: "待发布",
  published: "已发布",
  failed: "失败",
  cancelled: "已取消",
};

const stepStatusLabels: Record<WorkflowStepStatus, string> = {
  pending: "待处理",
  running: "进行中",
  blocked: "已阻塞",
  completed: "已完成",
  failed: "失败",
  skipped: "已跳过",
};

const boardStatusOrder: WorkflowRunStatus[] = [
  "draft",
  "running",
  "blocked",
  "reviewing",
  "ready_to_publish",
  "published",
  "failed",
  "cancelled",
];

const activeRunStatuses = new Set<WorkflowRunStatus>([
  "draft",
  "running",
  "reviewing",
  "ready_to_publish",
]);
const terminalRunStatuses = new Set<WorkflowRunStatus>(["published", "cancelled"]);

function currentStep(run: WorkflowRunWithSteps) {
  return run.steps.find((step) => step.stepKey === run.currentStepKey) ?? run.steps[0];
}

function availableActions(run: WorkflowRunWithSteps): WorkflowTransitionAction[] {
  if (terminalRunStatuses.has(run.status)) {
    return [];
  }

  const step = currentStep(run);
  const actions: WorkflowTransitionAction[] = [];
  if (step?.status === "pending") {
    actions.push("start");
  }
  if (step?.status === "running") {
    if (
      run.status === "ready_to_publish" &&
      step.type === "publish" &&
      step.executorType === "wechat_publish"
    ) {
      actions.push("block");
    } else {
      actions.push("complete_current_step", "block");
    }
  }
  if (step?.status === "blocked") {
    actions.push("resume");
  }
  actions.push("cancel");
  return actions;
}

function actionLabel(action: WorkflowTransitionAction) {
  switch (action) {
    case "start":
      return "开始/继续";
    case "complete_current_step":
      return "完成当前步骤";
    case "block":
      return "标记阻塞";
    case "resume":
      return "恢复";
    case "cancel":
      return "取消";
  }
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}

function errorMessage(body: { error?: string }, fallback: string) {
  return body.error || fallback;
}

type DraftCardKey =
  | "title"
  | "summary"
  | "strategy"
  | "body"
  | "cover"
  | "publishing";

type DraftCardDefinition = {
  key: DraftCardKey;
  title: string;
  description: string;
};

const draftCardDefinitions: DraftCardDefinition[] = [
  { key: "title", title: "标题", description: "标题、副标题和开篇吸引力" },
  { key: "summary", title: "摘要", description: "摘要、导语和读者承诺" },
  { key: "strategy", title: "栏目与主题", description: "栏目、主题、角度和内容方向" },
  { key: "body", title: "正文", description: "文章结构、段落和表达方式" },
  { key: "cover", title: "封面", description: "封面图生成提示词" },
  { key: "publishing", title: "发布说明", description: "标签、发布建议和上线备注" },
];

const emptyCardInstructions: Record<DraftCardKey, string> = {
  title: "",
  summary: "",
  strategy: "",
  body: "",
  cover: "",
  publishing: "",
};

function applyDesignThemeToDraft(draft: ArticleDraft, themeId: string, brand?: BrandProfile | null): ArticleDraft {
  const theme = getGzhDesignTheme(themeId) ?? defaultGzhDesignTheme;
  const themedDraft = {
    ...draft,
    themeId: theme.id,
    themeName: theme.name,
    themeReason: `已切换为「${theme.name}」模板风格：${theme.useCases}`,
  };
  return {
    ...themedDraft,
    articleHtml: renderGzhDesignArticle({
      title: themedDraft.title,
      subtitle: themedDraft.subtitle,
      summary: themedDraft.summary,
      markdown: themedDraft.articleMarkdown,
      themeId: themedDraft.themeId,
      author: brand?.defaultAuthor,
      columnName: themedDraft.columnName,
      tags: themedDraft.tags,
      coverImageUrl: publicCoverImageSrc(themedDraft),
      coverImageAlt: themedDraft.title,
    }),
  };
}

function draftCardValue(draft: ArticleDraft, key: DraftCardKey): string {
  switch (key) {
    case "title":
      return [draft.title, draft.subtitle].filter(Boolean).join("\n");
    case "summary":
      return draft.summary || "未生成摘要";
    case "strategy":
      return [`栏目：${draft.columnName || "未生成"}`, `主题：${draft.topic || "未生成"}`, `角度：${draft.angle || "未生成"}`].join("\n");
    case "body":
      return draft.articleMarkdown || "未生成正文";
    case "cover":
      return [
        `封面提示词：${draft.coverPrompt || "未生成封面提示词"}`,
        `封面图片：${draft.coverPath ? "已生成" : "未生成"}`,
      ].join("\n");
    case "publishing":
      return [`标签：${draft.tags.length > 0 ? draft.tags.join("、") : "未生成"}`, `说明：${draft.publishNote || "未生成"}`].join("\n");
  }
}

function topicPlanItemTitle(item: ClientTopicPlanItem) {
  return item.topicTitle || item.title || "未命名主题";
}

function toClientTopicPlan(plan: WorkflowTopicPlanWithItems | ClientTopicPlan | { items?: TopicPlanItem[] } | null | undefined): ClientTopicPlan | null {
  if (!plan?.items?.length) {
    return null;
  }
  return {
    id: "id" in plan ? plan.id : undefined,
    title: "title" in plan ? plan.title : undefined,
    items: plan.items.map((item) => {
      const raw = item as Partial<ClientTopicPlanItem> & Partial<TopicPlanItem>;
      return {
        id: raw.id,
        dayIndex: Number(raw.dayIndex ?? 0),
        title: raw.title,
        topicTitle: raw.topicTitle || raw.title || "未命名主题",
        logic: raw.logic || "",
        columnName: raw.columnName || "",
        angle: raw.angle || "",
        readerValue: raw.readerValue || "",
        draftJson: raw.draftJson || "",
        articleHtml: raw.articleHtml || "",
        coverPath: raw.coverPath || "",
        coverUrl: raw.coverUrl || "",
        status: raw.status || "planned",
        workflowRunId: raw.workflowRunId || "",
      };
    }),
  };
}

function firstEditableTopicItemId(plan: ClientTopicPlan | null) {
  return plan?.items.find((item) => item.status !== "published")?.id || plan?.items[0]?.id || "";
}

function draftFromTopicItem(item?: ClientTopicPlanItem | null): ArticleDraft | null {
  if (!item?.draftJson) {
    return null;
  }
  try {
    return JSON.parse(item.draftJson) as ArticleDraft;
  } catch {
    return null;
  }
}

function updateTopicPlanItem(plan: ClientTopicPlan | null, item: ClientTopicPlanItem): ClientTopicPlan | null {
  if (!plan) {
    return plan;
  }
  return {
    ...plan,
    items: plan.items.map((current) => (current.id === item.id ? { ...current, ...item } : current)),
  };
}

function publicCoverImageSrc(draft?: ArticleDraft | null): string {
  const coverUrl = draft?.coverUrl?.trim();
  if (coverUrl) {
    return coverUrl;
  }

  const coverPath = draft?.coverPath?.trim();
  if (!coverPath) {
    return "";
  }

  if (/^(https?:|data:|blob:)/i.test(coverPath)) {
    return coverPath;
  }

  const publicPrefixes = ["/api/", "/covers/", "/images/", "/uploads/"];
  if (publicPrefixes.some((prefix) => coverPath.startsWith(prefix))) {
    return coverPath;
  }

  const filename = coverPath.split(/[\\/]/).filter(Boolean).pop();
  return filename ? `/api/workflows/covers/${encodeURIComponent(filename)}` : "";
}


function formatScheduledPublishAt(value: Date | string | number): string {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return String(value);
  }
  return date.toLocaleString("zh-CN");
}

function previewShellStyle(themeColor: string): CSSProperties {
  return {
    width: "min(100%, 430px)",
    margin: "0 auto",
    border: "1px solid rgba(0,0,0,.08)",
    borderRadius: 30,
    padding: 12,
    background: "linear-gradient(145deg, #1f2933, #0f1720)",
    boxShadow: "0 24px 70px rgba(31, 41, 51, .22)",
    color: "#111827",
    borderColor: themeColor,
  };
}



export function WorkflowsWorkspace({
  initialBrand = null,
  initialTemplates,
  initialRuns,
  initialTopicPlan = null,
  initialWorkspaceMode = "outline",
  initialSelectedTopicItemId = null,
}: WorkflowsWorkspaceProps) {
  const router = useRouter();
  const [templates, setTemplates] = useState(initialTemplates);
  const [runs, setRuns] = useState(initialRuns);
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedDesignThemeId, setSelectedDesignThemeId] = useState(defaultGzhDesignTheme.id);
  const [revisionInstruction, setRevisionInstruction] = useState("");
  const [cardInstructions, setCardInstructions] = useState(emptyCardInstructions);
  const [activeDraftCard, setActiveDraftCard] = useState<DraftCardKey | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(initialWorkspaceMode);
  const [outlinePreviewMode, setOutlinePreviewMode] = useState<PreviewMode>("article");
  const [articlePreviewMode, setArticlePreviewMode] = useState<PreviewMode>("cover");
  const [scheduledPublishInput, setScheduledPublishInput] = useState("");
  const [topicPlanInstruction, setTopicPlanInstruction] = useState("");
  const [draft, setDraft] = useState<ArticleDraft | null>(() => {
    const plan = toClientTopicPlan(initialTopicPlan);
    const selectedInitialItem = initialSelectedTopicItemId
      ? plan?.items.find((item) => item.id === initialSelectedTopicItemId)
      : plan?.items.find((item) => item.id === firstEditableTopicItemId(plan));
    return draftFromTopicItem(selectedInitialItem ?? plan?.items[0]);
  });
  const [topicPlan, setTopicPlan] = useState<ClientTopicPlan | null>(() => toClientTopicPlan(initialTopicPlan));
  const [selectedTopicItemId, setSelectedTopicItemId] = useState(() => initialSelectedTopicItemId || firstEditableTopicItemId(toClientTopicPlan(initialTopicPlan)));
  const [coverImageFailedSrc, setCoverImageFailedSrc] = useState("");
  const confirmInFlightRef = useRef(false);
  const autoGenerateInFlightRef = useRef(false);

  const activeRuns = runs.filter((run) => activeRunStatuses.has(run.status)).length;
  const blockedRuns = runs.filter((run) => run.status === "blocked").length;
  const readyRuns = runs.filter((run) => run.status === "ready_to_publish").length;

  const groupedRuns = useMemo(
    () =>
      boardStatusOrder
        .map((status) => ({
          status,
          runs: runs.filter((run) => run.status === status),
        }))
        .filter((group) => group.runs.length > 0),
    [runs],
  );
  const selectedDesignTheme = getGzhDesignTheme(selectedDesignThemeId) ?? defaultGzhDesignTheme;
  const topicPlanItems = topicPlan?.items ?? [];
  const selectedTopicItem = topicPlanItems.find((item) => item.id === selectedTopicItemId) ?? topicPlanItems[0] ?? null;
  const selectedTopicPlanItemId = selectedTopicItem?.id || "";

  async function createTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const defaultTheme = String(formData.get("defaultTheme") ?? selectedDesignTheme.id).trim() || selectedDesignTheme.id;
    const designTheme = getGzhDesignTheme(defaultTheme);
    const payload = {
      name: String(formData.get("name") ?? "").trim(),
      description: String(formData.get("description") ?? "").trim(),
      automationMode: "manual",
      publishMethod: String(formData.get("publishMethod") ?? "api"),
      defaultAuthor: String(formData.get("defaultAuthor") ?? "").trim(),
      defaultTheme,
      defaultColor: designTheme?.color ?? selectedDesignTheme.color,
    };

    setPending({ kind: "template" });
    setError(null);
    try {
      const response = await fetch("/api/workflows/templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await readJson<ApiTemplateResponse>(response);
      if (!response.ok || !body.template) {
        throw new Error(errorMessage(body, "无法创建工作流模板"));
      }
      setTemplates((current) => [...current, body.template!]);
      form.reset();
      setSelectedDesignThemeId(defaultGzhDesignTheme.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法创建工作流模板");
    } finally {
      setPending(null);
    }
  }

  async function createRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = {
      templateId: String(formData.get("templateId") ?? ""),
      title: String(formData.get("title") ?? "").trim(),
      topic: String(formData.get("topic") ?? "").trim(),
      columnName: String(formData.get("columnName") ?? "").trim(),
      sourceUrl: String(formData.get("sourceUrl") ?? "").trim(),
      notes: String(formData.get("notes") ?? "").trim(),
    };

    setPending({ kind: "run" });
    setError(null);
    try {
      const response = await fetch("/api/workflows/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await readJson<ApiRunResponse>(response);
      if (!response.ok || !body.run) {
        throw new Error(errorMessage(body, "无法创建工作流运行"));
      }
      setRuns((current) => [body.run!, ...current]);
      form.reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法创建工作流运行");
    } finally {
      setPending(null);
    }
  }

  async function requestDraft(endpoint: string, payload: unknown, pendingKind: Exclude<PendingAction, null>["kind"]) {
    setPending({ kind: pendingKind } as PendingAction);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await readJson<ApiDraftResponse>(response);
      if (!response.ok || !body.draft) {
        throw new Error(errorMessage(body, "无法生成文章草稿"));
      }
      if (body.topicPlan) {
        setTopicPlan(toClientTopicPlan(body.topicPlan));
      }
      if (body.item) {
        setTopicPlan((current) => updateTopicPlanItem(current, body.item!));
      }
      setDraft(body.draft);
      if (getGzhDesignTheme(body.draft.themeId)) {
        setSelectedDesignThemeId(body.draft.themeId);
      }
      setRevisionInstruction("");
      setCardInstructions(emptyCardInstructions);
      setActiveDraftCard(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法生成文章草稿");
    } finally {
      setPending(null);
    }
  }

  async function requestTopicPlan(instructionOverride?: string) {
    const instruction = instructionOverride ?? topicPlanInstruction.trim();
    setPending({ kind: "topic-plan" });
    setError(null);
    try {
      const response = await fetch("/api/workflows/topic-plans/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ days: 7, instruction }),
      });
      const body = await readJson<ApiTopicPlanResponse>(response);
      if (!response.ok) {
        throw new Error(errorMessage(body, "无法生成发布主题计划"));
      }
      if (body.topicPlan?.items?.length) {
        const nextPlan = toClientTopicPlan(body.topicPlan);
        setTopicPlan(nextPlan);
        setSelectedTopicItemId(firstEditableTopicItemId(nextPlan));
        setWorkspaceMode("outline");
        const firstDraft = draftFromTopicItem(nextPlan?.items[0]);
        if (firstDraft) {
          setDraft(firstDraft);
        }
        return;
      }
      if (body.draft) {
        // Backward-compatible migration path for in-flight sessions/tests that still return a draft.
        setDraft(body.draft);
        if (getGzhDesignTheme(body.draft.themeId)) {
          setSelectedDesignThemeId(body.draft.themeId);
        }
        return;
      }
      throw new Error(errorMessage(body, "无法生成发布主题计划"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法生成发布主题计划");
    } finally {
      setPending(null);
    }
  }

  function selectTopicItem(item: ClientTopicPlanItem) {
    setSelectedTopicItemId(item.id || "");
    const itemDraft = draftFromTopicItem(item);
    setDraft(itemDraft);
    if (itemDraft && getGzhDesignTheme(itemDraft.themeId)) {
      setSelectedDesignThemeId(itemDraft.themeId);
    }
    setRevisionInstruction("");
    setCardInstructions(emptyCardInstructions);
    setActiveDraftCard(null);
  }

  async function generateDraftFromTopic(item: ClientTopicPlanItem) {
    setSelectedTopicItemId(item.id || "");
    if (item.id) {
      await requestDraft(
        `/api/workflows/topic-plans/items/${encodeURIComponent(item.id)}/draft`,
        { instruction: "" },
        "draft-generate",
      );
      setWorkspaceMode("article");
      router.push(`/workflows/items/${encodeURIComponent(item.id)}`);
      return;
    }
    setWorkspaceMode("article");
    const instruction = [
      `请根据连续发布计划中的 Day ${item.dayIndex} 生成一篇完整微信公众号文章。`,
      `当天主题：${topicPlanItemTitle(item)}`,
      `逻辑关系：${item.logic}`,
      `建议栏目：${item.columnName}`,
      `文章角度：${item.angle}`,
      `读者收益：${item.readerValue}`,
      "这篇文章需要承接整个系列的逻辑，但只生成当天这一篇的完整正文、封面提示词、标签和发布说明。",
    ].join("\n");
    await requestDraft(
      "/api/workflows/drafts/generate",
      { instruction },
      "draft-generate",
    );
  }

  async function regenerateDraft() {
    if (!draft) {
      return;
    }
    await requestDraft(
      "/api/workflows/drafts/regenerate",
      { currentDraft: draft, instruction: revisionInstruction.trim(), topicPlanItemId: selectedTopicPlanItemId || undefined },
      "draft-regenerate",
    );
  }

  useEffect(() => {
    if (!initialBrand || topicPlan || autoGenerateInFlightRef.current) {
      return;
    }
    autoGenerateInFlightRef.current = true;
    void requestTopicPlan();
    // Auto-generation should only run once for the initial brand/session; requestTopicPlan intentionally uses current local prompt state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBrand, topicPlan]);

  function switchDraftTheme(themeId: string) {
    const theme = getGzhDesignTheme(themeId);
    if (!theme) {
      return;
    }
    setSelectedDesignThemeId(theme.id);
    if (!draft) {
      return;
    }
    const themedDraft = applyDesignThemeToDraft(draft, theme.id, initialBrand);
    setDraft(themedDraft);
    if (selectedTopicPlanItemId && selectedTopicItem) {
      setTopicPlan((plan) => updateTopicPlanItem(plan, {
        ...selectedTopicItem,
        draftJson: JSON.stringify(themedDraft),
        articleHtml: themedDraft.articleHtml,
      }));
      void fetch(`/api/workflows/topic-plans/items/${encodeURIComponent(selectedTopicPlanItemId)}/draft/snapshot`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentDraft: themedDraft }),
      });
    }
  }

  function updateCardInstruction(card: DraftCardKey, value: string) {
    setCardInstructions((current) => ({ ...current, [card]: value }));
  }

  async function regenerateDraftCard(card: DraftCardDefinition) {
    if (!draft) {
      return;
    }
    const instruction = cardInstructions[card.key].trim();
    await requestDraft(
      "/api/workflows/drafts/regenerate",
      {
        currentDraft: draft,
        instruction: `请重点重写【${card.title}】卡片：${instruction || `请优化${card.description}，并保持整篇文章协调。`}`,
      },
      "draft-regenerate",
    );
  }



  async function generateCoverImage() {
    if (!draft) {
      return;
    }
    setPending({ kind: "cover-generate" });
    setError(null);
    try {
      const response = await fetch("/api/workflows/drafts/cover", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentDraft: draft,
          instruction: cardInstructions.cover.trim(),
          topicPlanItemId: selectedTopicPlanItemId || undefined,
        }),
      });
      const body = await readJson<ApiDraftResponse>(response);
      if (!response.ok || !body.draft) {
        throw new Error(errorMessage(body, "无法生成封面图"));
      }
      const themedDraft = applyDesignThemeToDraft(body.draft, body.draft.themeId, initialBrand);
      setDraft(themedDraft);
      if (selectedTopicPlanItemId) {
        setTopicPlan((current) => updateTopicPlanItem(current, {
          ...selectedTopicItem!,
          draftJson: JSON.stringify(themedDraft),
          articleHtml: themedDraft.articleHtml,
          coverPath: themedDraft.coverPath,
          coverUrl: themedDraft.coverUrl,
          status: "cover_ready",
        }));
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法生成封面图");
    } finally {
      setPending(null);
    }
  }

  function renderDraftCard(card: DraftCardDefinition) {
    if (!draft) {
      return null;
    }
    const isEditing = activeDraftCard === card.key;
    const coverPreviewSrc = card.key === "cover" ? publicCoverImageSrc(draft) : "";
    const coverCardStatus = coverPreviewSrc ? "封面图片已生成" : "封面未生成，发布前请先生成";
    return (
      <article
        key={card.key}
        style={{
          padding: 16,
          border: "1px solid var(--line)",
          borderRadius: 16,
          background: "#fffaf4",
          display: "grid",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "start" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 17 }}>{card.title}卡片</h3>
            <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: 13 }}>{card.description}</p>
          </div>
          <button
            type="button"
            style={subtleButtonStyle}
            onClick={() => setActiveDraftCard(isEditing ? null : card.key)}
          >
            修改{card.title}卡片
          </button>
        </div>
        <p style={{ margin: 0, whiteSpace: "pre-wrap", lineHeight: 1.7, color: "var(--ink)" }}>
          {draftCardValue(draft, card.key)}
        </p>
        {card.key === "cover" ? (
          <p
            style={{
              margin: 0,
              padding: "8px 10px",
              borderRadius: 10,
              background: coverPreviewSrc ? "#ecfdf5" : "#fff7ed",
              color: coverPreviewSrc ? "#047857" : "#b45309",
              fontSize: 13,
              fontWeight: 900,
            }}
          >
            {coverCardStatus}
          </p>
        ) : null}
        {coverPreviewSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            alt="封面卡片图片预览"
            src={coverPreviewSrc}
            onError={() => setCoverImageFailedSrc(coverPreviewSrc)}
            style={{
              width: "100%",
              aspectRatio: "2.35 / 1",
              objectFit: "cover",
              border: "1px solid var(--line)",
              borderRadius: 14,
            }}
          />
        ) : null}
        {isEditing ? (
          <div style={{ display: "grid", gap: 10 }}>
            <label style={fieldStyle}>
              {card.key === "cover" ? "封面生成提示词" : `${card.title}卡片修改提示词`}
              <textarea
                value={cardInstructions[card.key]}
                onChange={(event) => updateCardInstruction(card.key, event.target.value)}
                rows={3}
                placeholder={card.key === "cover" ? "例如：更像公众号头图，主体更清晰，留白给标题。" : `例如：${card.description}更具体、更有转化力。`}
                style={inputStyle}
              />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button
                type="button"
                style={buttonStyle}
                disabled={pending?.kind === "draft-regenerate"}
                onClick={() => regenerateDraftCard(card)}
              >
                只重写{card.title}卡片
              </button>
              {card.key === "cover" ? (
                <button
                  type="button"
                  style={subtleButtonStyle}
                  disabled={pending?.kind === "cover-generate"}
                  onClick={generateCoverImage}
                >
                  {pending?.kind === "cover-generate" ? "正在生成封面图…" : "生成封面图"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </article>
    );
  }

  async function confirmDraft(options: { scheduledPublishAt?: number | null; pendingKind?: "draft-confirm" | "schedule" } = {}): Promise<WorkflowRunWithSteps | null> {
    if (!draft || confirmInFlightRef.current) {
      return null;
    }
    confirmInFlightRef.current = true;
    setPending({ kind: options.pendingKind ?? "draft-confirm" });
    setError(null);
    try {
      const response = await fetch("/api/workflows/drafts/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentDraft: draft,
          topicPlanItemId: selectedTopicPlanItemId || undefined,
          ...(options.scheduledPublishAt ? { scheduledPublishAt: options.scheduledPublishAt } : {}),
        }),
      });
      const body = await readJson<ApiDraftResponse>(response);
      if (!response.ok || !body.run) {
        throw new Error(errorMessage(body, "无法确认发布预览"));
      }
      setRuns((current) => [body.run!, ...current]);
      if (selectedTopicPlanItemId && selectedTopicItem) {
        setTopicPlan((current) => updateTopicPlanItem(current, {
          ...selectedTopicItem,
          draftJson: JSON.stringify(draft),
          articleHtml: draft.articleHtml,
          coverPath: draft.coverPath,
          coverUrl: draft.coverUrl,
          status: options.scheduledPublishAt ? "scheduled" : "ready_to_publish",
          workflowRunId: body.run!.id,
        }));
      }
      // Keep the generated draft visible after saving so the article workspace and outline links remain stable.
      return body.run;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法确认发布预览");
      return null;
    } finally {
      confirmInFlightRef.current = false;
      setPending(null);
    }
  }

  async function transitionRun(runId: string, action: WorkflowTransitionAction) {
    setPending({ kind: "transition", runId, action });
    setError(null);
    try {
      const response = await fetch(`/api/workflows/runs/${runId}/transition`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, notes: "" }),
      });
      const body = await readJson<ApiRunResponse>(response);
      if (!response.ok || !body.run) {
        throw new Error(errorMessage(body, "无法更新工作流运行"));
      }
      setRuns((current) => current.map((item) => (item.id === runId ? body.run! : item)));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法更新工作流运行");
    } finally {
      setPending(null);
    }
  }

  async function publishRun(runId: string): Promise<WorkflowRunWithSteps | null> {
    setPending({ kind: "publish", runId });
    setError(null);
    try {
      const response = await fetch(`/api/workflows/runs/${runId}/publish`, {
        method: "POST",
      });
      const body = await readJson<ApiRunResponse>(response);
      if (body.run) {
        setRuns((current) => current.map((item) => (item.id === runId ? body.run! : item)));
        if (selectedTopicPlanItemId && selectedTopicItem?.workflowRunId === runId) {
          setTopicPlan((current) => updateTopicPlanItem(current, {
            ...selectedTopicItem,
            status: body.run!.status === "published" ? "published" : body.run!.status === "failed" ? "publish_failed" : selectedTopicItem.status,
          }));
        }
      }
      if (!response.ok || !body.run) {
        throw new Error(errorMessage(body, "无法发布到公众号"));
      }
      return body.run;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法发布到公众号");
      return null;
    } finally {
      setPending(null);
    }
  }

  async function publishSelectedArticle() {
    if (!draft || !draft.coverPath) {
      return;
    }
    const runToPublish = readyRunForCurrentSelection() ?? await confirmDraft();
    if (runToPublish) {
      const publishedRun = await publishRun(runToPublish.id);
      if (publishedRun && selectedTopicPlanItemId && selectedTopicItem) {
        setTopicPlan((current) => updateTopicPlanItem(current, {
          ...selectedTopicItem,
          status: publishedRun.status === "published" ? "published" : publishedRun.status === "failed" ? "publish_failed" : selectedTopicItem.status,
          workflowRunId: publishedRun.id,
        }));
      }
    }
  }

  function scheduledPublishTimestamp() {
    if (!scheduledPublishInput) {
      return null;
    }
    const timestamp = new Date(scheduledPublishInput).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  async function saveScheduledPublishPlan() {
    const scheduledPublishAt = scheduledPublishTimestamp();
    if (!draft || !draft.coverPath || !scheduledPublishAt) {
      setError("请选择有效的定时发布时间");
      return;
    }
    const existingRun = readyRunForCurrentSelection();
    if (existingRun) {
      const response = await fetch(`/api/workflows/runs/${existingRun.id}/schedule`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scheduledPublishAt }),
      });
      const body = await readJson<ApiRunResponse>(response);
      if (!response.ok || !body.run) {
        setError(errorMessage(body, "无法保存定时计划"));
        return;
      }
      setRuns((current) => current.map((item) => (item.id === existingRun.id ? body.run! : item)));
      if (selectedTopicPlanItemId && selectedTopicItem) {
        setTopicPlan((current) => updateTopicPlanItem(current, { ...selectedTopicItem, status: "scheduled", workflowRunId: body.run!.id }));
      }
      return;
    }
    await confirmDraft({ scheduledPublishAt, pendingKind: "schedule" });
  }

  function readyRunForCurrentSelection() {
    const currentWorkflowRunId = selectedTopicItem?.workflowRunId;
    if (!currentWorkflowRunId) {
      return undefined;
    }
    return runs.find((run) => run.id === currentWorkflowRunId && run.status === "ready_to_publish");
  }


  if (initialBrand) {
    const previewTheme = getGzhDesignTheme(draft?.themeId ?? selectedDesignThemeId) ?? selectedDesignTheme;
    const previewAuthor = initialBrand.defaultAuthor || "公众号作者";
    const coverImageSrc = publicCoverImageSrc(draft);
    const coverImageLoadFailed = Boolean(coverImageSrc && coverImageFailedSrc === coverImageSrc);
    const coverStatusText = pending?.kind === "cover-generate"
      ? "正在生成封面…"
      : coverImageLoadFailed
        ? "图片加载失败，请重新生成封面"
        : coverImageSrc
          ? "封面已生成，可用于发布"
          : "发布前必须先生成封面";
    const selectedItemDraft = draftFromTopicItem(selectedTopicItem);
    const outlinePreviewDraft = selectedItemDraft ?? draft;
    const selectedRunForItem = (selectedTopicItem?.workflowRunId
      ? runs.find((run) => run.id === selectedTopicItem.workflowRunId)
      : undefined)
      ?? runs.find((run) =>
        Boolean(draft?.title) &&
        run.title === draft?.title &&
        (run.coverPath === draft?.coverPath || !draft?.coverPath) &&
        ["ready_to_publish", "published", "failed"].includes(run.status),
      );
    const readyRunForSelectedItem = selectedRunForItem?.status === "ready_to_publish" ? selectedRunForItem : undefined;
    const selectedPublishStep = selectedRunForItem?.steps.find((step) => step.stepKey === "publish");
    const publishOutput = selectedPublishStep?.outputJson ? (() => {
      try {
        return JSON.parse(selectedPublishStep.outputJson) as { mediaId?: string; media_id?: string; url?: string; error?: string; method?: string };
      } catch {
        return {};
      }
    })() : {};
    const publishMediaId = publishOutput.mediaId || publishOutput.media_id || "";
    const publishUrl = publishOutput.url || "";
    const draftReadyText = selectedRunForItem ? "草稿箱已保存" : "草稿箱未保存";
    const publishStateText = selectedRunForItem?.status === "published"
      ? "已发布到公众号"
      : selectedRunForItem?.status === "failed" || selectedTopicItem?.status === "publish_failed"
        ? "发布失败，可重试"
        : selectedRunForItem?.scheduledPublishAt || selectedTopicItem?.status === "scheduled"
          ? "已定时发布计划"
          : readyRunForSelectedItem
            ? "待发布"
            : "未准备发布";

    const articleWorkspaceHref = (item: ClientTopicPlanItem) => item.id ? `/workflows/items/${encodeURIComponent(item.id)}` : "/workflows";

    const openArticleWorkspace = (item: ClientTopicPlanItem) => {
      selectTopicItem(item);
      setWorkspaceMode("article");
      if (item.id) {
        router.push(articleWorkspaceHref(item));
      }
    };


    const renderCoverMessagePreview = (sourceDraft: ArticleDraft | null, imageSrc: string, imageAlt: string) => (
      <section
        data-testid="wechat-message-preview"
        aria-label="图文消息卡片预览"
        style={{
          overflow: "hidden",
          border: "1px solid #ece7df",
          borderRadius: 20,
          background: "#fff",
          boxShadow: "0 14px 34px rgba(15, 23, 42, .08)",
        }}
      >
        <p style={{ margin: 0, padding: "14px 14px 10px", color: "#8a8f98", fontSize: 13, fontWeight: 800 }}>
          图文消息预览
        </p>
        <div style={{ position: "relative", minHeight: 178, background: `${previewTheme.color}12` }}>
          {imageSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              alt={imageAlt}
              src={imageSrc}
              onError={() => setCoverImageFailedSrc(imageSrc)}
              style={{ display: "block", width: "100%", aspectRatio: "2.35 / 1", objectFit: "cover" }}
            />
          ) : (
            <div
              style={{
                display: "grid",
                minHeight: 178,
                placeItems: "center",
                color: previewTheme.color,
                fontWeight: 900,
                background: `linear-gradient(135deg, ${previewTheme.color}18, #fffaf4)`,
              }}
            >
              待生成封面
            </div>
          )}
          <div
            style={{
              position: "absolute",
              inset: "auto 0 0",
              padding: "36px 16px 16px",
              background: imageSrc
                ? "linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,.68))"
                : "linear-gradient(180deg, rgba(255,255,255,0), rgba(255,255,255,.95))",
            }}
          >
            <h3 style={{ margin: 0, color: imageSrc ? "#fff" : "#111827", fontSize: 21, lineHeight: 1.26, letterSpacing: "-.02em" }}>
              {sourceDraft?.title || topicPlanItemTitle(selectedTopicItem ?? { dayIndex: 0, topicTitle: "待生成文章", logic: "", columnName: "", angle: "", readerValue: "" })}
            </h3>
          </div>
        </div>
        <div style={{ display: "grid", gap: 8, padding: 14 }}>
          {sourceDraft?.summary ? <p style={{ margin: 0, color: "#4b5563", lineHeight: 1.65 }}>{sourceDraft.summary}</p> : null}
          <p style={{ margin: 0, color: "#8a8f98", fontSize: 13 }}>
            {previewAuthor} · {sourceDraft?.columnName || selectedTopicItem?.columnName || "默认栏目"} · {previewTheme.name}
          </p>
        </div>
      </section>
    );

    const renderArticleReaderPreview = (sourceDraft: ArticleDraft | null) => (
      <section
        aria-label="正文阅读页预览"
        style={{ borderRadius: 20, background: "#fff", padding: "18px 18px 24px", border: "1px solid #ece7df" }}
      >
        <p style={{ margin: "0 0 14px", color: previewTheme.color, fontSize: 13, fontWeight: 900 }}>正文阅读页预览</p>
        {sourceDraft ? (
          <>
            <h2 style={{ margin: 0, fontSize: 25, lineHeight: 1.28, color: "#111827", letterSpacing: "-.02em" }}>
              {sourceDraft.title}
            </h2>
            {sourceDraft.subtitle ? <p style={{ margin: "10px 0 0", color: "#6b7280", lineHeight: 1.7 }}>{sourceDraft.subtitle}</p> : null}
            <p style={{ margin: "14px 0 0", color: "#8a8f98", fontSize: 14 }}>
              {previewAuthor} · {sourceDraft.columnName || "默认栏目"}
            </p>
            <p style={{ margin: "8px 0 0", color: previewTheme.color, fontSize: 13, fontWeight: 800 }}>
              {previewTheme.name}
            </p>
            <div
              data-testid="article-preview-html"
              style={{ marginTop: 18, overflowWrap: "anywhere" }}
              dangerouslySetInnerHTML={{ __html: sourceDraft.articleHtml }}
            />
          </>
        ) : (
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.7 }}>
            文章生成后，这里会显示排版后的公众号正文效果。
          </p>
        )}
      </section>
    );

    const renderTemplatePreviewCards = () => (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
        {gzhDesignThemes.map((theme) => {
          const active = previewTheme.id === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              data-testid="template-preview-card"
              aria-pressed={active}
              aria-label={`选择排版模板 ${theme.name}`}
              onClick={() => switchDraftTheme(theme.id)}
              style={{
                ...subtleButtonStyle,
                minHeight: 0,
                padding: 0,
                overflow: "hidden",
                textAlign: "left",
                borderColor: active ? theme.color : "var(--line)",
                background: "#fff",
                boxShadow: active ? `0 0 0 3px ${theme.color}22` : "0 10px 28px rgba(15, 23, 42, .06)",
              }}
            >
              <span style={{ display: "grid", gap: 10, padding: 14 }}>
                <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <strong style={{ color: theme.color }}>{theme.name}</strong>
                  {active ? <span style={{ fontSize: 12, color: theme.color, fontWeight: 900 }}>当前</span> : null}
                </span>
                <span style={{ display: "block", borderLeft: `5px solid ${theme.color}`, paddingLeft: 10 }}>
                  <span style={{ display: "block", fontSize: 18, color: "#111827", fontWeight: 900 }}>标题样式预览</span>
                  <span style={{ display: "block", marginTop: 4, color: "#6b7280", fontSize: 12 }}>{theme.useCases}</span>
                </span>
                <span style={{ display: "block", padding: "9px 10px", borderRadius: 12, background: `${theme.color}12`, color: theme.color, fontWeight: 900 }}>
                  重点提示块
                </span>
                <span style={{ display: "block", color: "#4b5563", lineHeight: 1.65, fontSize: 13 }}>
                  正文段落展示模板的字号、行距和强调色。
                </span>
              </span>
            </button>
          );
        })}
      </div>
    );

    const workflowConnector = (
      <div aria-hidden="true" style={{ width: 2, minHeight: 24, background: `linear-gradient(${previewTheme.color}, #f3d2c3)`, marginLeft: 24 }} />
    );

    const outlineStatusMeta = (item: ClientTopicPlanItem) => {
      const itemDraft = draftFromTopicItem(item);
      const itemCover = publicCoverImageSrc(itemDraft ?? ({ coverPath: item.coverPath || "", coverUrl: item.coverUrl || "" } as ArticleDraft));
      if (item.status === "published") {
        return { label: "已发布", color: "#2563eb", bg: "#eff6ff", border: "#bfdbfe", progress: 100 };
      }
      if (item.status === "publish_failed") {
        return { label: "发布失败", color: "#dc2626", bg: "#fef2f2", border: "#fecaca", progress: 92 };
      }
      if (item.status === "scheduled") {
        return { label: "已定时", color: "#7c3aed", bg: "#f5f3ff", border: "#ddd6fe", progress: 96 };
      }
      if (item.status === "ready_to_publish") {
        return { label: "待发布", color: "#7c3aed", bg: "#f5f3ff", border: "#ddd6fe", progress: 92 };
      }
      if (item.status === "cover_ready" || itemCover) {
        return { label: "封面完成", color: "#0891b2", bg: "#ecfeff", border: "#a5f3fc", progress: 72 };
      }
      if (item.status === "drafted" || itemDraft) {
        return { label: "正文完成", color: "#059669", bg: "#ecfdf5", border: "#a7f3d0", progress: 48 };
      }
      return { label: "计划中", color: "#b45309", bg: "#fff7ed", border: "#fed7aa", progress: 18 };
    };

    const completedTopicCount = topicPlanItems.filter((item) => draftFromTopicItem(item)).length;
    const coverReadyTopicCount = topicPlanItems.filter((item) => {
      const itemDraft = draftFromTopicItem(item);
      return Boolean(publicCoverImageSrc(itemDraft ?? ({ coverPath: item.coverPath || "", coverUrl: item.coverUrl || "" } as ArticleDraft)));
    }).length;
    const publishedTopicCount = topicPlanItems.filter((item) => item.status === "published").length;
    const outlineProgress = topicPlanItems.length ? Math.round((completedTopicCount / topicPlanItems.length) * 100) : 0;

    const renderOutlineMode = () => (
      <section style={{ display: "grid", gap: 16 }}>
        <section
          aria-label="工作流顶部操作栏"
          style={{
            ...cardStyle,
            position: "sticky",
            top: 76,
            zIndex: 10,
            display: "grid",
            gridTemplateColumns: "minmax(260px, .86fr) minmax(280px, 1fr) minmax(260px, .8fr)",
            gap: 14,
            alignItems: "center",
            padding: 16,
            background: "rgba(255,253,249,.94)",
            backdropFilter: "blur(14px)",
          }}
        >
          <div style={{ display: "grid", gap: 7 }}>
            <p className="dashboard-kicker" style={{ margin: 0 }}>Outline Workflow</p>
            <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-.03em", lineHeight: 1.16 }}>
              先生成连续 7 天发布大纲
            </h2>
            <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.55, fontSize: 13 }}>
              AI 读取品牌档案自动规划；这里集中放置重写、进度和预览切换，下面直接展示全宽大纲树。
            </p>
          </div>

          <label style={{ ...fieldStyle, gap: 5 }}>
            整体修改提示词
            <textarea
              value={topicPlanInstruction}
              onChange={(event) => setTopicPlanInstruction(event.target.value)}
              rows={2}
              placeholder="例如：前 3 天讲风险认知，后 4 天讲排查方法。"
              style={{ ...inputStyle, minHeight: 58, background: "#fffaf4" }}
            />
          </label>

          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
              <button type="button" style={{ ...buttonStyle, minHeight: 36, padding: "8px 12px" }} disabled={pending?.kind === "topic-plan"} onClick={() => requestTopicPlan()}>
                {pending?.kind === "topic-plan" ? "AI 正在生成 7 天主题计划…" : topicPlanItems.length ? "整体重写大纲" : "生成 7 天大纲"}
              </button>
              <button type="button" style={{ ...(outlinePreviewMode === "article" ? buttonStyle : subtleButtonStyle), minHeight: 36, padding: "8px 12px" }} onClick={() => setOutlinePreviewMode("article")}>文章预览</button>
              <button type="button" style={{ ...(outlinePreviewMode === "cover" ? buttonStyle : subtleButtonStyle), minHeight: 36, padding: "8px 12px" }} onClick={() => setOutlinePreviewMode("cover")}>封面预览</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
              {[
                ["进度", `${outlineProgress}%`],
                ["正文", `${completedTopicCount}/${topicPlanItems.length || 7}`],
                ["封面", `${coverReadyTopicCount}/${topicPlanItems.length || 7}`],
                ["发布", `${publishedTopicCount}/${topicPlanItems.length || 7}`],
              ].map(([label, value]) => (
                <span key={label} style={{ padding: "7px 9px", borderRadius: 12, background: "#fff7ed", border: "1px solid #f1e1d2", color: "#6b422c", fontSize: 12, fontWeight: 900, textAlign: "center" }}>
                  {label} {value}
                </span>
              ))}
            </div>
            <div style={{ color: "#8a8f98", fontSize: 12, fontWeight: 800, textAlign: "right", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {outlinePreviewDraft ? `当前节点：${outlinePreviewDraft.title}` : (topicPlan?.title ? `当前计划：${topicPlan.title}` : "未生成计划时不要求先填写文章主题")}
            </div>
          </div>
        </section>

        <section aria-label="七天发布大纲树" style={{ ...cardStyle, padding: "clamp(18px, 2.5vw, 30px)" }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "end", marginBottom: 18 }}>
            <div>
              <p className="dashboard-kicker">7-Day Tree</p>
              <h2 style={{ margin: 0, fontSize: 26, letterSpacing: "-.03em" }}>七天发布大纲树</h2>
            </div>
            <span style={{ padding: "7px 12px", borderRadius: 999, background: "#fff7ed", color: "#a84224", fontSize: 13, fontWeight: 900 }}>
              {topicPlanItems.length || 0} 个主题节点
            </span>
          </div>

          {topicPlanItems.length > 0 ? (
            <div style={{ position: "relative", display: "grid", gap: 14 }}>
              <div aria-hidden="true" style={{ position: "absolute", left: 28, top: 28, bottom: 28, width: 3, borderRadius: 999, background: "linear-gradient(180deg, #ee7246, #f7c7a7 52%, #059669)" }} />
              {topicPlanItems.map((item, index) => {
                const itemDraft = draftFromTopicItem(item);
                const itemCover = publicCoverImageSrc(itemDraft ?? ({ coverPath: item.coverPath || "", coverUrl: item.coverUrl || "" } as ArticleDraft));
                const selected = selectedTopicItem?.id === item.id;
                const statusMeta = outlineStatusMeta(item);
                return (
                  <article
                    key={item.id || `${item.dayIndex}-${topicPlanItemTitle(item)}`}
                    aria-label={`Day ${item.dayIndex} ${topicPlanItemTitle(item)}`}
                    onClick={() => selectTopicItem(item)}
                    style={{
                      position: "relative",
                      display: "grid",
                      gridTemplateColumns: "58px minmax(0, 1fr)",
                      gap: 16,
                      alignItems: "start",
                      cursor: "pointer",
                    }}
                  >
                    <div
                      style={{
                        position: "relative",
                        zIndex: 1,
                        width: 58,
                        height: 58,
                        borderRadius: 20,
                        display: "grid",
                        placeItems: "center",
                        background: selected ? previewTheme.color : "#fff",
                        color: selected ? "#fff" : previewTheme.color,
                        border: selected ? `1px solid ${previewTheme.color}` : "1px solid #f0d9c8",
                        boxShadow: selected ? `0 16px 36px ${previewTheme.color}30` : "0 12px 30px rgba(75,53,38,.08)",
                        fontWeight: 950,
                      }}
                    >
                      D{item.dayIndex}
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "minmax(0, 1fr) minmax(170px, .34fr)",
                        gap: 16,
                        padding: 18,
                        border: selected ? `2px solid ${previewTheme.color}` : "1px solid var(--line)",
                        borderRadius: 22,
                        background: selected
                          ? `linear-gradient(135deg, ${previewTheme.color}10, #fffdf9 42%, #fff7ed)`
                          : "linear-gradient(135deg, #fffdf9, #fffaf4)",
                        boxShadow: selected ? `0 18px 46px ${previewTheme.color}18` : "0 12px 32px rgba(75,53,38,.06)",
                      }}
                    >
                      <div style={{ display: "grid", gap: 10 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                          <span style={{ padding: "6px 10px", borderRadius: 999, background: statusMeta.bg, color: statusMeta.color, border: `1px solid ${statusMeta.border}`, fontSize: 12, fontWeight: 950 }}>
                            {statusMeta.label}
                          </span>
                          <span style={{ color: "#8a8f98", fontSize: 12, fontWeight: 900 }}>第 {index + 1} 步 / 7</span>
                          {itemDraft ? <span style={{ color: "#047857", fontSize: 12, fontWeight: 900 }}>已连接文章</span> : null}
                          {itemCover ? <span style={{ color: "#0891b2", fontSize: 12, fontWeight: 900 }}>已连接封面</span> : null}
                        </div>
                        <h3 style={{ margin: 0, color: "#2f241c", fontSize: 21, lineHeight: 1.32, letterSpacing: "-.02em" }}>{topicPlanItemTitle(item)}</h3>
                        <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.7 }}>
                          <strong style={{ color: "#6b422c" }}>逻辑：</strong>{item.logic || "待 AI 补全这一天在系列中的承接关系。"}
                        </p>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                          <span style={{ padding: 10, borderRadius: 14, background: "rgba(255,255,255,.72)", border: "1px solid #f0e1d2", color: "#6b7280", fontSize: 12, lineHeight: 1.45 }}>
                            <strong style={{ display: "block", color: "#4b3526", marginBottom: 3 }}>栏目</strong>{item.columnName || "未定"}
                          </span>
                          <span style={{ padding: 10, borderRadius: 14, background: "rgba(255,255,255,.72)", border: "1px solid #f0e1d2", color: "#6b7280", fontSize: 12, lineHeight: 1.45 }}>
                            <strong style={{ display: "block", color: "#4b3526", marginBottom: 3 }}>角度</strong>{item.angle || "待生成"}
                          </span>
                          <span style={{ padding: 10, borderRadius: 14, background: "rgba(255,255,255,.72)", border: "1px solid #f0e1d2", color: "#6b7280", fontSize: 12, lineHeight: 1.45 }}>
                            <strong style={{ display: "block", color: "#4b3526", marginBottom: 3 }}>读者价值</strong>{item.readerValue || "待生成"}
                          </span>
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                          {item.id ? (
                            <Link
                              style={{ ...buttonStyle, display: "inline-grid", placeItems: "center", textAlign: "center" }}
                              href={articleWorkspaceHref(item)}
                              onClick={() => { selectTopicItem(item); setWorkspaceMode("article"); }}
                            >
                              进入 Day {item.dayIndex} 单篇工作台
                            </Link>
                          ) : (
                            <button type="button" style={buttonStyle} onClick={() => openArticleWorkspace(item)}>
                              进入 Day {item.dayIndex} 单篇工作台
                            </button>
                          )}
                          <button
                            type="button"
                            style={subtleButtonStyle}
                            disabled={pending?.kind === "draft-generate"}
                            onClick={(event) => {
                              event.stopPropagation();
                              generateDraftFromTopic(item);
                            }}
                          >
                            {pending?.kind === "draft-generate" ? "生成中…" : itemDraft ? "重新生成文章" : "生成文章"}
                          </button>
                        </div>
                      </div>

                      <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
                        <div style={{ height: 8, borderRadius: 999, background: "#f3e5d8", overflow: "hidden" }}>
                          <span style={{ display: "block", width: `${statusMeta.progress}%`, height: "100%", background: statusMeta.color, borderRadius: 999 }} />
                        </div>
                        <div style={{ overflow: "hidden", minHeight: 118, borderRadius: 18, border: `1px solid ${statusMeta.border}`, background: statusMeta.bg }}>
                          {itemCover ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={itemCover} alt={`Day ${item.dayIndex} 封面预览`} style={{ display: "block", width: "100%", height: 118, objectFit: "cover" }} />
                          ) : itemDraft ? (
                            <div style={{ padding: 12, color: "#344054", fontSize: 12, lineHeight: 1.55 }}>
                              <strong style={{ display: "block", marginBottom: 6, color: statusMeta.color }}>文章预览</strong>
                              {itemDraft.summary || itemDraft.title}
                            </div>
                          ) : (
                            <div style={{ display: "grid", minHeight: 118, placeItems: "center", padding: 12, color: statusMeta.color, textAlign: "center", fontSize: 13, fontWeight: 900 }}>
                              待连接文章 / 封面
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div style={{ padding: 28, borderRadius: 22, background: "#fffaf4", border: "1px dashed var(--line)", color: "var(--muted)", lineHeight: 1.8, textAlign: "center" }}>
              {pending?.kind === "topic-plan" ? "AI 正在根据品牌档案规划连续发布主题。" : "尚未生成主题计划。点击上方按钮后，系统会直接读取品牌档案生成七天主题树。"}
            </div>
          )}
        </section>

        <RunsBoard runs={runs} groupedRuns={groupedRuns} pending={pending} onTransition={transitionRun} onPublish={publishRun} />
      </section>
    );

    const renderArticleMode = () => (
      <section style={{ display: "grid", gap: 18 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <Link href="/workflows" style={{ ...subtleButtonStyle, display: "inline-grid", placeItems: "center" }} onClick={() => setWorkspaceMode("outline")}>
            返回七天大纲树
          </Link>
          <p style={{ margin: 0, color: "var(--muted)", fontWeight: 800 }}>
            Day {selectedTopicItem?.dayIndex ?? "-"} · {selectedTopicItem ? topicPlanItemTitle(selectedTopicItem) : "请选择主题"}
          </p>
        </div>

        <nav aria-label="单篇工作流顶部步骤" style={{ ...cardStyle, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: 14 }}>
          {["1 题目", "2 正文", "3 封面", "4 模板", "5 预览", "6 发布"].map((label) => (
            <span key={label} style={{ padding: "8px 12px", borderRadius: 999, background: "#fff1e8", color: "#a84224", fontSize: 13, fontWeight: 900 }}>
              {label}
            </span>
          ))}
          <span style={{ marginLeft: "auto", color: "var(--muted)", fontSize: 13, fontWeight: 800 }}>所有流程节点纵向展示，不再占用左侧菜单栏空间</span>
        </nav>

        <section style={{ display: "grid", gap: 18 }}>
          <div aria-label="单篇文章工作流树" style={{ display: "grid", gap: 0 }}>
            <article style={cardStyle}>
              <p className="dashboard-kicker">Article Workflow</p>
              <h2 style={{ margin: "0 0 12px", fontSize: 22 }}>1. 题目</h2>
              <h3 style={{ margin: 0, fontSize: 24, lineHeight: 1.3 }}>{draft?.title || (selectedTopicItem ? topicPlanItemTitle(selectedTopicItem) : "等待选择主题")}</h3>
              {draft?.subtitle ? <p style={{ margin: "8px 0 0", color: "var(--muted)", lineHeight: 1.65 }}>{draft.subtitle}</p> : null}
              {selectedTopicItem ? <p style={{ margin: "12px 0 0", color: "#6b7280", lineHeight: 1.65 }}>选题逻辑：{selectedTopicItem.logic}</p> : null}
              {selectedTopicItem ? <p style={{ margin: "8px 0 0", color: "#6b7280", lineHeight: 1.65 }}>栏目：{draft?.columnName || selectedTopicItem.columnName || "未定"} · 角度：{draft?.angle || selectedTopicItem.angle || "待生成"}</p> : null}
              <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                  {selectedTopicItem ? (
                    <button type="button" style={buttonStyle} disabled={pending?.kind === "draft-generate"} onClick={() => generateDraftFromTopic(selectedTopicItem)}>
                      {draft ? "按当前主题重新生成文章" : "生成这一天的文章"}
                    </button>
                  ) : null}
                  {draft ? (
                    <button type="button" style={subtleButtonStyle} onClick={() => setActiveDraftCard(activeDraftCard === "title" ? null : "title")}>
                      修改题目卡片
                    </button>
                  ) : null}
                </div>
                {draft && activeDraftCard === "title" ? (
                  <div style={{ display: "grid", gap: 8 }}>
                    <label style={fieldStyle}>
                      题目卡片修改提示词
                      <textarea value={cardInstructions.title} onChange={(event) => updateCardInstruction("title", event.target.value)} rows={3} placeholder="例如：标题更有冲突感，副标题更具体。" style={inputStyle} />
                    </label>
                    <button type="button" style={buttonStyle} disabled={pending?.kind === "draft-regenerate"} onClick={() => regenerateDraftCard(draftCardDefinitions.find((card) => card.key === "title")!)}>
                      {pending?.kind === "draft-regenerate" ? "正在重写题目…" : "只重写题目卡片"}
                    </button>
                  </div>
                ) : null}
              </div>
            </article>
            {workflowConnector}

            <article style={cardStyle}>
              <h2 style={{ margin: "0 0 12px", fontSize: 22 }}>2. 文章内容</h2>
              {draft ? (
                <div style={{ display: "grid", gap: 12 }}>
                  {renderDraftCard(draftCardDefinitions.find((card) => card.key === "summary")!)}
                  {renderDraftCard(draftCardDefinitions.find((card) => card.key === "body")!)}
                  <label style={fieldStyle}>
                    修改提示词
                    <textarea value={revisionInstruction} onChange={(event) => setRevisionInstruction(event.target.value)} rows={3} placeholder="例如：标题更尖锐，正文压缩 30%，案例更贴近跨境电商卖家。" style={inputStyle} />
                  </label>
                  <button type="button" style={subtleButtonStyle} disabled={pending?.kind === "draft-regenerate"} onClick={regenerateDraft}>
                    {pending?.kind === "draft-regenerate" ? "正在重新生成…" : "按提示词重新生成"}
                  </button>
                </div>
              ) : (
                <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.7 }}>先在题目节点生成文章，正文节点会展示摘要、结构和完整内容。</p>
              )}
            </article>
            {workflowConnector}

            <article style={cardStyle}>
              <h2 style={{ margin: "0 0 12px", fontSize: 22 }}>3. 封面生成</h2>
              <p style={{ margin: "0 0 12px", color: coverImageSrc && !coverImageLoadFailed ? "#047857" : "#b45309", fontWeight: 900 }}>{coverStatusText}</p>
              {coverImageSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img alt="封面卡片图片预览" src={coverImageSrc} onError={() => setCoverImageFailedSrc(coverImageSrc)} style={{ width: "100%", aspectRatio: "2.35 / 1", objectFit: "cover", border: "1px solid var(--line)", borderRadius: 14 }} />
              ) : null}
              {draft ? (
                <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                  <label style={fieldStyle}>
                    封面调整提示词
                    <textarea value={cardInstructions.cover} onChange={(event) => updateCardInstruction("cover", event.target.value)} rows={3} placeholder="例如：更像公众号头图，主体更清晰，留白给标题。" style={inputStyle} />
                  </label>
                  <button type="button" style={buttonStyle} disabled={pending?.kind === "cover-generate"} onClick={generateCoverImage}>
                    {pending?.kind === "cover-generate" ? "正在生成封面图…" : coverImageSrc ? "重新生成封面" : "生成封面图"}
                  </button>
                </div>
              ) : null}
            </article>
            {workflowConnector}

            <article style={cardStyle}>
              <h2 style={{ margin: "0 0 12px", fontSize: 22 }}>4. 排版模板</h2>
              <p style={{ margin: "0 0 14px", color: "var(--muted)", lineHeight: 1.7 }}>
                直接看效果选模板。切换模板只会重排当前文章，不会再次调用 AI。
              </p>
              {renderTemplatePreviewCards()}
            </article>
            {workflowConnector}

            <article style={cardStyle}>
              <h2 style={{ margin: "0 0 12px", fontSize: 22 }}>5. 整体预览</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <button type="button" style={articlePreviewMode === "cover" ? buttonStyle : subtleButtonStyle} onClick={() => setArticlePreviewMode("cover")}>封面效果</button>
                <button type="button" style={articlePreviewMode === "article" ? buttonStyle : subtleButtonStyle} onClick={() => setArticlePreviewMode("article")}>正文效果</button>
              </div>
              <div style={previewShellStyle(previewTheme.color)} data-testid="wechat-phone-preview" data-theme-id={previewTheme.id}>
                <article style={{ display: "grid", gap: 16, borderRadius: 22, background: "#f7f7f5", padding: 14, minHeight: 420 }}>
                  <p style={{ margin: "2px 2px 0", color: previewTheme.color, fontSize: 13, fontWeight: 900 }}>公众号预览</p>
                  {articlePreviewMode === "cover"
                    ? renderCoverMessagePreview(draft, coverImageSrc, "图文消息封面预览")
                    : renderArticleReaderPreview(draft)}
                </article>
              </div>
            </article>
            {workflowConnector}

            <article aria-label="发布控制台" style={cardStyle}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "start" }}>
                <div>
                  <p className="dashboard-kicker">Publish Console</p>
                  <h2 style={{ margin: "0 0 12px", fontSize: 22 }}>6. 发布</h2>
                  <p style={{ margin: "0 0 14px", color: "var(--muted)", lineHeight: 1.7 }}>
                    确认最终预览后，可以保存本地待发布草稿、一键调用公众号发布链路，或先保存定时发布时间。
                  </p>
                </div>
                <span style={{ padding: "8px 12px", borderRadius: 999, background: selectedRunForItem?.status === "published" ? "#eff6ff" : selectedTopicItem?.status === "scheduled" ? "#f5f3ff" : "#fff7ed", color: selectedRunForItem?.status === "published" ? "#2563eb" : selectedTopicItem?.status === "scheduled" ? "#7c3aed" : "#a84224", fontWeight: 900, fontSize: 13 }}>
                  {publishStateText}
                </span>
              </div>

              <p style={{ margin: "0 0 10px", color: "var(--ink)", fontWeight: 900 }}>发布前检查</p>
              <section aria-label="发布前检查" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 14 }}>
                {[
                  ["正文", draft?.articleHtml || draft?.articleMarkdown ? "正文已生成" : "正文未生成"],
                  ["封面", draft?.coverPath ? "封面已生成" : "封面未生成"],
                  ["模板", draft?.themeId ? "模板已选择" : "模板未选择"],
                  ["草稿", draftReadyText],
                ].map(([label, value]) => (
                  <div key={label} style={{ padding: "10px 12px", borderRadius: 14, border: "1px solid #f0dfd0", background: "#fffaf4" }}>
                    <p style={{ margin: 0, color: "#8a8f98", fontSize: 12, fontWeight: 900 }}>{label}</p>
                    <p style={{ margin: "4px 0 0", color: "var(--ink)", fontWeight: 900 }}>{value}</p>
                  </div>
                ))}
              </section>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
                <button
                  type="button"
                  style={buttonStyle}
                  disabled={!draft || !draft.coverPath || pending?.kind === "cover-generate" || pending?.kind === "draft-confirm" || pending?.kind === "schedule"}
                  onClick={() => void confirmDraft()}
                >
                  {pending?.kind === "draft-confirm" ? "正在保存…" : selectedRunForItem ? "更新本地草稿" : "保存到公众号草稿箱"}
                </button>
                <button
                  type="button"
                  style={subtleButtonStyle}
                  disabled={!draft || !draft.coverPath || pending?.kind === "cover-generate" || pending?.kind === "publish" || pending?.kind === "draft-confirm" || pending?.kind === "schedule"}
                  onClick={() => void publishSelectedArticle()}
                >
                  {pending?.kind === "publish" ? "正在发布…" : "一键发布"}
                </button>
                <label style={{ ...fieldStyle, minWidth: 220, margin: 0 }}>
                  定时发布时间
                  <input
                    aria-label="定时发布时间"
                    type="datetime-local"
                    value={scheduledPublishInput}
                    onChange={(event) => setScheduledPublishInput(event.target.value)}
                    style={inputStyle}
                  />
                </label>
                <button
                  type="button"
                  style={subtleButtonStyle}
                  disabled={!draft || !draft.coverPath || pending?.kind === "cover-generate" || pending?.kind === "draft-confirm" || pending?.kind === "schedule"}
                  onClick={() => void saveScheduledPublishPlan()}
                >
                  {pending?.kind === "schedule" ? "正在保存定时…" : "保存定时计划"}
                </button>
              </div>
              <div style={{ display: "grid", gap: 6, marginTop: 12, color: "#6b7280", fontSize: 13, lineHeight: 1.6 }}>
                <p style={{ margin: 0 }}>当前状态见右上角状态标签</p>
                {selectedRunForItem?.scheduledPublishAt || selectedTopicItem?.status === "scheduled" ? <p style={{ margin: 0, color: "#7c3aed", fontWeight: 900 }}>已定时</p> : null}
                {selectedRunForItem?.scheduledPublishAt ? <p style={{ margin: 0 }}>定时：{formatScheduledPublishAt(selectedRunForItem.scheduledPublishAt)}</p> : null}
                {publishMediaId ? <p style={{ margin: 0 }}>草稿 media_id：<strong>{publishMediaId}</strong></p> : null}
                {publishUrl ? <p style={{ margin: 0 }}>发布链接：{publishUrl}</p> : null}
                {selectedPublishStep?.errorMessage ? <p style={{ margin: 0, color: "#dc2626" }}>失败原因：{selectedPublishStep.errorMessage}</p> : null}
                <p style={{ margin: 0, color: "#8a8f98" }}>定时发布第一阶段保存本地计划；真正后台自动执行会在后续接入任务调度器。</p>
              </div>
            </article>
          </div>

          <section style={cardStyle}>
            <p className="dashboard-kicker">Publish Board</p>
            <h2 style={{ margin: "0 0 12px", fontSize: 21 }}>发布状态</h2>
            <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.7 }}>
              单篇文章工作流最后一步保存或发布后，会在这里更新公众号草稿和发布状态。
            </p>
          </section>
          <RunsBoard runs={runs} groupedRuns={groupedRuns} pending={pending} onTransition={transitionRun} onPublish={publishRun} />
        </section>
      </section>
    );

    return (
      <section style={{ display: "grid", gap: 24 }}>
        <header>
          <p className="dashboard-kicker">Workflows</p>
          <h1 style={{ margin: "8px 0", fontSize: "clamp(30px, 5vw, 44px)" }}>
            公众号自动发布工作台
          </h1>
          <p style={{ margin: 0, color: "var(--muted)", maxWidth: 900, lineHeight: 1.7 }}>
            已读取设置中的品牌档案。现在先生成七天大纲树，再点击某一天进入单篇文章工作流树，按题目、正文、封面、排版、预览和发布的顺序完成公众号内容生产。
          </p>
        </header>

        {error ? <p role="alert" style={{ ...cardStyle, color: "#a84224" }}>{error}</p> : null}

        {workspaceMode === "outline" ? renderOutlineMode() : renderArticleMode()}
      </section>
    );
  }

  return (
    <section style={{ display: "grid", gap: 24 }}>
      <header>
        <p className="dashboard-kicker">Workflows</p>
        <h1 style={{ margin: "8px 0", fontSize: "clamp(30px, 5vw, 44px)" }}>工作流工作台</h1>
        <p style={{ margin: 0, color: "var(--muted)", maxWidth: 720, lineHeight: 1.7 }}>
          还没有可读取的品牌档案。请先在设置中完善品牌档案；也可以继续使用手动模板工作流。
        </p>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
        <SummaryCard value={`${templates.length} 个模板`} detail="可复用的选题、写作、配图与发布流程" />
        <SummaryCard value={`${activeRuns} 个进行中`} detail="草稿、运行中、审核中或待发布的文章" />
        <SummaryCard value={`${blockedRuns} 个阻塞`} detail={`${readyRuns} 篇文章已经进入待发布状态`} />
      </div>

      {error ? <p role="alert" style={{ ...cardStyle, color: "#a84224" }}>{error}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 0.95fr) minmax(0, 1.05fr)", gap: 18 }}>
        <section style={{ display: "grid", gap: 18, alignContent: "start" }}>
          <form aria-label="创建工作流模板" onSubmit={createTemplate} style={cardStyle}>
            <p className="dashboard-kicker">模板</p>
            <h2 style={{ margin: "0 0 16px", fontSize: 21 }}>创建模板</h2>
            <div style={{ display: "grid", gap: 12 }}>
              <label style={fieldStyle}>
                模板名称
                <input name="name" required maxLength={120} style={inputStyle} />
              </label>
              <label style={fieldStyle}>
                模板描述
                <textarea name="description" maxLength={1000} rows={3} style={inputStyle} />
              </label>
              <label style={fieldStyle}>
                发布方式
                <select name="publishMethod" defaultValue="api" style={inputStyle}>
                  <option value="api">API 草稿</option>
                  <option value="browser">浏览器辅助</option>
                  <option value="remote-api">远程 API</option>
                </select>
              </label>
              <label style={fieldStyle}>
                默认作者
                <input name="defaultAuthor" maxLength={64} style={inputStyle} />
              </label>
              <label style={fieldStyle}>
                排版主题
                <select
                  name="defaultTheme"
                  value={selectedDesignThemeId}
                  onChange={(event) => setSelectedDesignThemeId(event.target.value)}
                  style={inputStyle}
                >
                  {gzhDesignThemes.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name} · {theme.useCases}
                    </option>
                  ))}
                </select>
              </label>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.6 }}>
                已嵌入 isjiamu/gzh-design-skill 主题：{selectedDesignTheme.name} · {selectedDesignTheme.color}
              </p>
              <button style={buttonStyle} disabled={pending?.kind === "template"} type="submit">
                {pending?.kind === "template" ? "正在创建模板…" : "创建模板"}
              </button>
            </div>
          </form>

          <form aria-label="创建工作流运行" onSubmit={createRun} style={cardStyle}>
            <p className="dashboard-kicker">运行</p>
            <h2 style={{ margin: "0 0 16px", fontSize: 21 }}>从模板创建运行</h2>
            <div style={{ display: "grid", gap: 12 }}>
              <label style={fieldStyle}>
                选择模板
                <select name="templateId" required disabled={templates.length === 0} style={inputStyle}>
                  {templates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label style={fieldStyle}>
                文章标题
                <input name="title" required maxLength={160} style={inputStyle} />
              </label>
              <label style={fieldStyle}>
                选题说明
                <textarea name="topic" maxLength={2000} rows={3} style={inputStyle} />
              </label>
              <label style={fieldStyle}>
                栏目名称
                <input name="columnName" maxLength={80} style={inputStyle} />
              </label>
              <label style={fieldStyle}>
                来源链接
                <input name="sourceUrl" maxLength={2048} style={inputStyle} />
              </label>
              <label style={fieldStyle}>
                备注
                <textarea name="notes" maxLength={4000} rows={2} style={inputStyle} />
              </label>
              <button
                style={buttonStyle}
                disabled={pending?.kind === "run" || templates.length === 0}
                type="submit"
              >
                {pending?.kind === "run" ? "正在创建运行…" : "创建运行"}
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="templates-title" style={cardStyle}>
          <h2 id="templates-title" style={{ margin: "0 0 14px", fontSize: 21 }}>
            模板列表
          </h2>
          {templates.length === 0 ? (
            <p style={{ margin: 0, color: "var(--muted)" }}>还没有模板。先创建一个手动流程模板。</p>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {templates.map((item) => (
                <article
                  key={item.id}
                  style={{
                    padding: 14,
                    border: "1px solid var(--line)",
                    borderRadius: 14,
                    background: "#fffaf4",
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: 18 }}>{item.name}</h3>
                  <p style={{ margin: "6px 0 0", color: "var(--muted)", lineHeight: 1.6 }}>
                    {item.description || "无描述"}
                  </p>
                  <p style={{ margin: "10px 0 0", color: "var(--muted)", fontSize: 13 }}>
                    {item.steps.length} 个步骤 · {item.automationMode === "manual" ? "手动" : item.automationMode} · {item.publishMethod}
                  </p>
                  <p style={{ margin: "6px 0 0", color: "var(--muted)", fontSize: 13 }}>
                    {getGzhDesignTheme(item.defaultTheme)?.name ?? item.defaultTheme} · {item.defaultColor}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>

        <RunsBoard runs={runs} groupedRuns={groupedRuns} pending={pending} onTransition={transitionRun} onPublish={publishRun} />
      </div>
    </section>
  );
}

function RunsBoard({
  runs,
  groupedRuns,
  pending,
  onTransition,
  onPublish,
}: {
  runs: WorkflowRunWithSteps[];
  groupedRuns: { status: WorkflowRunStatus; runs: WorkflowRunWithSteps[] }[];
  pending: PendingAction;
  onTransition(runId: string, action: WorkflowTransitionAction): void;
  onPublish(runId: string): void;
}) {
  return (
    <section aria-labelledby="runs-title" style={cardStyle}>
      <h2 id="runs-title" style={{ margin: "0 0 14px", fontSize: 21 }}>
        运行看板
      </h2>
      {runs.length === 0 ? (
        <p style={{ margin: 0, color: "var(--muted)" }}>还没有运行。确认预览后会进入待发布列表。</p>
      ) : (
        <div style={{ display: "grid", gap: 18 }}>
          {groupedRuns.map((group) => (
            <section key={group.status} aria-label={runStatusLabels[group.status]}>
              <h3 style={{ margin: "0 0 10px", fontSize: 17 }}>
                {runStatusLabels[group.status]} · {group.runs.length}
              </h3>
              <div style={{ display: "grid", gap: 12 }}>
                {group.runs.map((item) => (
                  <RunCard
                    key={item.id}
                    run={item}
                    isPending={(pending?.kind === "transition" || pending?.kind === "publish") && pending.runId === item.id}
                    pendingAction={pending?.kind === "transition" && pending.runId === item.id ? pending.action : null}
                    isPublishing={pending?.kind === "publish" && pending.runId === item.id}
                    onTransition={onTransition}
                    onPublish={onPublish}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function SummaryCard({ value, detail }: { value: string; detail: string }) {
  return (
    <div style={cardStyle}>
      <strong style={{ display: "block", fontSize: 23 }}>{value}</strong>
      <span style={{ display: "block", marginTop: 6, color: "var(--muted)", lineHeight: 1.5 }}>
        {detail}
      </span>
    </div>
  );
}

function RunCard({
  run,
  isPending,
  pendingAction,
  isPublishing,
  onTransition,
  onPublish,
}: {
  run: WorkflowRunWithSteps;
  isPending: boolean;
  pendingAction: WorkflowTransitionAction | null;
  isPublishing: boolean;
  onTransition(runId: string, action: WorkflowTransitionAction): void;
  onPublish(runId: string): void;
}) {
  const completedSteps = run.steps.filter((step) => step.status === "completed").length;
  const actions = availableActions(run);
  const step = currentStep(run);
  const canPublish =
    run.status === "ready_to_publish" &&
    step?.stepKey === "publish" &&
    step.status === "running" &&
    step.executorType === "wechat_publish";

  return (
    <article
      data-testid={`workflow-run-${run.id}`}
      style={{
        padding: 16,
        border: "1px solid var(--line)",
        borderRadius: 16,
        background: "#fffaf4",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
        <div>
          <h4 style={{ margin: 0, fontSize: 18 }}>{run.title}</h4>
          <p style={{ margin: "6px 0 0", color: "var(--muted)", lineHeight: 1.5 }}>
            <span>{run.templateName}</span>
            {run.columnName ? <span> · {run.columnName}</span> : null}
          </p>
        </div>
        <strong style={{ color: run.status === "blocked" ? "#a84224" : "#55724b" }}>
          {runStatusLabels[run.status]}
        </strong>
      </div>

      <p style={{ margin: "12px 0", color: "var(--muted)", fontWeight: 700 }}>
        {`${completedSteps} / ${run.steps.length} 步完成`}
      </p>

      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
        {run.steps.map((step) => (
          <li
            key={step.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              color: step.stepKey === run.currentStepKey ? "var(--ink)" : "var(--muted)",
              fontWeight: step.stepKey === run.currentStepKey ? 800 : 600,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 10,
                height: 10,
                borderRadius: 99,
                background:
                  step.status === "completed"
                    ? "#6d8b5f"
                    : step.status === "running"
                      ? "var(--accent)"
                      : step.status === "blocked"
                        ? "#a84224"
                        : "#dac7b2",
              }}
            />
            <span>{`${step.name} · ${stepStatusLabels[step.status]}`}</span>
          </li>
        ))}
      </ol>

      {actions.length > 0 || canPublish ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          {canPublish ? (
            <button
              type="button"
              style={buttonStyle}
              disabled={isPending}
              onClick={() => onPublish(run.id)}
            >
              {isPublishing ? "正在发布…" : "一键发布"}
            </button>
          ) : null}
          {actions.map((action) => (
            <button
              key={action}
              type="button"
              style={action === "cancel" ? subtleButtonStyle : buttonStyle}
              disabled={isPending}
              onClick={() => onTransition(run.id, action)}
            >
              {isPending && pendingAction === action ? "处理中…" : actionLabel(action)}
            </button>
          ))}
        </div>
      ) : null}
    </article>
  );
}
