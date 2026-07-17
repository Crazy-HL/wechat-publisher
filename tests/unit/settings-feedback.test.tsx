import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrandProfileForm } from "@/app/settings/brand-profile-form";
import { ProviderSettingsForm } from "@/app/settings/provider-settings-form";
import { parseProviderTestResult } from "@/modules/settings/provider-test-contract";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) {
    fetchMock.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("settings feedback announcements", () => {
  it("announces provider success politely", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({ ok: true }),
    );
    render(<ProviderSettingsForm />);

    const save = await screen.findByRole("button", { name: "保存文本模型" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "文本模型设置已保存。",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the actual text test response", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: true,
        kind: "text",
        model: "actual-text-model",
        latencyMs: 125,
        preview: { text: "连接成功", truncated: false },
      }),
    );
    render(<ProviderSettingsForm />);

    const testConnection = await screen.findByRole("button", {
      name: "测试文本模型",
    });
    await waitFor(() => expect(testConnection).toBeEnabled());
    fireEvent.click(testConnection);

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("文本模型连接成功");
    expect(status).toHaveTextContent("actual-text-model");
    expect(status).toHaveTextContent("125 毫秒");
    expect(status).toHaveTextContent("连接成功");
  });

  it("shows a structured provider failure and retries it", async () => {
    const fetchMock = mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse(
        {
          ok: false,
          kind: "text",
          model: "configured-model",
          code: "HTTP_401",
          message: "API Key 无效、已过期或未被供应商识别。",
          suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
          latencyMs: 42,
        },
        200,
      ),
      jsonResponse({
        ok: true,
        kind: "text",
        model: "actual-text-model",
        latencyMs: 100,
        preview: { text: "重新连接成功", truncated: false },
      }),
    );
    render(<ProviderSettingsForm />);

    const testConnection = await screen.findByRole("button", {
      name: "测试文本模型",
    });
    await waitFor(() => expect(testConnection).toBeEnabled());
    fireEvent.click(testConnection);

    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP_401");
    fireEvent.click(screen.getByRole("button", { name: "重新测试文本模型" }));

    expect(await screen.findByRole("status")).toHaveTextContent("重新连接成功");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps text and image test results independently", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: true,
        kind: "text",
        model: "text-model",
        latencyMs: 120,
        preview: { text: "文本连接成功", truncated: false },
      }),
      jsonResponse({
        ok: true,
        kind: "image",
        model: "image-model",
        latencyMs: 800,
        preview: {
          source: "url",
          src: "https://cdn.example.test/probe.png?signature=abc",
          width: 256,
          height: 256,
        },
      }),
    );
    render(<ProviderSettingsForm />);

    const textButton = await screen.findByRole("button", {
      name: "测试文本模型",
    });
    const imageButton = screen.getByRole("button", { name: "测试图片模型" });
    await waitFor(() => expect(textButton).toBeEnabled());
    fireEvent.click(textButton);
    expect(await screen.findByRole("status")).toHaveTextContent("文本连接成功");

    fireEvent.click(imageButton);
    expect(
      await screen.findByRole("img", { name: "图片模型测试缩略图" }),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("status")
        .some((status) => status.textContent?.includes("文本连接成功")),
    ).toBe(true);
    expect(screen.getAllByRole("status")).toHaveLength(2);
  });

  it("keeps concurrent text and image responses in their matching state", async () => {
    let resolveText!: (response: Response) => void;
    let resolveImage!: (response: Response) => void;
    const textPending = new Promise<Response>((resolve) => {
      resolveText = resolve;
    });
    const imagePending = new Promise<Response>((resolve) => {
      resolveImage = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ text: null, image: null }))
      .mockReturnValueOnce(textPending)
      .mockReturnValueOnce(imagePending);
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderSettingsForm />);

    const textButton = await screen.findByRole("button", {
      name: "测试文本模型",
    });
    const imageButton = screen.getByRole("button", { name: "测试图片模型" });
    await waitFor(() => expect(textButton).toBeEnabled());
    fireEvent.click(textButton);
    fireEvent.click(imageButton);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    resolveImage(
      jsonResponse({
        ok: true,
        kind: "image",
        model: "image-model",
        latencyMs: 20,
        preview: {
          source: "url",
          src: "https://cdn.example.test/out-of-order.png",
        },
      }),
    );
    expect(
      await screen.findByRole("img", { name: "图片模型测试缩略图" }),
    ).toBeInTheDocument();

    resolveText(
      jsonResponse({
        ok: true,
        kind: "text",
        model: "text-model",
        latencyMs: 40,
        preview: { text: "迟到的文本响应", truncated: false },
      }),
    );
    await waitFor(() => expect(screen.getAllByRole("status")).toHaveLength(2));
    expect(
      screen
        .getAllByRole("status")
        .some((status) => status.textContent?.includes("迟到的文本响应")),
    ).toBe(true);
    expect(
      screen.getByRole("img", { name: "图片模型测试缩略图" }),
    ).toBeInTheDocument();
  });

  it("shows a loading label and prevents duplicate text tests", async () => {
    let resolveTest!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      resolveTest = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ text: null, image: null }))
      .mockReturnValueOnce(pending);
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderSettingsForm />);

    const button = await screen.findByRole("button", { name: "测试文本模型" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    const loadingButton = screen.getByRole("button", {
      name: "正在测试文本模型…",
    });
    expect(loadingButton).toBeDisabled();
    fireEvent.click(loadingButton);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    resolveTest(
      jsonResponse({
        ok: true,
        kind: "text",
        model: "model",
        latencyMs: 10,
        preview: { text: "连接成功", truncated: false },
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("连接成功");
  });

  it("uses a safe fallback when the test response is malformed", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({ ok: true, secret: "must-not-render" }),
    );
    render(<ProviderSettingsForm />);

    const button = await screen.findByRole("button", { name: "测试文本模型" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("INVALID_RESPONSE");
    expect(alert).toHaveTextContent("无法读取模型测试结果");
    expect(alert).not.toHaveTextContent("must-not-render");
  });

  it("omits an overlong credential-bearing draft model from malformed-response fallbacks", async () => {
    const secret = "sk-local-malformed-secret";
    const draftModel = `model-${secret}-${"m".repeat(600)}`;
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({ ok: true, secret: "must-not-render" }),
    );
    render(<ProviderSettingsForm />);

    const button = await screen.findByRole("button", { name: "测试文本模型" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.change(screen.getByLabelText("文本模型名"), {
      target: { value: draftModel },
    });
    fireEvent.change(screen.getByLabelText("文本 API Key"), {
      target: { value: secret },
    });
    fireEvent.click(button);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("INVALID_RESPONSE");
    expect(alert).not.toHaveTextContent("模型：");
    expect(alert).not.toHaveTextContent(secret);
    expect(alert).not.toHaveTextContent(draftModel);
    expect(
      parseProviderTestResult({
        ok: false,
        kind: "text",
        code: "INVALID_RESPONSE",
        message: "无法读取模型测试结果。",
        suggestion: "重新测试；持续失败时检查服务端脱敏日志。",
      }),
    ).not.toBeNull();
  });

  it("uses the same safe fallback for a non-JSON test response", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      new Response("must-not-render", {
        status: 502,
        headers: { "content-type": "text/plain" },
      }),
    );
    render(<ProviderSettingsForm />);

    const button = await screen.findByRole("button", { name: "测试文本模型" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("INVALID_RESPONSE");
    expect(alert).toHaveTextContent("无法读取模型测试结果");
    expect(alert).not.toHaveTextContent("must-not-render");
  });

  it("omits an overlong credential-bearing draft model from network fallbacks", async () => {
    const secret = "sk-local-network-secret";
    const draftModel = `model-${secret}-${"m".repeat(600)}`;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ text: null, image: null }))
      .mockRejectedValueOnce(new Error(`network failed with ${secret}`));
    vi.stubGlobal("fetch", fetchMock);
    render(<ProviderSettingsForm />);

    const button = await screen.findByRole("button", { name: "测试文本模型" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.change(screen.getByLabelText("文本模型名"), {
      target: { value: draftModel },
    });
    fireEvent.change(screen.getByLabelText("文本 API Key"), {
      target: { value: secret },
    });
    fireEvent.click(button);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("NETWORK_ERROR");
    expect(alert).not.toHaveTextContent("模型：");
    expect(alert).not.toHaveTextContent(secret);
    expect(alert).not.toHaveTextContent(draftModel);
    expect(
      parseProviderTestResult({
        ok: false,
        kind: "text",
        code: "NETWORK_ERROR",
        message: "无法连接模型测试接口。",
        suggestion: "确认应用正在运行并检查本机网络后重试。",
      }),
    ).not.toBeNull();
  });

  it("posts current unsaved drafts and omits blank keys for stored-key fallback", async () => {
    const fetchMock = mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: true,
        kind: "text",
        model: "actual-text-model",
        latencyMs: 10,
        preview: { text: "文本成功", truncated: false },
      }),
      jsonResponse({
        ok: true,
        kind: "image",
        model: "actual-image-model",
        latencyMs: 20,
        preview: {
          source: "url",
          src: "https://cdn.example.test/current-draft.png",
        },
      }),
    );
    render(<ProviderSettingsForm />);

    const textButton = await screen.findByRole("button", {
      name: "测试文本模型",
    });
    await waitFor(() => expect(textButton).toBeEnabled());
    fireEvent.change(screen.getByLabelText("文本 Base URL"), {
      target: { value: "https://unsaved-text.example.test/v1" },
    });
    fireEvent.change(screen.getByLabelText("文本模型名"), {
      target: { value: "unsaved-text-model" },
    });
    fireEvent.change(screen.getByLabelText("温度"), {
      target: { value: "1.2" },
    });
    fireEvent.click(textButton);
    expect(await screen.findByRole("status")).toHaveTextContent("文本成功");

    fireEvent.change(screen.getByLabelText("图片 Base URL"), {
      target: { value: "https://unsaved-image.example.test/v1" },
    });
    fireEvent.change(screen.getByLabelText("图片模型名"), {
      target: { value: "unsaved-image-model" },
    });
    fireEvent.change(screen.getByLabelText("默认尺寸"), {
      target: { value: "256x256" },
    });
    fireEvent.click(screen.getByRole("button", { name: "测试图片模型" }));
    await screen.findByRole("img", { name: "图片模型测试缩略图" });

    const textBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    );
    const imageBody = JSON.parse(
      String((fetchMock.mock.calls[2]?.[1] as RequestInit).body),
    );
    expect(textBody).toMatchObject({
      kind: "text",
      settings: {
        baseUrl: "https://unsaved-text.example.test/v1",
        model: "unsaved-text-model",
        temperature: 1.2,
      },
    });
    expect(textBody.settings).not.toHaveProperty("apiKey");
    expect(imageBody).toMatchObject({
      kind: "image",
      settings: {
        baseUrl: "https://unsaved-image.example.test/v1",
        model: "unsaved-image-model",
        size: "256x256",
      },
    });
    expect(imageBody.settings).not.toHaveProperty("apiKey");
  });

  it("clears only the edited provider result", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: true,
        kind: "text",
        model: "text-model",
        latencyMs: 10,
        preview: { text: "保留前的文本结果", truncated: false },
      }),
      jsonResponse({
        ok: true,
        kind: "image",
        model: "image-model",
        latencyMs: 20,
        preview: {
          source: "url",
          src: "https://cdn.example.test/retained-image.png",
        },
      }),
    );
    render(<ProviderSettingsForm />);

    const textButton = await screen.findByRole("button", {
      name: "测试文本模型",
    });
    await waitFor(() => expect(textButton).toBeEnabled());
    fireEvent.click(textButton);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "保留前的文本结果",
    );
    fireEvent.click(screen.getByRole("button", { name: "测试图片模型" }));
    await screen.findByRole("img", { name: "图片模型测试缩略图" });

    fireEvent.change(screen.getByLabelText("文本模型名"), {
      target: { value: "edited-text-model" },
    });

    expect(
      screen
        .queryAllByRole("status")
        .some((status) => status.textContent?.includes("保留前的文本结果")),
    ).toBe(false);
    expect(
      screen.getByRole("img", { name: "图片模型测试缩略图" }),
    ).toBeInTheDocument();
  });

  it("does not place a response with the wrong kind into another provider state", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: true,
        kind: "image",
        model: "wrong-kind-model",
        latencyMs: 10,
        preview: {
          source: "url",
          src: "https://cdn.example.test/wrong-kind.png",
        },
      }),
    );
    render(<ProviderSettingsForm />);

    const button = await screen.findByRole("button", { name: "测试文本模型" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "INVALID_RESPONSE",
    );
    expect(
      screen.queryByRole("img", { name: "图片模型测试缩略图" }),
    ).not.toBeInTheDocument();
  });





  it("does not show empty model-list fallback before fetching models", async () => {
    mockFetch(jsonResponse({ text: null, image: null }));
    render(<ProviderSettingsForm />);

    await screen.findByRole("button", { name: "获取文本模型列表" });
    expect(
      screen.queryByText("未返回可用模型，请手动填写模型名。"),
    ).not.toBeInTheDocument();
  });

  it("fetches text model IDs and lets the user select one", async () => {
    const fetchMock = mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: true,
        kind: "text",
        latencyMs: 80,
        models: [
          { id: "gpt-5.5", ownedBy: "openai" },
          { id: "qwen-plus" },
        ],
      }),
    );
    render(<ProviderSettingsForm />);

    const fetchModels = await screen.findByRole("button", {
      name: "获取文本模型列表",
    });
    await waitFor(() => expect(fetchModels).toBeEnabled());
    fireEvent.change(screen.getByLabelText("文本 Base URL"), {
      target: { value: "https://text.example.test/v1" },
    });
    fireEvent.change(screen.getByLabelText("文本 API Key"), {
      target: { value: "posted-text-secret" },
    });
    fireEvent.click(fetchModels);

    const selector = await screen.findByLabelText("选择文本模型");
    expect(selector).toHaveTextContent("gpt-5.5（openai）");
    fireEvent.change(selector, { target: { value: "gpt-5.5" } });

    expect(screen.getByLabelText("文本模型名")).toHaveValue("gpt-5.5");
    const requestBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "/api/settings/providers/models",
    );
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(requestBody).toEqual({
      kind: "text",
      settings: {
        baseUrl: "https://text.example.test/v1",
        apiKey: "posted-text-secret",
        timeoutMs: 30000,
      },
    });
  });

  it("keeps the typed text model when model-list fetching fails", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: false,
        kind: "text",
        code: "HTTP_503",
        message: "供应商服务暂不可用，无法读取模型列表。",
        suggestion: "稍后重试；如果持续失败，请手动填写模型名。",
      }),
    );
    render(<ProviderSettingsForm />);

    const fetchModels = await screen.findByRole("button", {
      name: "获取文本模型列表",
    });
    await waitFor(() => expect(fetchModels).toBeEnabled());
    fireEvent.change(screen.getByLabelText("文本模型名"), {
      target: { value: "manual-text-model" },
    });
    fireEvent.click(fetchModels);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("供应商服务暂不可用");
    expect(alert).toHaveTextContent("稍后重试");
    expect(screen.getByLabelText("文本模型名")).toHaveValue(
      "manual-text-model",
    );
  });

  it("fetches image model IDs and updates the image model input", async () => {
    const fetchMock = mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({
        ok: true,
        kind: "image",
        latencyMs: 100,
        models: [{ id: "gpt-image-1", ownedBy: "openai" }],
      }),
    );
    render(<ProviderSettingsForm />);

    const fetchModels = await screen.findByRole("button", {
      name: "获取图片模型列表",
    });
    await waitFor(() => expect(fetchModels).toBeEnabled());
    fireEvent.change(screen.getByLabelText("图片 Base URL"), {
      target: { value: "https://image.example.test/v1" },
    });
    fireEvent.change(screen.getByLabelText("图片 API Key"), {
      target: { value: "posted-image-secret" },
    });
    fireEvent.click(fetchModels);

    const selector = await screen.findByLabelText("选择图片模型");
    fireEvent.change(selector, { target: { value: "gpt-image-1" } });

    expect(screen.getByLabelText("图片模型名")).toHaveValue("gpt-image-1");
    const requestBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    );
    expect(requestBody).toEqual({
      kind: "image",
      settings: {
        baseUrl: "https://image.example.test/v1",
        apiKey: "posted-image-secret",
        timeoutMs: 90000,
      },
    });
  });

  it("shows image provider guidance for OpenAI-compatible model lists", async () => {
    mockFetch(jsonResponse({ text: null, image: null }));
    render(<ProviderSettingsForm />);

    await screen.findByRole("button", { name: "获取图片模型列表" });

    expect(
      screen.getByText(/图片 Base URL 通常填写 OpenAI 兼容地址/),
    ).toHaveTextContent("/v1");
    expect(
      screen.getByText(/获取列表会请求 \/models/),
    ).toHaveTextContent("gpt-image-2、codex-gpt-image-2 或 auto");
  });

  it("announces brand success politely", async () => {
    const savedBrand = {
      name: "文流",
      audience: "内容团队",
      positioning: "本地优先",
      tone: "温暖",
      columns: [],
      keywords: [],
      forbiddenPhrases: [],
      defaultAuthor: "编辑部",
      defaultTheme: "default",
      defaultColor: "#ee7246",
    };
    mockFetch(
      jsonResponse({ brand: null }),
      jsonResponse({ brand: savedBrand }),
    );
    render(<BrandProfileForm />);

    const save = await screen.findByRole("button", { name: "保存品牌档案" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.submit(save.closest("form")!);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "品牌档案已保存。",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("announces brand failures assertively", async () => {
    mockFetch(
      jsonResponse({ brand: null }),
      jsonResponse({ error: "failed" }, 400),
    );
    render(<BrandProfileForm />);

    const save = await screen.findByRole("button", { name: "保存品牌档案" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.submit(save.closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "品牌档案保存失败，请检查必填项后重试。",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
