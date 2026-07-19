import { describe, expect, it, vi } from "vitest";
import { createTestDatabase } from "../helpers/database";
import { createWorkflowRepository } from "@/modules/workflows/repository";
import { createWorkflowService } from "@/modules/workflows/service";
import { defaultWorkflowSteps } from "@/modules/workflows/schema";

describe("workflow repository", () => {
  it("creates workflow tables during migration", async () => {
    const { sqlite, cleanup } = createTestDatabase();
    try {
      const tables = sqlite
        .prepare("select name from sqlite_master where type = 'table' and name like 'workflow_%' order by name")
        .all() as Array<{ name: string }>;

      expect(tables.map((table) => table.name)).toEqual([
        "workflow_run_steps",
        "workflow_runs",
        "workflow_templates",
        "workflow_topic_plan_items",
        "workflow_topic_plans",
      ]);
    } finally {
      cleanup();
    }
  });


  it("persists topic plans with item draft snapshots", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const repository = createWorkflowRepository(database);
      const plan = await repository.createTopicPlan({
        brandProfileId: "brand-1",
        title: "跨境电商 IP 风险 7 天计划",
        days: 7,
        status: "active",
        instruction: "",
        items: [
          {
            dayIndex: 1,
            topicTitle: "为什么新品上架前要做 IP 风险预检",
            logic: "系列开篇，建立风险认知。",
            columnName: "合规预检",
            angle: "从上架失败和申诉成本切入",
            readerValue: "知道为什么要提前排查。",
          },
          {
            dayIndex: 2,
            topicTitle: "商标风险应该怎么查",
            logic: "承接 Day 1，进入商标风险。",
            columnName: "商标合规",
            angle: "基础排查清单",
            readerValue: "掌握商标检索步骤。",
          },
        ],
      });

      const updatedItem = await repository.updateTopicPlanItemDraft(plan.items[1]!.id, {
        draftJson: JSON.stringify({ title: "商标风险应该怎么查", articleMarkdown: "# 商标风险应该怎么查" }),
        articleHtml: "<h1>商标风险应该怎么查</h1>",
        coverPath: "/api/workflows/covers/day-2.png",
        coverUrl: "/api/workflows/covers/day-2.png",
        status: "drafted",
      });
      const active = await repository.getActiveTopicPlanWithItems();

      expect(plan.items).toHaveLength(2);
      expect(updatedItem.status).toBe("drafted");
      expect(active?.id).toBe(plan.id);
      expect(active?.items[1]).toMatchObject({
        id: plan.items[1]!.id,
        status: "drafted",
        draftJson: expect.stringContaining("商标风险应该怎么查"),
        coverPath: "/api/workflows/covers/day-2.png",
      });
    } finally {
      cleanup();
    }
  });

  it("persists templates and run step snapshots", async () => {    const { database, cleanup } = createTestDatabase();
    try {
      const repository = createWorkflowRepository(database);
      const template = await repository.createTemplate({
        name: "日更文章流程",
        description: "每天创建一篇公众号文章",
        status: "active",
        automationMode: "manual",
        publishMethod: "api",
        defaultAuthor: "编辑部",
        defaultTheme: "default",
        defaultColor: "#ee7246",
        steps: defaultWorkflowSteps,
      });

      const run = await repository.createRunWithSteps(
        {
          templateId: template.id,
          title: "AI 工作流复盘",
          topic: "介绍自动发布流程",
          columnName: "产品笔记",
          status: "draft",
          currentStepKey: defaultWorkflowSteps[0]!.key,
          scheduledPublishAt: null,
          sourceUrl: "",
          articlePath: "",
          coverPath: "",
          notes: "第一篇测试文章",
        },
        defaultWorkflowSteps.map((step, index) => ({
          runId: "",
          stepKey: step.key,
          name: step.name,
          type: step.type,
          executorType: step.executorType,
          status: "pending",
          orderIndex: index,
          startedAt: null,
          completedAt: null,
          errorMessage: "",
          notes: "",
          outputJson: "{}",
        })),
      );

      expect(template.steps).toEqual(defaultWorkflowSteps);
      expect(run.steps.map((step) => step.stepKey)).toEqual([
        "topic",
        "writing",
        "image",
        "review",
        "publish",
      ]);
      expect(run.steps.every((step) => step.runId === run.id)).toBe(true);
      expect(await repository.listTemplates()).toHaveLength(1);
      expect(await repository.listRunsWithSteps()).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it("rejects cross-run step updates and rolls back the run update", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const repository = createWorkflowRepository(database);
      const template = await repository.createTemplate({
        name: "日更文章流程",
        description: "每天创建一篇公众号文章",
        status: "active",
        automationMode: "manual",
        publishMethod: "api",
        defaultAuthor: "编辑部",
        defaultTheme: "default",
        defaultColor: "#ee7246",
        steps: defaultWorkflowSteps,
      });
      const makeSteps = () =>
        defaultWorkflowSteps.map((step, index) => ({
          runId: "",
          stepKey: step.key,
          name: step.name,
          type: step.type,
          executorType: step.executorType,
          status: "pending" as const,
          orderIndex: index,
          startedAt: null,
          completedAt: null,
          errorMessage: "",
          notes: "",
          outputJson: "{}",
        }));
      const firstRun = await repository.createRunWithSteps(
        {
          templateId: template.id,
          title: "第一篇",
          topic: "第一篇主题",
          columnName: "产品笔记",
          status: "draft",
          currentStepKey: defaultWorkflowSteps[0]!.key,
          scheduledPublishAt: null,
          sourceUrl: "",
          articlePath: "",
          coverPath: "",
          notes: "",
        },
        makeSteps(),
      );
      const secondRun = await repository.createRunWithSteps(
        {
          templateId: template.id,
          title: "第二篇",
          topic: "第二篇主题",
          columnName: "产品笔记",
          status: "draft",
          currentStepKey: defaultWorkflowSteps[0]!.key,
          scheduledPublishAt: null,
          sourceUrl: "",
          articlePath: "",
          coverPath: "",
          notes: "",
        },
        makeSteps(),
      );

      await expect(
        repository.updateRunAndSteps(
          {
            ...firstRun,
            title: "不应保存的标题",
            updatedAt: new Date(firstRun.updatedAt.getTime() + 1_000),
          },
          [
            {
              ...secondRun.steps[0]!,
              runId: firstRun.id,
              stepKey: "foreign-topic",
              notes: "不应移动到第一篇",
              updatedAt: new Date(secondRun.steps[0]!.updatedAt.getTime() + 1_000),
            },
          ],
        ),
      ).rejects.toThrow(/workflow run step/i);

      const reloadedFirstRun = await repository.getRunWithSteps(firstRun.id);
      const reloadedSecondRun = await repository.getRunWithSteps(secondRun.id);
      expect(reloadedFirstRun?.title).toBe("第一篇");
      expect(reloadedFirstRun?.steps).toHaveLength(defaultWorkflowSteps.length);
      expect(reloadedFirstRun?.steps.every((step) => step.runId === firstRun.id)).toBe(true);
      expect(reloadedSecondRun?.steps[0]?.runId).toBe(secondRun.id);
      expect(reloadedSecondRun?.steps[0]?.notes).toBe("");
    } finally {
      cleanup();
    }
  });

  it("rejects stale step updates and rolls back the run update", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const repository = createWorkflowRepository(database);
      const template = await repository.createTemplate({
        name: "日更文章流程",
        description: "每天创建一篇公众号文章",
        status: "active",
        automationMode: "manual",
        publishMethod: "api",
        defaultAuthor: "编辑部",
        defaultTheme: "default",
        defaultColor: "#ee7246",
        steps: defaultWorkflowSteps,
      });
      const run = await repository.createRunWithSteps(
        {
          templateId: template.id,
          title: "原始标题",
          topic: "主题",
          columnName: "产品笔记",
          status: "draft",
          currentStepKey: defaultWorkflowSteps[0]!.key,
          scheduledPublishAt: null,
          sourceUrl: "",
          articlePath: "",
          coverPath: "",
          notes: "",
        },
        defaultWorkflowSteps.map((step, index) => ({
          runId: "",
          stepKey: step.key,
          name: step.name,
          type: step.type,
          executorType: step.executorType,
          status: "pending" as const,
          orderIndex: index,
          startedAt: null,
          completedAt: null,
          errorMessage: "",
          notes: "",
          outputJson: "{}",
        })),
      );

      await expect(
        repository.updateRunAndSteps(
          {
            ...run,
            title: "不应保存的标题",
            updatedAt: new Date(run.updatedAt.getTime() + 1_000),
          },
          [
            {
              ...run.steps[0]!,
              id: "stale-step-id",
              notes: "不应保存的步骤备注",
              updatedAt: new Date(run.steps[0]!.updatedAt.getTime() + 1_000),
            },
          ],
        ),
      ).rejects.toThrow(/workflow run step/i);

      const reloadedRun = await repository.getRunWithSteps(run.id);
      expect(reloadedRun?.title).toBe("原始标题");
      expect(reloadedRun?.steps[0]?.id).toBe(run.steps[0]!.id);
      expect(reloadedRun?.steps[0]?.notes).toBe("");
    } finally {
      cleanup();
    }
  });
});

describe("workflow service", () => {
  it("auto-creates built-in skill workflow templates on first list", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);

      const firstList = await service.list();
      const secondList = await service.list();

      expect(firstList.runs).toEqual([]);
      expect(firstList.templates.map((template) => template.name)).toEqual([
        "公众号自动发布流程",
        "公众号浏览器发布流程",
        "公众号远程 API 发布流程",
        "公众号贴图发布流程",
      ]);
      expect(firstList.templates[0]).toMatchObject({
        description: "从选题、写作、配图、审核到发布草稿的默认流程",
        status: "active",
        automationMode: "assisted",
        publishMethod: "api",
        defaultAuthor: "",
        defaultTheme: "moyu-green",
        defaultColor: "#059669",
      });
      expect(firstList.templates[0]?.steps.map((step) => step.executorType)).toEqual([
        "manual",
        "ai_text",
        "ai_image",
        "manual",
        "wechat_publish",
      ]);
      expect(secondList.templates.map((template) => template.id)).toEqual(
        firstList.templates.map((template) => template.id),
      );
    } finally {
      cleanup();
    }
  });

  it("adds missing built-in skill templates even when user templates already exist", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const custom = await service.createTemplate({ name: "我的手动流程" });

      const listed = await service.list();
      const listedAgain = await service.list();

      expect(listed.templates.map((template) => template.name)).toEqual([
        "我的手动流程",
        "公众号自动发布流程",
        "公众号浏览器发布流程",
        "公众号远程 API 发布流程",
        "公众号贴图发布流程",
      ]);
      expect(listed.templates[0]?.id).toBe(custom.id);
      expect(listedAgain.templates.map((template) => template.id)).toEqual(
        listed.templates.map((template) => template.id),
      );
    } finally {
      cleanup();
    }
  });

  it("creates templates with default steps and parsed defaults", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "日更流程" });

      expect(template.description).toBe("");
      expect(template.status).toBe("active");
      expect(template.automationMode).toBe("manual");
      expect(template.publishMethod).toBe("api");
      expect(template.defaultTheme).toBe("default");
      expect(template.defaultColor).toBe("#ee7246");
      expect(template.steps.map((step) => step.key)).toEqual([
        "topic",
        "writing",
        "image",
        "review",
        "publish",
      ]);
    } finally {
      cleanup();
    }
  });

  it("creates a draft run from a template step snapshot", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "深度长文" });
      await service.updateTemplate(template.id, { name: "深度长文 v2" });

      const run = await service.createRun({
        templateId: template.id,
        title: "自动化发布系统设计",
        topic: "从人工看板开始演进",
        columnName: "产品架构",
      });

      expect(run.status).toBe("draft");
      expect(run.currentStepKey).toBe("topic");
      expect(run.templateName).toBe("深度长文 v2");
      expect(run.steps).toHaveLength(5);
      expect(run.steps.every((step) => step.status === "pending")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("lists created templates and runs in repository order", async () => {
    const { database, cleanup } = createTestDatabase();
    vi.useFakeTimers();
    try {
      const service = createWorkflowService(database);
      vi.setSystemTime(new Date("2026-07-16T00:00:00.000Z"));
      const firstTemplate = await service.createTemplate({ name: "早报流程" });
      vi.setSystemTime(new Date("2026-07-16T00:00:01.000Z"));
      const secondTemplate = await service.createTemplate({ name: "周报流程" });
      vi.setSystemTime(new Date("2026-07-16T00:00:02.000Z"));
      const firstRun = await service.createRun({
        templateId: firstTemplate.id,
        title: "AI 早报",
      });
      vi.setSystemTime(new Date("2026-07-16T00:00:03.000Z"));
      const secondRun = await service.createRun({
        templateId: secondTemplate.id,
        title: "产品周报",
      });

      const { templates, runs } = await service.list();

      expect(templates.map((template) => template.id).slice(0, 2)).toEqual([
        firstTemplate.id,
        secondTemplate.id,
      ]);
      expect(templates.map((template) => template.name)).toEqual([
        "早报流程",
        "周报流程",
        "公众号自动发布流程",
        "公众号浏览器发布流程",
        "公众号远程 API 发布流程",
        "公众号贴图发布流程",
      ]);
      expect(runs.map((run) => run.id)).toEqual([secondRun.id, firstRun.id]);
      expect(runs.map((run) => run.title)).toEqual(["产品周报", "AI 早报"]);
      expect(runs.map((run) => run.templateName)).toEqual(["周报流程", "早报流程"]);
    } finally {
      vi.useRealTimers();
      cleanup();
    }
  });

  it("persists scheduledPublishAt as null when omitted or explicit null", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "定时发布流程" });

      const omitted = await service.createRun({
        templateId: template.id,
        title: "未设置定时发布",
      });
      const explicitNull = await service.createRun({
        templateId: template.id,
        title: "清空定时发布",
        scheduledPublishAt: null,
      });

      expect(omitted.scheduledPublishAt).toBeNull();
      expect(explicitNull.scheduledPublishAt).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("persists numeric scheduledPublishAt as a matching Date", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "定时发布流程" });
      const scheduledPublishAt = Date.UTC(2026, 6, 16, 9, 30, 0);

      const run = await service.createRun({
        templateId: template.id,
        title: "设置定时发布",
        scheduledPublishAt,
      });

      expect(run.scheduledPublishAt).toBeInstanceOf(Date);
      expect(run.scheduledPublishAt?.getTime()).toBe(scheduledPublishAt);
    } finally {
      cleanup();
    }
  });

  it("starts and completes steps through review and publish states", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "发布流程" });
      let run = await service.createRun({
        templateId: template.id,
        title: "公众号自动化",
      });

      run = await service.transitionRun(run.id, { action: "start" });
      expect(run.status).toBe("running");
      expect(run.steps[0]!.status).toBe("running");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("running");
      expect(run.currentStepKey).toBe("writing");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.currentStepKey).toBe("image");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("reviewing");
      expect(run.currentStepKey).toBe("review");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("ready_to_publish");
      expect(run.currentStepKey).toBe("publish");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("published");
      expect(run.steps.every((step) => step.status === "completed")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("does not let WeChat publish steps be completed without the publish service", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const { templates } = await service.list();
      const template = templates.find((item) =>
        item.automationMode === "assisted" &&
        item.publishMethod === "api" &&
        item.steps.some((step) => step.key === "publish" && step.executorType === "wechat_publish"),
      );
      expect(template).toBeDefined();
      let run = await service.createRun({
        templateId: template!.id,
        title: "需要真实发布的文章",
      });

      run = await service.transitionRun(run.id, { action: "start" });
      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      run = await service.transitionRun(run.id, { action: "complete_current_step" });

      expect(run.status).toBe("ready_to_publish");
      expect(run.currentStepKey).toBe("publish");
      await expect(
        service.transitionRun(run.id, { action: "complete_current_step" }),
      ).rejects.toThrow("WeChat publish step must use the publish service");
    } finally {
      cleanup();
    }
  });

  it("blocks and resumes the current step", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "阻塞测试" });
      let run = await service.createRun({ templateId: template.id, title: "卡住的文章" });

      run = await service.transitionRun(run.id, { action: "start" });
      run = await service.transitionRun(run.id, { action: "block", notes: "缺少采访素材" });
      expect(run.status).toBe("blocked");
      expect(run.steps[0]!.status).toBe("blocked");
      expect(run.steps[0]!.notes).toBe("缺少采访素材");

      run = await service.transitionRun(run.id, { action: "resume" });
      expect(run.status).toBe("running");
      expect(run.steps[0]!.status).toBe("running");
    } finally {
      cleanup();
    }
  });

  it("rejects illegal non-terminal step transitions", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "非法流转测试" });
      let runningRun = await service.createRun({
        templateId: template.id,
        title: "已经启动的文章",
      });
      const draftRun = await service.createRun({
        templateId: template.id,
        title: "尚未启动的文章",
      });

      runningRun = await service.transitionRun(runningRun.id, { action: "start" });

      await expect(
        service.transitionRun(runningRun.id, { action: "start" }),
      ).rejects.toThrow("Current step is not pending");
      await expect(
        service.transitionRun(draftRun.id, { action: "block" }),
      ).rejects.toThrow("Current step is not running");
      await expect(
        service.transitionRun(runningRun.id, { action: "resume" }),
      ).rejects.toThrow("Current step is not blocked");
    } finally {
      cleanup();
    }
  });

  it("rejects transitions on a published run", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "已发布终态测试" });
      let run = await service.createRun({ templateId: template.id, title: "终态文章" });

      run = await service.transitionRun(run.id, { action: "start" });
      for (let index = 0; index < defaultWorkflowSteps.length; index += 1) {
        run = await service.transitionRun(run.id, { action: "complete_current_step" });
      }

      expect(run.status).toBe("published");
      await expect(
        service.transitionRun(run.id, { action: "start" }),
      ).rejects.toThrow("Workflow run is terminal");
    } finally {
      cleanup();
    }
  });

  it("rejects terminal runs and impossible transitions", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "非法状态测试" });
      let run = await service.createRun({ templateId: template.id, title: "终态文章" });

      await expect(
        service.transitionRun(run.id, { action: "complete_current_step" }),
      ).rejects.toThrow("Current step is not running");

      run = await service.transitionRun(run.id, { action: "cancel" });
      expect(run.status).toBe("cancelled");

      await expect(
        service.transitionRun(run.id, { action: "start" }),
      ).rejects.toThrow("Workflow run is terminal");
    } finally {
      cleanup();
    }
  });
});
