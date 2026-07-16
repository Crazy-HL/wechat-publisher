import { describe, expect, it } from "vitest";
import { createTestDatabase } from "../helpers/database";
import { createWorkflowRepository } from "@/modules/workflows/repository";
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
      ]);
    } finally {
      cleanup();
    }
  });

  it("persists templates and run step snapshots", async () => {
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
});
