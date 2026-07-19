import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { AppDatabase } from "@/modules/db/client";
import { articleDraftInputSchema, type ArticleDraft } from "./drafts";
import { createWorkflowRepository } from "./repository";
import type { WorkflowPublishMethod, WorkflowRunWithSteps } from "./schema";

export type WeChatPublishInput = {
  title: string;
  author: string;
  digest: string;
  markdown: string;
  html: string;
  sourceUrl: string;
  coverPath: string;
  coverPrompt: string;
  theme: string;
  color: string;
  tags: string[];
  method: WorkflowPublishMethod;
};

export type WeChatPublishResult = {
  success: true;
  method: WorkflowPublishMethod;
  mediaId?: string;
  url?: string;
  rawOutput?: string;
};

export type WeChatPublisher = {
  publish(input: WeChatPublishInput): Promise<WeChatPublishResult>;
};

const runNotesSchema = z.object({ draft: articleDraftInputSchema });

export class WorkflowPublishError extends Error {
  constructor(message: string, public readonly run?: WorkflowRunWithSteps) {
    super(message);
    this.name = "WorkflowPublishError";
  }
}

function safeErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/Missing WECHAT_APP_ID or WECHAT_APP_SECRET/i.test(message)) {
    return "当前使用 API 发布，但缺少微信公众号 API 凭证。请到设置页的“公众号发布配置”切换为“浏览器发布（无需 AppID/AppSecret）”，或填写 App ID 和 App Secret / 设置 WECHAT_APP_ID、WECHAT_APP_SECRET。";
  }
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+\-/]+=*/gi, "Bearer [REDACTED]")
    .replace(/(appsecret=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/(secret=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/(access_token=)[^&\s]+/gi, "$1[REDACTED]")
    .slice(0, 500);
}

function parseDraftFromNotes(notes: string): ArticleDraft {
  try {
    return runNotesSchema.parse(JSON.parse(notes)).draft;
  } catch {
    throw new Error("Workflow run does not contain a valid article draft");
  }
}

function currentPublishStep(run: WorkflowRunWithSteps) {
  return run.steps.find((step) => step.stepKey === run.currentStepKey);
}

function ensureReadyToPublish(run: WorkflowRunWithSteps) {
  const step = currentPublishStep(run);
  if (
    run.status !== "ready_to_publish" ||
    run.currentStepKey !== "publish" ||
    step?.stepKey !== "publish" ||
    step.status !== "running" ||
    step.executorType !== "wechat_publish"
  ) {
    throw new Error("Workflow run is not ready to publish");
  }
  return step;
}

function frontmatterValue(value: string) {
  return JSON.stringify(value.replace(/\r?\n/g, " "));
}

function escapeHtmlAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function htmlDocument(input: WeChatPublishInput) {
  const body = input.html.trim() || input.markdown.trim() || `<p>${escapeHtmlAttribute(input.digest || input.title)}</p>`;
  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    `<title>${escapeHtmlAttribute(input.title)}</title>`,
    input.author ? `<meta name="author" content="${escapeHtmlAttribute(input.author)}" />` : "",
    input.digest ? `<meta name="description" content="${escapeHtmlAttribute(input.digest)}" />` : "",
    "</head>",
    "<body>",
    '<div id="output">',
    body,
    "</div>",
    "</body>",
    "</html>",
  ].filter(Boolean).join("\n");
}

function markdownWithFrontmatter(input: WeChatPublishInput) {
  const fields = [
    ["title", input.title],
    ["author", input.author],
    ["digest", input.digest],
    ["sourceUrl", input.sourceUrl],
  ].filter(([, value]) => value.trim().length > 0);
  const frontmatter = fields
    .map(([key, value]) => `${key}: ${frontmatterValue(value)}`)
    .join("\n");
  const body = input.markdown.trim() || `# ${input.title}\n\n${input.digest}`;
  return frontmatter ? `---\n${frontmatter}\n---\n\n${body}\n` : `${body}\n`;
}

type CommandResult = {
  stdout: string;
  stderr: string;
};

type CommandEnvironment = NodeJS.ProcessEnv;
type CommandRunner = (command: string, args: string[], cwd: string, env: CommandEnvironment) => Promise<CommandResult>;

function runCommand(command: string, args: string[], cwd: string, env: CommandEnvironment): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      reject(new Error((stderr || stdout || `Command failed with exit code ${code}`).trim()));
    });
  });
}

function skillDir() {
  return process.env.BAOYU_POST_TO_WECHAT_SKILL_DIR ?? path.join(os.homedir(), ".codex", "skills", "baoyu-post-to-wechat");
}

function pushArg(args: string[], flag: string, value: string) {
  if (value.trim()) {
    args.push(flag, value.trim());
  }
}

function parseApiPublishOutput(stdout: string, method: WorkflowPublishMethod): WeChatPublishResult {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return { success: true, method };
  }
  try {
    const parsed = JSON.parse(trimmed) as { media_id?: unknown; url?: unknown; method?: unknown };
    return {
      success: true,
      method,
      mediaId: typeof parsed.media_id === "string" ? parsed.media_id : undefined,
      url: typeof parsed.url === "string" ? parsed.url : undefined,
      rawOutput: trimmed,
    };
  } catch {
    return { success: true, method, rawOutput: trimmed };
  }
}

export function createBaoyuWechatPublisher(
  commandRunner: CommandRunner = runCommand,
  environment: Record<string, string | undefined> = {},
): WeChatPublisher {
  const commandEnvironment = { ...process.env, ...environment };
  return {
    async publish(input) {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gzh-wechat-publish-"));
      try {
        const markdownPath = path.join(dir, "article.md");
        const htmlPath = path.join(dir, "article.html");
        await Promise.all([
          fs.writeFile(markdownPath, markdownWithFrontmatter(input), "utf8"),
          fs.writeFile(htmlPath, htmlDocument(input), "utf8"),
        ]);

        const base = skillDir();
        if (input.method === "browser") {
          const args = ["-y", "bun", path.join(base, "scripts", "wechat-article.ts"), "--html", htmlPath, "--submit"];
          pushArg(args, "--title", input.title);
          pushArg(args, "--author", input.author);
          pushArg(args, "--summary", input.digest);
          pushArg(args, "--theme", input.theme);
          pushArg(args, "--color", input.color);
          const result = await commandRunner("npx", args, process.cwd(), commandEnvironment);
          return {
            success: true,
            method: "browser",
            rawOutput: [result.stdout, result.stderr].filter(Boolean).join("\n").trim(),
          };
        }

        const args = ["-y", "bun", path.join(base, "scripts", "wechat-api.ts"), htmlPath];
        pushArg(args, "--title", input.title);
        pushArg(args, "--author", input.author);
        pushArg(args, "--summary", input.digest);
        pushArg(args, "--source-url", input.sourceUrl);
        pushArg(args, "--theme", input.theme);
        pushArg(args, "--color", input.color);
        pushArg(args, "--cover", input.coverPath);
        if (input.method === "remote-api") {
          args.push("--remote");
        }
        const result = await commandRunner("npx", args, process.cwd(), commandEnvironment);
        return parseApiPublishOutput(result.stdout, input.method);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    },
  };
}

export function createWorkflowPublishService(
  database: AppDatabase,
  publisher: WeChatPublisher = createBaoyuWechatPublisher(),
  options: { publishMethod?: WorkflowPublishMethod } = {},
) {
  const repository = createWorkflowRepository(database);

  return {
    async scheduleRun(id: string, scheduledPublishAt: number): Promise<WorkflowRunWithSteps> {
      const run = await repository.getRunWithSteps(id);
      if (!run) {
        throw new Error("Workflow run not found");
      }
      ensureReadyToPublish(run);
      const scheduledAt = new Date(scheduledPublishAt);
      if (!Number.isFinite(scheduledAt.getTime())) {
        throw new Error("Scheduled publish time is invalid");
      }
      const scheduledRun = await repository.updateRunAndSteps(
        { ...run, scheduledPublishAt: scheduledAt, updatedAt: new Date() },
        run.steps,
      );
      await repository.updateTopicPlanItemStatusByRunId(id, "scheduled");
      return scheduledRun;
    },

    async publishRun(id: string): Promise<WorkflowRunWithSteps> {
      const run = await repository.getRunWithSteps(id);
      if (!run) {
        throw new Error("Workflow run not found");
      }
      ensureReadyToPublish(run);

      const claimedRun = await repository.claimRunForPublishing(id);
      if (!claimedRun) {
        throw new Error("Workflow run is already publishing or no longer ready to publish");
      }
      const publishStep = currentPublishStep(claimedRun);
      if (!publishStep) {
        throw new Error("Current step not found");
      }

      let template: Awaited<ReturnType<typeof repository.getTemplate>> = null;
      const failClaimedRun = async (error: unknown) => {
        const message = safeErrorMessage(error);
        const now = new Date();
        const steps = claimedRun.steps.map((step) =>
          step.id === publishStep.id
            ? {
                ...step,
                status: "failed" as const,
                errorMessage: message,
                outputJson: JSON.stringify({
                  success: false,
                  method: template?.publishMethod,
                  error: message,
                  failedAt: now.toISOString(),
                }),
                updatedAt: now,
              }
            : step,
        );
        const failedRun = await repository.updateRunAndSteps(
          { ...claimedRun, status: "failed", updatedAt: now },
          steps,
        );
        await repository.updateTopicPlanItemStatusByRunId(claimedRun.id, "publish_failed");
        throw new WorkflowPublishError(message, failedRun);
      };

      let result: WeChatPublishResult;
      try {
        template = await repository.getTemplate(claimedRun.templateId);
        if (!template) {
          throw new Error("Workflow template not found");
        }
        const draft = parseDraftFromNotes(claimedRun.notes);
        const input: WeChatPublishInput = {
          title: draft.title,
          author: template.defaultAuthor,
          digest: draft.summary,
          markdown: draft.articleMarkdown,
          html: draft.articleHtml,
          sourceUrl: claimedRun.sourceUrl,
          coverPath: claimedRun.coverPath,
          coverPrompt: draft.coverPrompt,
          theme: draft.themeId || template.defaultTheme,
          color: template.defaultColor,
          tags: draft.tags,
          method: options.publishMethod ?? template.publishMethod,
        };
        result = await publisher.publish(input);
      } catch (error) {
        return failClaimedRun(error);
      }

      const now = new Date();
      const steps = claimedRun.steps.map((step) =>
        step.id === publishStep.id
          ? {
              ...step,
              status: "completed" as const,
              completedAt: now,
              errorMessage: "",
              outputJson: JSON.stringify({ ...result, publishedAt: now.toISOString() }),
              updatedAt: now,
            }
          : step,
      );
      const publishedRun = await repository.updateRunAndSteps(
        { ...claimedRun, status: "published", updatedAt: now },
        steps,
      );
      await repository.updateTopicPlanItemStatusByRunId(claimedRun.id, "published");
      return publishedRun;
    },
  };
}

export type WorkflowPublishService = ReturnType<typeof createWorkflowPublishService>;
