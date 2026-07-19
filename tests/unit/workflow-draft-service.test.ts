import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrandService } from "@/modules/brand/service";
import { createWorkflowService } from "@/modules/workflows/service";
import {
  createLocalCoverPathResolver,
  createOpenAICompatibleCoverGenerator,
  createOpenAICompatibleDraftGenerator,
  userFacingCoverGenerationError,
  userFacingDraftGenerationError,
  createWorkflowDraftService,
  type ArticleDraft,
} from "@/modules/workflows/drafts";
import { createTestDatabase } from "../helpers/database";

const brandInput = {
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
};

const pngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==";
const pngBytes = Buffer.from(pngBase64, "base64");


const generatedTopicPlan = [
  {
    dayIndex: 1,
    title: "为什么新品上架前要做 IP 风险预检",
    logic: "系列开篇，先建立风险认知。",
    columnName: "合规预检",
    angle: "从上架失败和申诉成本切入",
    readerValue: "知道为什么要提前检查商标、专利和图片版权风险。",
  },
  {
    dayIndex: 2,
    title: "商标风险应该怎么查",
    logic: "承接 Day 1，进入第一个具体风险点。",
    columnName: "商标合规",
    angle: "用清单解释基础商标排查",
    readerValue: "掌握上架前商标检索的基础步骤。",
  },
];

const generatedDraft: ArticleDraft = {
  title: "AI 工作流正在重塑公众号生产",
  subtitle: "从选题到发布的自动化实践",
  summary: "一篇面向内容团队的 AI 自动化工作流分析。",
  columnName: "产品笔记",
  topic: "AI 自动化公众号工作流",
  angle: "从内容团队效率切入",
  articleMarkdown: "# AI 工作流正在重塑公众号生产\n\n这是正文。",
  articleHtml: "",
  coverPrompt: "橙绿色科技感公众号封面",
  coverPath: "",
  coverUrl: "",
  themeId: "moyu-green",
  themeName: "摸鱼绿",
  themeReason: "适合工具盘点和方法论内容",
  tags: ["AI 工作流"],
  publishNote: "建议保存为草稿后人工复核。",
};

afterEach(() => {
  vi.useRealTimers();
});

describe("workflow draft service", () => {

  it("generates a logical multi-day topic plan before article drafting", async () => {
    const { database, cleanup } = createTestDatabase();
    const requests: unknown[] = [];
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(database, {
        async generate() {
          return generatedDraft;
        },
        async generateTopicPlan(request) {
          requests.push(request);
          return generatedTopicPlan;
        },
      });

      const plan = await service.generateTopicPlan({ days: 7 });

      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        days: 7,
        instruction: "",
        brand: {
          name: "甲木科技",
          columns: ["产品笔记", "AI 观察"],
          keywords: ["AI 工作流", "公众号自动化"],
        },
      });
      expect(plan.items).toHaveLength(2);
      expect(plan.items[0]).toMatchObject({
        dayIndex: 1,
        title: "为什么新品上架前要做 IP 风险预检",
        logic: "系列开篇，先建立风险认知。",
      });
    } finally {
      cleanup();
    }
  });

  it("generates a complete article draft from brand profile without required user input", async () => {
    const { database, cleanup } = createTestDatabase();
    const requests: unknown[] = [];
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(database, {
        async generate(request) {
          requests.push(request);
          return generatedDraft;
        },
      });

      const draft = await service.generateDraft({});

      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        mode: "generate",
        instruction: "",
        brand: {
          name: "甲木科技",
          columns: ["产品笔记", "AI 观察"],
          defaultTheme: "moyu-green",
        },
      });
      expect(draft).toMatchObject({
        title: "AI 工作流正在重塑公众号生产",
        columnName: "产品笔记",
        themeId: "moyu-green",
        themeName: "摸鱼绿",
      });
      expect(draft.articleHtml).toContain("AI 工作流正在重塑公众号生产");
      expect(draft.articleHtml).toContain('data-gzh-design-theme="moyu-green"');
      expect(draft.articleHtml).toContain('<span leaf="">');
      expect(draft.articleHtml).toContain('data-gzh-component="title-deck"');
    } finally {
      cleanup();
    }
  });

  it("renders preview HTML from markdown instead of trusting provider HTML", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(database, {
        async generate() {
          return {
            ...generatedDraft,
            articleMarkdown: "# 安全标题\n\n正文包含 <img src=x onerror=alert(1)> 标签。",
            articleHtml: '<img src=x onerror=alert(1)><script>alert("xss")</script>',
          };
        },
      });

      const draft = await service.generateDraft({});

      expect(draft.articleHtml).toContain("安全标题");
      expect(draft.articleHtml).not.toContain("<script");
      expect(draft.articleHtml).not.toContain("<img");
      expect(draft.articleHtml).toContain("&lt;img src=x onerror=alert(1)&gt;");
    } finally {
      cleanup();
    }
  });

  it("regenerates from the current draft and a user revision instruction", async () => {
    const { database, cleanup } = createTestDatabase();
    const requests: unknown[] = [];
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(database, {
        async generate(request) {
          requests.push(request);
          return { ...generatedDraft, title: "更尖锐的新标题" };
        },
      });

      const draft = await service.regenerateDraft({
        currentDraft: generatedDraft,
        instruction: "标题更有冲突感，正文更短。",
      });

      expect(requests[0]).toMatchObject({
        mode: "regenerate",
        instruction: "标题更有冲突感，正文更短。",
        currentDraft: { title: "AI 工作流正在重塑公众号生产" },
      });
      expect(draft.title).toBe("更尖锐的新标题");
    } finally {
      cleanup();
    }
  });


  it("generates a cover image from the current draft and keeps it on the draft", async () => {
    const { database, cleanup } = createTestDatabase();
    const requests: unknown[] = [];
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(
        database,
        {
          async generate() {
            return generatedDraft;
          },
        },
        {
          async generateCover(request) {
            requests.push(request);
            return { coverPath: "/covers/cover-1.png" };
          },
        },
      );

      const draft = await service.generateCover({
        currentDraft: generatedDraft,
        instruction: "更有点击欲望",
      });

      expect(requests[0]).toMatchObject({
        instruction: "更有点击欲望",
        draft: {
          title: generatedDraft.title,
          coverPrompt: generatedDraft.coverPrompt,
        },
      });
      expect(draft.coverPath).toBe("/covers/cover-1.png");
      expect(draft.coverPrompt).toBe(generatedDraft.coverPrompt);
      expect(draft.articleHtml).toContain('data-gzh-component="cover-image"');
      expect(draft.articleHtml).toContain('src="/covers/cover-1.png"');
    } finally {
      cleanup();
    }
  });

  it("confirms a preview as a ready-to-publish workflow run", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(database, {
        async generate() {
          return generatedDraft;
        },
      });

      const run = await service.confirmDraft({
        currentDraft: { ...generatedDraft, coverPath: "/covers/confirmed.png" },
      });

      expect(run.templateName).toBe("公众号浏览器发布流程");
      expect(run.status).toBe("ready_to_publish");
      expect(run.title).toBe(generatedDraft.title);
      expect(run.topic).toBe(generatedDraft.topic);
      expect(run.columnName).toBe(generatedDraft.columnName);
      expect(run.coverPath).toBe("/covers/confirmed.png");
      expect(run.currentStepKey).toBe("publish");
      expect(run.steps.at(-1)).toMatchObject({ stepKey: "publish", status: "running" });
      expect(JSON.parse(run.notes)).toMatchObject({ draft: { title: generatedDraft.title } });
    } finally {
      cleanup();
    }
  });



  it("stores a scheduled publish time when confirming a draft as a local plan", async () => {
    const { database, cleanup } = createTestDatabase();
    const scheduledPublishAt = new Date("2026-07-20T09:30:00.000Z").getTime();
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(database, {
        async generate() {
          return generatedDraft;
        },
      });

      const run = await service.confirmDraft({
        currentDraft: { ...generatedDraft, coverPath: "/covers/confirmed.png" },
        scheduledPublishAt,
      });

      expect(run.status).toBe("ready_to_publish");
      expect(run.scheduledPublishAt).toEqual(new Date(scheduledPublishAt));
      expect(run.steps.at(-1)).toMatchObject({ stepKey: "publish", status: "running" });
    } finally {
      cleanup();
    }
  });

  it("confirms using the built-in publish workflow even when a user template shares its display name", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      await createBrandService(database).save(brandInput);
      await createWorkflowService(database).createTemplate({ name: "公众号自动发布流程" });
      const service = createWorkflowDraftService(database, {
        async generate() {
          return generatedDraft;
        },
      });

      const run = await service.confirmDraft({
        currentDraft: { ...generatedDraft, coverPath: "/covers/confirmed.png" },
      });

      expect(run.templateName).toBe("公众号浏览器发布流程");
      expect(run.status).toBe("ready_to_publish");
      expect(run.steps.at(-1)).toMatchObject({
        stepKey: "publish",
        executorType: "wechat_publish",
        status: "running",
      });
      expect(run.steps.map((step) => step.executorType)).toEqual([
        "manual",
        "ai_text",
        "ai_image",
        "manual",
        "wechat_publish",
      ]);
    } finally {
      cleanup();
    }
  });

  it("rejects a client supplied cover path outside the generated cover directory", async () => {
    const { database, cleanup } = createTestDatabase();
    const coverDirectory = await mkdtemp(join(tmpdir(), "gzh-covers-"));
    const resolver = createLocalCoverPathResolver({ directory: coverDirectory });
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(
        database,
        {
          async generate() {
            return generatedDraft;
          },
        },
        undefined,
        { resolveCoverPath: resolver },
      );

      await expect(
        service.confirmDraft({
          currentDraft: { ...generatedDraft, coverPath: join(tmpdir(), "secrets.png") },
        }),
      ).rejects.toThrow("Cover image must be generated by this workflow");
    } finally {
      cleanup();
    }
  });

  it("resolves an allowed generated cover path before confirming", async () => {
    const { database, cleanup } = createTestDatabase();
    const coverDirectory = await mkdtemp(join(tmpdir(), "gzh-covers-"));
    const allowedCover = join(coverDirectory, "allowed.png");
    await writeFile(allowedCover, pngBytes);
    const resolver = createLocalCoverPathResolver({ directory: coverDirectory });
    try {
      await createBrandService(database).save(brandInput);
      const service = createWorkflowDraftService(
        database,
        {
          async generate() {
            return generatedDraft;
          },
        },
        undefined,
        { resolveCoverPath: resolver },
      );

      const run = await service.confirmDraft({
        currentDraft: { ...generatedDraft, coverPath: allowedCover },
      });

      expect(run.coverPath).toBe(await realpath(allowedCover));
    } finally {
      cleanup();
    }
  });

  it("keeps article draft generation timeout above the quick connection-test timeout", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  ...generatedDraft,
                  articleHtml: "",
                }),
              },
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      const generator = createOpenAICompatibleDraftGenerator(
        {
          baseUrl: "https://provider.example/v1",
          apiKey: "secret-key",
          model: "gpt-compatible",
          temperature: 0.4,
          maxOutputTokens: 4000,
          timeoutMs: 30000,
        },
        fetchMock,
      );

      await generator.generate({
        mode: "generate",
        instruction: "",
        brand: {
          ...brandInput,
          id: "brand-1",
          createdAt: new Date("2026-07-16T08:00:00.000Z"),
          updatedAt: new Date("2026-07-16T08:00:00.000Z"),
        },
      });

      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 90000);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("caps draft generation token budget so the first preview does not overload slower providers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  ...generatedDraft,
                  articleHtml: "",
                }),
              },
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    const generator = createOpenAICompatibleDraftGenerator(
      {
        baseUrl: "https://provider.example/v1",
        apiKey: "secret-key",
        model: "gpt-compatible",
        temperature: 0.4,
        maxOutputTokens: 8000,
        timeoutMs: 90000,
      },
      fetchMock,
    );

    await generator.generate({
      mode: "generate",
      instruction: "",
      brand: {
        ...brandInput,
        id: "brand-1",
        createdAt: new Date("2026-07-16T08:00:00.000Z"),
        updatedAt: new Date("2026-07-16T08:00:00.000Z"),
      },
    });

    const requestBody = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(requestBody.max_tokens).toBe(2500);
    expect(JSON.stringify(requestBody.messages)).toContain("控制在 900-1200 字");
  });

  it("generates drafts through the configured OpenAI-compatible text provider", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  ...generatedDraft,
                  articleHtml: "",
                }),
              },
            },
          ],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    const generator = createOpenAICompatibleDraftGenerator(
      {
        baseUrl: "https://provider.example/v1",
        apiKey: "secret-key",
        model: "gpt-compatible",
        temperature: 0.4,
        maxOutputTokens: 2000,
        timeoutMs: 30000,
      },
      fetchMock,
    );

    const draft = await generator.generate({
      mode: "generate",
      instruction: "",
      brand: {
        ...brandInput,
        id: "brand-1",
        createdAt: new Date("2026-07-16T08:00:00.000Z"),
        updatedAt: new Date("2026-07-16T08:00:00.000Z"),
      },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://provider.example/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          authorization: "Bearer secret-key",
          "content-type": "application/json",
        }),
      }),
    );
    const requestBody = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(requestBody).toMatchObject({
      model: "gpt-compatible",
      temperature: 0.4,
      max_tokens: 2000,
      response_format: { type: "json_schema" },
    });
    expect(JSON.stringify(requestBody.messages)).toContain("甲木科技");
    expect(JSON.stringify(requestBody.messages)).toContain("摸鱼绿");
    expect(draft.articleHtml).toContain(generatedDraft.title);
  });

  it("calls the OpenAI-compatible image API and extracts a base64 cover", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ b64_json: pngBase64 }],
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    const generator = createOpenAICompatibleCoverGenerator(
      {
        baseUrl: "https://image.example/v1",
        apiKey: "image-secret",
        model: "gpt-image-2",
        size: "1536x1024",
        quality: "high",
        timeoutMs: 90000,
      },
      async () => "/covers/generated.png",
      fetchMock,
    );

    const cover = await generator.generateCover({
      draft: generatedDraft,
      brand: {
        ...brandInput,
        id: "brand-1",
        createdAt: new Date("2026-07-16T08:00:00.000Z"),
        updatedAt: new Date("2026-07-16T08:00:00.000Z"),
      },
      instruction: "突出自动化",
    });

    expect(cover.coverPath).toBe("/covers/generated.png");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://image.example/v1/images/generations",
      expect.objectContaining({
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer image-secret",
        },
        body: expect.stringContaining('"model":"gpt-image-2"'),
      }),
    );
    const requestBody = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(requestBody).toMatchObject({
      size: "1536x1024",
      quality: "medium",
    });
  });

  it("downloads and stores a URL cover returned by the image API", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ url: "https://cdn.example.test/generated.png" }] }), {
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(pngBytes, {
          headers: { "content-type": "image/png", "content-length": String(pngBytes.length) },
        }),
      );
    const stored: { bytes: Uint8Array; mime: string }[] = [];
    const generator = createOpenAICompatibleCoverGenerator(
      {
        baseUrl: "https://image.example/v1",
        apiKey: "image-secret",
        model: "gpt-image-2",
        size: "1536x1024",
        quality: "high",
        timeoutMs: 90000,
      },
      async (input) => {
        stored.push(input);
        return "/covers/from-url.png";
      },
      fetchMock,
    );

    const cover = await generator.generateCover({
      draft: generatedDraft,
      brand: {
        ...brandInput,
        id: "brand-1",
        createdAt: new Date("2026-07-16T08:00:00.000Z"),
        updatedAt: new Date("2026-07-16T08:00:00.000Z"),
      },
      instruction: "突出自动化",
    });

    expect(cover.coverPath).toBe("/covers/from-url.png");
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://cdn.example.test/generated.png",
      expect.objectContaining({ redirect: "error" }),
    );
    expect(stored[0]).toMatchObject({ mime: "image/png" });
    expect(Buffer.from(stored[0]!.bytes)).toEqual(pngBytes);
  });

  it("rejects non-image base64 returned by the image API", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ data: [{ b64_json: Buffer.from("not an image").toString("base64") }] }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    const generator = createOpenAICompatibleCoverGenerator(
      {
        baseUrl: "https://image.example/v1",
        apiKey: "image-secret",
        model: "gpt-image-2",
        size: "1536x1024",
        quality: "high",
        timeoutMs: 90000,
      },
      async () => "/covers/invalid.png",
      fetchMock,
    );

    await expect(generator.generateCover({
      draft: generatedDraft,
      brand: {
        ...brandInput,
        id: "brand-1",
        createdAt: new Date("2026-07-16T08:00:00.000Z"),
        updatedAt: new Date("2026-07-16T08:00:00.000Z"),
      },
      instruction: "",
    })).rejects.toThrow("Image provider returned invalid cover image data");
  });


  it("maps draft generation failures to actionable safe user messages", () => {
    const abortError = new Error("aborted");
    abortError.name = "AbortError";

    expect(userFacingDraftGenerationError(abortError)).toContain("文本生成超时");
    expect(
      userFacingDraftGenerationError(
        new Error("Text provider draft generation failed with HTTP 503"),
      ),
    ).toContain("HTTP_503");
    expect(
      userFacingDraftGenerationError(
        new Error("Brand profile is required before generating workflow drafts"),
        "topicPlan",
      ),
    ).toContain("品牌档案");
    expect(
      userFacingDraftGenerationError(
        new Error("Text provider returned an invalid topic plan response"),
        "topicPlan",
      ),
    ).toContain("选题计划");
    expect(userFacingDraftGenerationError(new Error("secret internal path"))).toBe(
      "Unable to generate workflow draft",
    );
    expect(
      userFacingDraftGenerationError(new Error("secret internal path"), "topicPlan"),
    ).toBe("Unable to generate workflow topic plan");
  });

  it("maps cover generation failures to actionable safe user messages", () => {
    const abortError = new Error("aborted");
    abortError.name = "AbortError";

    expect(userFacingCoverGenerationError(abortError)).toContain("图片生成超时");
    expect(userFacingCoverGenerationError(abortError)).toContain("180 秒");
    expect(
      userFacingCoverGenerationError(
        new Error("Image provider cover generation failed with HTTP 502"),
      ),
    ).toContain("HTTP_502");
    expect(
      userFacingCoverGenerationError(
        new Error("Image provider returned an invalid cover response"),
      ),
    ).toContain("返回格式不兼容");
    expect(userFacingCoverGenerationError(new Error("secret internal path"))).toBe(
      "Unable to generate workflow cover",
    );
  });

  it("uses a longer workflow-safe timeout for slow cover generation providers", async () => {
    vi.useFakeTimers();
    let aborted = false;
    const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        aborted = true;
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    }));
    const generator = createOpenAICompatibleCoverGenerator(
      {
        baseUrl: "https://image.example/v1",
        apiKey: "image-secret",
        model: "gpt-image-2",
        size: "1536x1024",
        quality: "high",
        timeoutMs: 90000,
      },
      async () => "/covers/slow.png",
      fetchMock,
    );

    const promise = generator.generateCover({
      draft: generatedDraft,
      brand: {
        ...brandInput,
        id: "brand-1",
        createdAt: new Date("2026-07-16T08:00:00.000Z"),
        updatedAt: new Date("2026-07-16T08:00:00.000Z"),
      },
      instruction: "",
    });
    promise.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(90_000);
    expect(aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(90_000);
    expect(aborted).toBe(true);
    await expect(promise).rejects.toThrow("aborted");
  });

  it("rejects unsafe URL covers returned by the image API", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ url: "http://127.0.0.1/internal.png" }] }), {
        headers: { "content-type": "application/json" },
      }),
    );
    const generator = createOpenAICompatibleCoverGenerator(
      {
        baseUrl: "https://image.example/v1",
        apiKey: "image-secret",
        model: "gpt-image-2",
        size: "1536x1024",
        quality: "high",
        timeoutMs: 90000,
      },
      async () => "/covers/invalid.png",
      fetchMock,
    );

    await expect(generator.generateCover({
      draft: generatedDraft,
      brand: {
        ...brandInput,
        id: "brand-1",
        createdAt: new Date("2026-07-16T08:00:00.000Z"),
        updatedAt: new Date("2026-07-16T08:00:00.000Z"),
      },
      instruction: "",
    })).rejects.toThrow("Image provider returned an unsafe cover URL");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

});
