"use client";

import { useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { defaultGzhDesignTheme, getGzhDesignTheme, gzhDesignThemes } from "@/modules/design-themes/catalog";
import type {
  WorkflowRunStatus,
  WorkflowRunWithSteps,
  WorkflowStepStatus,
  WorkflowTemplate,
  WorkflowTransitionAction,
} from "@/modules/workflows/schema";

export type WorkflowsWorkspaceProps = {
  initialTemplates: WorkflowTemplate[];
  initialRuns: WorkflowRunWithSteps[];
};

type ApiTemplateResponse = { template?: WorkflowTemplate; error?: string };
type ApiRunResponse = { run?: WorkflowRunWithSteps; error?: string };

type PendingAction =
  | { kind: "template" }
  | { kind: "run" }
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
    actions.push("complete_current_step", "block");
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

export function WorkflowsWorkspace({
  initialTemplates,
  initialRuns,
}: WorkflowsWorkspaceProps) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [runs, setRuns] = useState(initialRuns);
  const [pending, setPending] = useState<PendingAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedDesignThemeId, setSelectedDesignThemeId] = useState(defaultGzhDesignTheme.id);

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
      setRuns((current) => current.map((run) => (run.id === runId ? body.run! : run)));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法更新工作流运行");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="dashboard" aria-labelledby="workflows-title">
      <p className="dashboard-kicker">工作流</p>
      <h1 className="dashboard-title" id="workflows-title">
        工作流工作台
      </h1>
      <p className="dashboard-intro">
        用本机持久化的手动流程跟踪公众号文章从选题、写作、审核到发布草稿的状态。
      </p>

      <style>{`
        .workflows-workspace button:hover:not(:disabled) { background: #f9dfd0; }
        .workflows-workspace button:disabled { cursor: wait; opacity: .58; }
        .workflows-workspace :is(input, textarea, select, button):focus-visible {
          outline: 3px solid rgba(238, 114, 70, .28);
          outline-offset: 2px;
        }
      `}</style>

      <div className="workflows-workspace" style={{ display: "grid", gap: 22 }}>
        {error ? (
          <div
            role="alert"
            style={{
              padding: "12px 14px",
              border: "1px solid #e7b7a4",
              borderRadius: 12,
              background: "#fff1e8",
              color: "#a84224",
              fontWeight: 700,
            }}
          >
            {error}
          </div>
        ) : null}

        <section
          aria-label="工作流摘要"
          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 14 }}
        >
          <SummaryCard value={`${templates.length} 个模板`} detail="可用于创建文章运行" />
          <SummaryCard value={`${activeRuns} 个进行中`} detail="草稿、执行中、审核或待发布" />
          <SummaryCard value={`${blockedRuns} 个阻塞`} detail="需要人工恢复后继续" />
          <SummaryCard value={`${readyRuns} 个待发布`} detail="已进入发布准备状态" />
        </section>

        <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 18 }}>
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

        <section aria-labelledby="runs-title" style={cardStyle}>
          <h2 id="runs-title" style={{ margin: "0 0 14px", fontSize: 21 }}>
            运行看板
          </h2>
          {runs.length === 0 ? (
            <p style={{ margin: 0, color: "var(--muted)" }}>还没有运行。选择模板创建第一篇文章流程。</p>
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
                        isPending={pending?.kind === "transition" && pending.runId === item.id}
                        pendingAction={pending?.kind === "transition" && pending.runId === item.id ? pending.action : null}
                        onTransition={transitionRun}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>
      </div>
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
  onTransition,
}: {
  run: WorkflowRunWithSteps;
  isPending: boolean;
  pendingAction: WorkflowTransitionAction | null;
  onTransition(runId: string, action: WorkflowTransitionAction): void;
}) {
  const completedSteps = run.steps.filter((step) => step.status === "completed").length;
  const actions = availableActions(run);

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

      {actions.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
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
