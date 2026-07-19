"use client";

import { useEffect, useState, type CSSProperties } from "react";

type PublishMethod = "browser" | "api" | "remote-api";

type WechatPublishingDraft = {
  publishMethod: PublishMethod;
  appId: string;
  appSecret: string;
  hasAppSecret: boolean;
};

type WechatPublishingResponse = {
  settings: (Omit<WechatPublishingDraft, "appSecret"> & { hasAppSecret: boolean }) | null;
  error?: string;
};

type Feedback = {
  kind: "success" | "error";
  message: string;
};

const initialDraft: WechatPublishingDraft = {
  publishMethod: "browser",
  appId: "",
  appSecret: "",
  hasAppSecret: false,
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

export function WechatPublishingSettingsForm() {
  const [draft, setDraft] = useState(initialDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/settings/wechat-publishing")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Unable to load WeChat publishing settings");
        }
        return (await response.json()) as WechatPublishingResponse;
      })
      .then((body) => {
        if (!active || !body.settings) {
          return;
        }
        setDraft({ ...initialDraft, ...body.settings, appSecret: "" });
      })
      .catch(() => {
        if (active) {
          setFeedback({ kind: "error", message: "无法读取公众号发布配置，请稍后重试。" });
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

  async function saveSettings() {
    if (saving) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/settings/wechat-publishing", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publishMethod: draft.publishMethod,
          appId: draft.appId,
          appSecret: draft.appSecret,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as WechatPublishingResponse;
      if (!response.ok || !body.settings) {
        throw new Error(body.error || "Unable to save WeChat publishing settings");
      }
      setDraft({ ...initialDraft, ...body.settings, appSecret: "" });
      setFeedback({ kind: "success", message: "公众号发布配置已保存。" });
    } catch {
      setFeedback({ kind: "error", message: "无法保存公众号发布配置。浏览器发布无需 AppID/AppSecret；API 发布请确认 App ID 和 App Secret。" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="wechat-publishing-settings-title">
      <h2 id="wechat-publishing-settings-title" style={{ marginTop: 0 }}>
        公众号发布配置
      </h2>
      <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>
        默认使用 baoyu-post-to-wechat 的浏览器发布：无需 WECHAT_APP_ID/WECHAT_APP_SECRET，但首次需要在 Chrome 登录公众号后台。API 发布仍可保留，适合已配置公众号开发者凭证和 IP 白名单的账号。
      </p>
      <fieldset disabled={loading || saving} style={{ border: 0, padding: 0 }}>
        <label>
          发布方式
          <select
            aria-label="公众号发布方式"
            style={fieldStyle}
            value={draft.publishMethod}
            onChange={(event) =>
              setDraft((current) => ({ ...current, publishMethod: event.target.value as PublishMethod }))
            }
          >
            <option value="browser">浏览器发布（无需 AppID/AppSecret）</option>
            <option value="api">API 发布（需要 AppID/AppSecret）</option>
            <option value="remote-api">远程 API 发布（需要 AppID/AppSecret）</option>
          </select>
        </label>
        <div style={{ ...gridStyle, marginTop: 16 }}>
          <label>
            微信公众号 App ID（API 发布时必填）
            <input
              aria-label="微信公众号 App ID"
              style={fieldStyle}
              required
              value={draft.appId}
              onChange={(event) => setDraft((current) => ({ ...current, appId: event.target.value }))}
              placeholder="wx123..."
            />
          </label>
          <label>
            微信公众号 App Secret（API 发布时必填）
            <input
              aria-label="微信公众号 App Secret"
              style={fieldStyle}
              type="password"
              autoComplete="new-password"
              value={draft.appSecret}
              onChange={(event) => setDraft((current) => ({ ...current, appSecret: event.target.value }))}
              placeholder={draft.hasAppSecret ? "已安全保存；留空则保留" : "输入 App Secret"}
            />
          </label>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 16 }}>
          <button type="button" onClick={() => void saveSettings()}>
            {saving ? "正在保存公众号配置…" : "保存公众号发布配置"}
          </button>
          {draft.hasAppSecret ? (
            <span style={{ color: "#059669", fontWeight: 800 }}>App Secret 已保存</span>
          ) : null}
        </div>
      </fieldset>
      {feedback ? (
        <p role="status" style={{ color: feedback.kind === "success" ? "#059669" : "#b91c1c", fontWeight: 800 }}>
          {feedback.message}
        </p>
      ) : null}
    </section>
  );
}
