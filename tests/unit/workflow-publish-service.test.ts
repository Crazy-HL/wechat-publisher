import { describe, expect, it, vi } from "vitest";
import { createTestDatabase } from "../helpers/database";
import { createWorkflowRepository } from "@/modules/workflows/repository";
import {
  createBaoyuWechatPublisher,
  createWorkflowPublishService,
  WorkflowPublishError,
  type WeChatPublisher,
} from "@/modules/workflows/publishing";
import type { ArticleDraft } from "@/modules/workflows/drafts";
import type { WorkflowRunWithSteps, WorkflowStepDefinition } from "@/modules/workflows/schema";

const publishSteps = [
  { key: "topic", name: "选题", type: "topic", executorType: "manual" },
  { key: "writing", name: "AI 写作", type: "writing", executorType: "ai_text" },
  { key: "review", name: "人工审核", type: "review", executorType: "manual" },
  { key: "publish", name: "发布草稿", type: "publish", executorType: "wechat_publish" },
] satisfies WorkflowStepDefinition[];

const draft: ArticleDraft = {
  title: "AI 自动发布流程复盘",
  subtitle: "从品牌档案到一键发布",
  summary: "介绍公众号自动发布工作流的落地方式。",
  columnName: "产品笔记",
  topic: "公众号自动发布",
  angle: "产品实践",
  articleMarkdown: "# AI 自动发布流程复盘\n\n正文内容。",
  articleHtml: "<article><h1>AI 自动发布流程复盘</h1><p>正文内容。</p></article>",
  coverPrompt: "温暖的自动化工作台",
  coverPath: "",
  coverUrl: "",
  themeId: "moyu-green",
  themeName: "摸鱼绿",
  themeReason: "适合工具教程",
  tags: ["AI 工作流", "公众号"],
  publishNote: "建议上午发布",
};

function outputOf(run: WorkflowRunWithSteps, key: string) {
  return JSON.parse(run.steps.find((step) => step.stepKey === key)?.outputJson ?? "{}");
}

describe("workflow publish service", () => {
  async function createReadyRun(overrides: Partial<WorkflowRunWithSteps> = {}) {
    const { database, cleanup } = createTestDatabase();
    const repository = createWorkflowRepository(database);
    const template = await repository.createTemplate({
      name: "公众号自动发布流程",
      description: "测试发布流程",
      status: "active",
      automationMode: "assisted",
      publishMethod: "api",
      defaultAuthor: "甲木编辑部",
      defaultTheme: "moyu-green",
      defaultColor: "#059669",
      steps: publishSteps,
    });
    const run = await repository.createRunWithSteps(
      {
        templateId: template.id,
        title: draft.title,
        topic: draft.topic,
        columnName: draft.columnName,
        status: overrides.status ?? "ready_to_publish",
        currentStepKey: overrides.currentStepKey ?? "publish",
        scheduledPublishAt: null,
        sourceUrl: "https://example.com/original",
        articlePath: "",
        coverPath: "",
        notes: overrides.notes ?? JSON.stringify({ draft }),
      },
      publishSteps.map((step, index) => ({
        runId: "",
        stepKey: step.key,
        name: step.name,
        type: step.type,
        executorType: step.executorType,
        status: step.key === "publish" ? "running" : "completed",
        orderIndex: index,
        startedAt: new Date("2026-07-16T08:00:00.000Z"),
        completedAt: step.key === "publish" ? null : new Date("2026-07-16T08:00:00.000Z"),
        errorMessage: "",
        notes: "",
        outputJson: "{}",
      })),
    );
    return { database, cleanup, run };
  }


  async function linkTopicPlanItemToRun(
    repository: ReturnType<typeof createWorkflowRepository>,
    run: WorkflowRunWithSteps,
  ) {
    const plan = await repository.createTopicPlan({
      brandProfileId: "brand-1",
      title: "七天发布计划",
      days: 1,
      status: "active",
      instruction: "测试发布状态联动",
      items: [
        {
          dayIndex: 1,
          topicTitle: draft.title,
          logic: "先完成发布闭环",
          columnName: draft.columnName,
          angle: draft.angle,
          readerValue: "看到发布状态",
        },
      ],
    });
    return repository.updateTopicPlanItemDraft(plan.items[0]!.id, {
      draftJson: JSON.stringify(draft),
      articleHtml: draft.articleHtml,
      coverPath: run.coverPath,
      coverUrl: run.coverPath,
      status: "ready_to_publish",
      workflowRunId: run.id,
    });
  }

  it("publishes a ready-to-publish run and marks the publish step completed", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const publisher: WeChatPublisher = {
      publish: vi.fn().mockResolvedValue({
        success: true,
        method: "api",
        mediaId: "MEDIA_ID_123",
        url: "https://mp.weixin.qq.com/s/example",
      }),
    };

    try {
      const service = createWorkflowPublishService(database, publisher);
      const updated = await service.publishRun(run.id);

      expect(publisher.publish).toHaveBeenCalledWith({
        title: draft.title,
        author: "甲木编辑部",
        digest: draft.summary,
        markdown: draft.articleMarkdown,
        html: draft.articleHtml,
        sourceUrl: "https://example.com/original",
        coverPath: "",
        coverPrompt: draft.coverPrompt,
        theme: "moyu-green",
        color: "#059669",
        tags: draft.tags,
        method: "api",
      });
      expect(updated.status).toBe("published");
      const publishStep = updated.steps.find((step) => step.stepKey === "publish");
      expect(publishStep?.status).toBe("completed");
      expect(publishStep?.completedAt).toBeInstanceOf(Date);
      expect(outputOf(updated, "publish")).toMatchObject({
        success: true,
        method: "api",
        mediaId: "MEDIA_ID_123",
      });
    } finally {
      cleanup();
    }
  });

  it("can override an existing API run to browser publishing from current settings", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const publisher: WeChatPublisher = {
      publish: vi.fn().mockResolvedValue({ success: true, method: "browser" }),
    };

    try {
      const service = createWorkflowPublishService(database, publisher, { publishMethod: "browser" });
      await service.publishRun(run.id);

      expect(publisher.publish).toHaveBeenCalledWith(
        expect.objectContaining({ method: "browser" }),
      );
    } finally {
      cleanup();
    }
  });

  it("marks the linked topic plan item as published after publishing", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const repository = createWorkflowRepository(database);
    const linkedItem = await linkTopicPlanItemToRun(repository, run);
    const publisher: WeChatPublisher = {
      publish: vi.fn().mockResolvedValue({ success: true, method: "api", mediaId: "MEDIA_ID_123" }),
    };

    try {
      const service = createWorkflowPublishService(database, publisher);
      await service.publishRun(run.id);

      await expect(repository.getTopicPlanItem(linkedItem.id)).resolves.toMatchObject({
        status: "published",
        workflowRunId: run.id,
      });
    } finally {
      cleanup();
    }
  });

  it("marks the linked topic plan item as publish_failed when publishing fails", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const repository = createWorkflowRepository(database);
    const linkedItem = await linkTopicPlanItemToRun(repository, run);
    const publisher: WeChatPublisher = {
      publish: vi.fn().mockRejectedValue(new Error("WeChat draft add failed")),
    };

    try {
      const service = createWorkflowPublishService(database, publisher);
      await expect(service.publishRun(run.id)).rejects.toBeInstanceOf(WorkflowPublishError);

      await expect(repository.getTopicPlanItem(linkedItem.id)).resolves.toMatchObject({
        status: "publish_failed",
        workflowRunId: run.id,
      });
    } finally {
      cleanup();
    }
  });

  it("marks the linked topic plan item as scheduled when saving a schedule for an existing run", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const repository = createWorkflowRepository(database);
    const linkedItem = await linkTopicPlanItemToRun(repository, run);

    try {
      const service = createWorkflowPublishService(database, { publish: vi.fn() });
      const scheduledAt = new Date("2026-07-20T09:30:00.000Z").getTime();
      const scheduledRun = await service.scheduleRun(run.id, scheduledAt);

      expect(scheduledRun.scheduledPublishAt).toEqual(new Date(scheduledAt));
      await expect(repository.getTopicPlanItem(linkedItem.id)).resolves.toMatchObject({
        status: "scheduled",
        workflowRunId: run.id,
      });
    } finally {
      cleanup();
    }
  });

  it("rejects runs that are not waiting on a WeChat publish step", async () => {
    const { database, cleanup, run } = await createReadyRun({ status: "running", currentStepKey: "writing" });
    const publisher: WeChatPublisher = { publish: vi.fn() };

    try {
      const service = createWorkflowPublishService(database, publisher);
      await expect(service.publishRun(run.id)).rejects.toThrow("Workflow run is not ready to publish");
      expect(publisher.publish).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("records a failed publish step when the real publisher fails", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const publisher: WeChatPublisher = {
      publish: vi.fn().mockRejectedValue(new Error("Access token error 40164: invalid ip")),
    };

    try {
      const service = createWorkflowPublishService(database, publisher);
      let caught: unknown;
      try {
        await service.publishRun(run.id);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(WorkflowPublishError);
      const failedRun = (caught as WorkflowPublishError).run;
      expect(failedRun?.status).toBe("failed");
      const publishStep = failedRun?.steps.find((step) => step.stepKey === "publish");
      expect(publishStep?.status).toBe("failed");
      expect(publishStep?.errorMessage).toBe("Access token error 40164: invalid ip");
    } finally {
      cleanup();
    }
  });

  it("turns missing WeChat API credentials into a settings-focused failure message", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const publisher: WeChatPublisher = {
      publish: vi.fn().mockRejectedValue(new Error("Missing WECHAT_APP_ID or WECHAT_APP_SECRET. Set via EXTEND.md account config, environment variables, or .baoyu-skills/.env file.")),
    };

    try {
      const service = createWorkflowPublishService(database, publisher);
      let caught: unknown;
      try {
        await service.publishRun(run.id);
      } catch (error) {
        caught = error;
      }
      const failedRun = (caught as WorkflowPublishError).run;
      expect(failedRun?.steps.find((step) => step.stepKey === "publish")?.errorMessage).toBe(
        "当前使用 API 发布，但缺少微信公众号 API 凭证。请到设置页的“公众号发布配置”切换为“浏览器发布（无需 AppID/AppSecret）”，或填写 App ID 和 App Secret / 设置 WECHAT_APP_ID、WECHAT_APP_SECRET。",
      );
    } finally {
      cleanup();
    }
  });

  it("records failed status when draft notes cannot be prepared for publishing", async () => {
    const { database, cleanup, run } = await createReadyRun({ notes: "not-json" });
    const publisher: WeChatPublisher = { publish: vi.fn() };

    try {
      const service = createWorkflowPublishService(database, publisher);
      let caught: unknown;
      try {
        await service.publishRun(run.id);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(WorkflowPublishError);
      const failedRun = (caught as WorkflowPublishError).run;
      expect(failedRun?.status).toBe("failed");
      expect(failedRun?.steps.find((step) => step.stepKey === "publish")?.status).toBe("failed");
      expect(failedRun?.steps.find((step) => step.stepKey === "publish")?.errorMessage).toBe(
        "Workflow run does not contain a valid article draft",
      );
      expect(publisher.publish).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("claims a ready run before publishing so concurrent publish requests do not duplicate drafts", async () => {
    const { database, cleanup, run } = await createReadyRun();
    let releasePublisher!: () => void;
    const publisherStarted = new Promise<void>((resolve) => {
      releasePublisher = resolve;
    });
    const publisher: WeChatPublisher = {
      publish: vi.fn().mockImplementation(async () => {
        await publisherStarted;
        return { success: true, method: "api", mediaId: "MEDIA_ID_ONCE" };
      }),
    };

    try {
      const service = createWorkflowPublishService(database, publisher);
      const first = service.publishRun(run.id);
      const second = service.publishRun(run.id);
      releasePublisher();
      const results = await Promise.allSettled([first, second]);

      expect(publisher.publish).toHaveBeenCalledTimes(1);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("redacts access_token values from stored publish errors", async () => {
    const { database, cleanup, run } = await createReadyRun();
    const publisher: WeChatPublisher = {
      publish: vi
        .fn()
        .mockRejectedValue(new Error("request failed https://api.weixin.qq.com/cgi-bin/draft/add?access_token=SECRET_TOKEN")),
    };

    try {
      const service = createWorkflowPublishService(database, publisher);
      let caught: unknown;
      try {
        await service.publishRun(run.id);
      } catch (error) {
        caught = error;
      }
      const failedRun = (caught as WorkflowPublishError).run;
      expect(failedRun?.steps.find((step) => step.stepKey === "publish")?.errorMessage).toContain(
        "access_token=[REDACTED]",
      );
      expect(failedRun?.steps.find((step) => step.stepKey === "publish")?.errorMessage).not.toContain("SECRET_TOKEN");
    } finally {
      cleanup();
    }
  });

  it("passes configured WeChat API credentials to the baoyu command environment", async () => {
    const calls: Array<{ command: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv }> = [];
    const publisher = createBaoyuWechatPublisher(
      async (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => {
        calls.push({ command, args, cwd, env });
        return { stdout: JSON.stringify({ success: true, media_id: "MEDIA_WITH_ENV" }), stderr: "" };
      },
      { WECHAT_APP_ID: "wx-local-app", WECHAT_APP_SECRET: "local-secret" },
    );

    const result = await publisher.publish({
      title: draft.title,
      author: "甲木编辑部",
      digest: draft.summary,
      markdown: draft.articleMarkdown,
      html: draft.articleHtml,
      sourceUrl: "https://example.com/original",
      coverPath: "/tmp/cover.png",
      coverPrompt: draft.coverPrompt,
      theme: draft.themeId,
      color: "#059669",
      tags: draft.tags,
      method: "api",
    });

    expect(result.mediaId).toBe("MEDIA_WITH_ENV");
    expect(calls[0]?.env).toMatchObject({
      WECHAT_APP_ID: "wx-local-app",
      WECHAT_APP_SECRET: "local-secret",
    });
  });

  it.each([
    ["api", "wechat-api.ts", []],
    ["remote-api", "wechat-api.ts", ["--remote"]],
    ["browser", "wechat-article.ts", ["--submit"]],
  ] as const)("uses the baoyu %s command line", async (method, scriptName, expectedFlags) => {
    const calls: Array<{ command: string; args: string[]; cwd: string }> = [];
    const publisher = createBaoyuWechatPublisher(async (command, args, cwd) => {
      calls.push({ command, args, cwd });
      return {
        stdout:
          method === "browser"
            ? ""
            : JSON.stringify({ success: true, media_id: "MEDIA_FROM_STDOUT", method }),
        stderr: "",
      };
    });

    const result = await publisher.publish({
      title: draft.title,
      author: "甲木编辑部",
      digest: draft.summary,
      markdown: draft.articleMarkdown,
      html: draft.articleHtml,
      sourceUrl: "https://example.com/original",
      coverPath: "/tmp/cover.png",
      coverPrompt: draft.coverPrompt,
      theme: draft.themeId,
      color: "#059669",
      tags: draft.tags,
      method,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe("npx");
    expect(calls[0]!.args).toContain("-y");
    expect(calls[0]!.args).toContain("bun");
    expect(calls[0]!.args.some((arg) => arg.endsWith(scriptName))).toBe(true);
    for (const flag of expectedFlags) {
      expect(calls[0]!.args).toContain(flag);
    }
    if (method !== "browser") {
      expect(calls[0]!.args).toContain("--source-url");
      expect(calls[0]!.args).toContain("--cover");
      expect(result.mediaId).toBe("MEDIA_FROM_STDOUT");
    } else {
      expect(calls[0]!.args).not.toContain("--source-url");
      expect(result.method).toBe("browser");
    }
  });
});
