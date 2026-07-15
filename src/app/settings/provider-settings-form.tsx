"use client";

import { useEffect, useState, type CSSProperties } from "react";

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

export function ProviderSettingsForm() {
  const [text, setText] = useState(initialText);
  const [image, setImage] = useState(initialImage);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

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

  async function submit(kind: "text" | "image", action: "save" | "test") {
    setBusy(`${kind}-${action}`);
    setFeedback(null);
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
      const result = (await response.json()) as { ok?: boolean };
      if (!response.ok || (action === "test" && result.ok !== true)) {
        throw new Error("Provider request failed");
      }

      if (action === "save") {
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
      }
      setFeedback({
        kind: "success",
        message: `${kind === "text" ? "文本" : "图片"}模型${
          action === "save" ? "设置已保存" : "连接成功"
        }。`,
      });
    } catch {
      setFeedback({
        kind: "error",
        message: `${kind === "text" ? "文本" : "图片"}模型${
          action === "save" ? "保存失败" : "连接失败"
        }，请检查设置后重试。`,
      });
    } finally {
      setBusy(null);
    }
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

      <fieldset disabled={loading || busy !== null} style={{ border: 0, padding: 0 }}>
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
                  setText((current) => ({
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
                  setText((current) => ({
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
                  setText((current) => ({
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
                  setText((current) => ({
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
                  setText((current) => ({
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
                  setText((current) => ({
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
              测试文本模型
            </button>
          </div>
        </section>

        <section style={{ marginTop: 32 }} aria-labelledby="image-provider-title">
          <h3 id="image-provider-title">图片模型</h3>
          <div style={gridStyle}>
            <label>
              图片 Base URL
              <input
                style={fieldStyle}
                type="url"
                required
                value={image.baseUrl}
                onChange={(event) =>
                  setImage((current) => ({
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
                  setImage((current) => ({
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
                  setImage((current) => ({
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
                  setImage((current) => ({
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
                  setImage((current) => ({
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
                  setImage((current) => ({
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
              测试图片模型
            </button>
          </div>
        </section>
      </fieldset>

      {feedback ? (
        <p role={feedback.kind === "error" ? "alert" : "status"}>
          {feedback.message}
        </p>
      ) : null}
    </section>
  );
}
