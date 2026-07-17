"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ProviderTestResultCard } from "./provider-test-result";
import {
  parseProviderTestResult,
  type ProviderTestFailure,
  type ProviderTestKind,
  type ProviderTestResult,
} from "@/modules/settings/provider-test-contract";
import {
  parseProviderModelListResult,
  type ProviderListedModel,
} from "@/modules/settings/provider-model-list-contract";

type TextDraft = {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
  hasApiKey: boolean;
};

type ImageDraft = {
  baseUrl: string;
  apiKey: string;
  model: string;
  size: string;
  quality: string;
  timeoutMs: number;
  hasApiKey: boolean;
};

type ProviderResponse = {
  text: (Omit<TextDraft, "apiKey"> & { hasApiKey: boolean }) | null;
  image: (Omit<ImageDraft, "apiKey"> & { hasApiKey: boolean }) | null;
};

type Feedback = {
  kind: "success" | "error";
  message: string;
};

type ModelListState = {
  loading: boolean;
  requested: boolean;
  models: ProviderListedModel[];
  error: string | null;
};

const initialText: TextDraft = {
  baseUrl: "",
  apiKey: "",
  model: "",
  temperature: 0.7,
  maxOutputTokens: 8000,
  timeoutMs: 30000,
  hasApiKey: false,
};

const initialImage: ImageDraft = {
  baseUrl: "",
  apiKey: "",
  model: "",
  size: "1536x1024",
  quality: "high",
  timeoutMs: 90000,
  hasApiKey: false,
};

const initialModelListState: ModelListState = {
  loading: false,
  requested: false,
  models: [],
  error: null,
};

const fieldStyle: CSSProperties = {
  width: "100%",
  marginTop: 6,
  padding: "10px 12px",
  border: "1px solid var(--line)",
  borderRadius: 9,
  background: "white",
  color: "var(--ink)",
  font: "inherit",
};

const gridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
  gap: 16,
};

function apiKeyPlaceholder(configured: boolean): string {
  return configured ? "已安全保存；留空则保留" : "输入 API Key";
}

function localTestFailure(
  kind: ProviderTestKind,
  code: "NETWORK_ERROR" | "INVALID_RESPONSE",
): ProviderTestFailure {
  return {
    ok: false,
    kind,
    code,
    message:
      code === "NETWORK_ERROR"
        ? "无法连接模型测试接口。"
        : "无法读取模型测试结果。",
    suggestion:
      code === "NETWORK_ERROR"
        ? "确认应用正在运行并检查本机网络后重试。"
        : "重新测试；持续失败时检查服务端脱敏日志。",
  };
}

export function ProviderSettingsForm() {
  const [text, setText] = useState(initialText);
  const [image, setImage] = useState(initialImage);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<
    Record<ProviderTestKind, "save" | "test" | null>
  >({ text: null, image: null });
  const busyRef = useRef<Record<ProviderTestKind, "save" | "test" | null>>({
    text: null,
    image: null,
  });
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [modelLists, setModelLists] = useState<
    Record<ProviderTestKind, ModelListState>
  >({
    text: initialModelListState,
    image: initialModelListState,
  });
  const [testResults, setTestResults] = useState<
    Record<ProviderTestKind, ProviderTestResult | null>
  >({ text: null, image: null });

  useEffect(() => {
    let active = true;
    fetch("/api/settings/providers")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Unable to load provider settings");
        }
        return (await response.json()) as ProviderResponse;
      })
      .then((providers) => {
        if (!active) {
          return;
        }
        if (providers.text) {
          setText({ ...initialText, ...providers.text, apiKey: "" });
        }
        if (providers.image) {
          setImage({ ...initialImage, ...providers.image, apiKey: "" });
        }
      })
      .catch(() => {
        if (active) {
          setFeedback({
            kind: "error",
            message: "无法读取模型设置，请稍后重试。",
          });
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function updateText(update: (current: TextDraft) => TextDraft) {
    setText(update);
    setTestResults((current) =>
      current.text === null ? current : { ...current, text: null },
    );
  }

  function updateImage(update: (current: ImageDraft) => ImageDraft) {
    setImage(update);
    setTestResults((current) =>
      current.image === null ? current : { ...current, image: null },
    );
  }

  async function submit(kind: ProviderTestKind, action: "save" | "test") {
    if (busyRef.current[kind] !== null) {
      return;
    }
    busyRef.current[kind] = action;
    setBusy((current) => ({ ...current, [kind]: action }));
    setFeedback(null);
    if (action === "test") {
      setTestResults((current) => ({ ...current, [kind]: null }));
    }
    const draft = kind === "text" ? text : image;
    const payload = {
      kind,
      settings: {
        ...draft,
        hasApiKey: undefined,
        apiKey: draft.apiKey || undefined,
      },
    };

    try {
      const response = await fetch(
        action === "save"
          ? "/api/settings/providers"
          : "/api/settings/providers/test",
        {
          method: action === "save" ? "PUT" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const body = await response.json().catch(() => null);

      if (action === "test") {
        const result = parseProviderTestResult(body);
        if (!result || result.kind !== kind) {
          setTestResults((current) => ({
            ...current,
            [kind]: localTestFailure(kind, "INVALID_RESPONSE"),
          }));
          return;
        }
        setTestResults((current) => ({ ...current, [kind]: result }));
        return;
      }

      if (!response.ok) {
        throw new Error("Provider save failed");
      }
      if (kind === "text") {
        setText((current) => ({
          ...current,
          apiKey: "",
          hasApiKey: true,
        }));
      } else {
        setImage((current) => ({
          ...current,
          apiKey: "",
          hasApiKey: true,
        }));
      }
      setFeedback({
        kind: "success",
        message: `${kind === "text" ? "文本" : "图片"}模型设置已保存。`,
      });
    } catch {
      if (action === "test") {
        setTestResults((current) => ({
          ...current,
          [kind]: localTestFailure(kind, "NETWORK_ERROR"),
        }));
      } else {
        setFeedback({
          kind: "error",
          message: `${kind === "text" ? "文本" : "图片"}模型保存失败，请检查设置后重试。`,
        });
      }
    } finally {
      busyRef.current[kind] = null;
      setBusy((current) => ({ ...current, [kind]: null }));
    }
  }


  async function fetchModels(kind: ProviderTestKind) {
    setModelLists((current) => ({
      ...current,
      [kind]: { ...current[kind], loading: true, requested: true, error: null },
    }));
    const draft = kind === "text" ? text : image;
    const payload = {
      kind,
      settings: {
        baseUrl: draft.baseUrl,
        apiKey: draft.apiKey || undefined,
        timeoutMs: draft.timeoutMs,
      },
    };

    try {
      const response = await fetch("/api/settings/providers/models", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null);
      const result = parseProviderModelListResult(body);
      if (!result || result.kind !== kind) {
        setModelLists((current) => ({
          ...current,
          [kind]: {
            ...current[kind],
            loading: false,
            requested: true,
            error: "无法读取模型列表结果。请重新获取；持续失败时检查服务端脱敏日志。",
          },
        }));
        return;
      }

      if (result.ok) {
        setModelLists((current) => ({
          ...current,
          [kind]: {
            loading: false,
            requested: true,
            models: result.models,
            error: null,
          },
        }));
        return;
      }

      setModelLists((current) => ({
        ...current,
        [kind]: {
          ...current[kind],
          loading: false,
          requested: true,
          error: `${result.message} ${result.suggestion}`,
        },
      }));
    } catch {
      setModelLists((current) => ({
        ...current,
        [kind]: {
          ...current[kind],
          loading: false,
          requested: true,
          error: "无法连接模型列表接口。确认应用正在运行并检查本机网络后重试。",
        },
      }));
    }
  }

  function renderModelListControls(kind: ProviderTestKind) {
    const state = modelLists[kind];
    const labelPrefix = kind === "text" ? "文本" : "图片";
    return (
      <div style={{ marginTop: 12 }}>
        <button
          type="button"
          disabled={state.loading}
          onClick={() => fetchModels(kind)}
        >
          {state.loading
            ? `正在获取${labelPrefix}模型列表…`
            : `获取${labelPrefix}模型列表`}
        </button>
        {state.error ? (
          <p role="alert" style={{ color: "#b91c1c", marginTop: 8 }}>
            {state.error}
          </p>
        ) : null}
        {!state.error && !state.loading && state.models.length > 0 ? (
          <label style={{ display: "block", marginTop: 10 }}>
            {`选择${labelPrefix}模型`}
            <select
              style={fieldStyle}
              defaultValue=""
              onChange={(event) => {
                const nextModel = event.target.value;
                if (!nextModel) {
                  return;
                }
                if (kind === "text") {
                  updateText((current) => ({ ...current, model: nextModel }));
                } else {
                  updateImage((current) => ({ ...current, model: nextModel }));
                }
              }}
            >
              <option value="">选择一个模型…</option>
              {state.models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.ownedBy ? `${model.id}（${model.ownedBy}）` : model.id}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {state.requested && !state.error && !state.loading && state.models.length === 0 ? (
          <p style={{ color: "var(--muted)", marginTop: 8 }}>
            未返回可用模型，请手动填写模型名。
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <section aria-labelledby="provider-settings-title">
      <p className="dashboard-kicker">AI 服务</p>
      <h2 id="provider-settings-title" style={{ marginTop: 0 }}>
        模型连接设置
      </h2>
      <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>
        文本与图片模型相互独立。API Key 仅加密保存在本机，不会回填到浏览器。
      </p>

      <div>
        <fieldset
          disabled={loading || busy.text !== null}
          style={{ border: 0, padding: 0 }}
        >
        <section style={{ marginTop: 24 }} aria-labelledby="text-provider-title">
          <h3 id="text-provider-title">文本模型</h3>
          <div style={gridStyle}>
            <label>
              文本 Base URL
              <input
                style={fieldStyle}
                type="url"
                required
                value={text.baseUrl}
                onChange={(event) =>
                  updateText((current) => ({
                    ...current,
                    baseUrl: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              文本模型名
              <input
                style={fieldStyle}
                required
                value={text.model}
                onChange={(event) =>
                  updateText((current) => ({
                    ...current,
                    model: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              文本 API Key
              <input
                style={fieldStyle}
                type="password"
                autoComplete="new-password"
                placeholder={apiKeyPlaceholder(text.hasApiKey)}
                value={text.apiKey}
                onChange={(event) =>
                  updateText((current) => ({
                    ...current,
                    apiKey: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              温度
              <input
                style={fieldStyle}
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={text.temperature}
                onChange={(event) =>
                  updateText((current) => ({
                    ...current,
                    temperature: Number(event.target.value),
                  }))
                }
              />
            </label>
            <label>
              最大输出 Token
              <input
                style={fieldStyle}
                type="number"
                min="1"
                value={text.maxOutputTokens}
                onChange={(event) =>
                  updateText((current) => ({
                    ...current,
                    maxOutputTokens: Number(event.target.value),
                  }))
                }
              />
            </label>
            <label>
              文本超时（毫秒）
              <input
                style={fieldStyle}
                type="number"
                min="1000"
                max="120000"
                value={text.timeoutMs}
                onChange={(event) =>
                  updateText((current) => ({
                    ...current,
                    timeoutMs: Number(event.target.value),
                  }))
                }
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 12, marginTop: 16 }}>
            <button type="button" onClick={() => submit("text", "save")}>
              保存文本模型
            </button>
            <button type="button" onClick={() => submit("text", "test")}>
              {busy.text === "test" ? "正在测试文本模型…" : "测试文本模型"}
            </button>
          </div>
          {renderModelListControls("text")}
          {testResults.text ? (
            <ProviderTestResultCard
              result={testResults.text}
              retrying={busy.text === "test"}
              onRetry={() => submit("text", "test")}
            />
          ) : null}
        </section>
        </fieldset>

        <fieldset
          disabled={loading || busy.image !== null}
          style={{ border: 0, padding: 0 }}
        >
        <section style={{ marginTop: 32 }} aria-labelledby="image-provider-title">
          <h3 id="image-provider-title">图片模型</h3>
          <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>
            图片 Base URL 通常填写 OpenAI 兼容地址，例如以 /v1 结尾的服务地址；获取列表会请求 /models。图片测试请优先选择 gpt-image-2、codex-gpt-image-2 或 auto 等图片生成模型。
          </p>
          <div style={gridStyle}>
            <label>
              图片 Base URL
              <input
                style={fieldStyle}
                type="url"
                required
                value={image.baseUrl}
                onChange={(event) =>
                  updateImage((current) => ({
                    ...current,
                    baseUrl: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              图片模型名
              <input
                style={fieldStyle}
                required
                value={image.model}
                onChange={(event) =>
                  updateImage((current) => ({
                    ...current,
                    model: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              图片 API Key
              <input
                style={fieldStyle}
                type="password"
                autoComplete="new-password"
                placeholder={apiKeyPlaceholder(image.hasApiKey)}
                value={image.apiKey}
                onChange={(event) =>
                  updateImage((current) => ({
                    ...current,
                    apiKey: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              默认尺寸
              <input
                style={fieldStyle}
                value={image.size}
                onChange={(event) =>
                  updateImage((current) => ({
                    ...current,
                    size: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              默认质量
              <input
                style={fieldStyle}
                value={image.quality}
                onChange={(event) =>
                  updateImage((current) => ({
                    ...current,
                    quality: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              图片超时（毫秒）
              <input
                style={fieldStyle}
                type="number"
                min="1000"
                max="180000"
                value={image.timeoutMs}
                onChange={(event) =>
                  updateImage((current) => ({
                    ...current,
                    timeoutMs: Number(event.target.value),
                  }))
                }
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 12, marginTop: 16 }}>
            <button type="button" onClick={() => submit("image", "save")}>
              保存图片模型
            </button>
            <button type="button" onClick={() => submit("image", "test")}>
              {busy.image === "test" ? "正在测试图片模型…" : "测试图片模型"}
            </button>
          </div>
          {renderModelListControls("image")}
          {testResults.image ? (
            <ProviderTestResultCard
              result={testResults.image}
              retrying={busy.image === "test"}
              onRetry={() => submit("image", "test")}
            />
          ) : null}
        </section>
        </fieldset>
      </div>

      {feedback ? (
        <p role={feedback.kind === "error" ? "alert" : "status"}>
          {feedback.message}
        </p>
      ) : null}
    </section>
  );
}
