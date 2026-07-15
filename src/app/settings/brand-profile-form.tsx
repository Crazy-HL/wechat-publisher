"use client";

import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import type { BrandProfileInput } from "@/modules/brand/schema";

const initialProfile: BrandProfileInput = {
  name: "",
  audience: "",
  positioning: "",
  tone: "",
  columns: [],
  keywords: [],
  forbiddenPhrases: [],
  defaultAuthor: "",
  defaultTheme: "default",
  defaultColor: "#ee7246",
};

type Feedback = {
  kind: "success" | "error";
  message: string;
};

const fieldStyle: CSSProperties = {
  width: "100%",
  marginTop: 7,
  padding: "11px 12px",
  border: "1px solid var(--line)",
  borderRadius: 10,
  background: "white",
  color: "var(--ink)",
  font: "inherit",
};

const fieldGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
  gap: 18,
};

const fullWidthStyle: CSSProperties = {
  gridColumn: "1 / -1",
};

function toLines(values: string[]): string {
  return values.join("\n");
}

function fromLines(value: string): string[] {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function BrandProfileForm() {
  const [profile, setProfile] = useState(initialProfile);
  const [columns, setColumns] = useState("");
  const [keywords, setKeywords] = useState("");
  const [forbiddenPhrases, setForbiddenPhrases] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/settings/brand", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Unable to load brand settings");
        }
        return (await response.json()) as { brand: BrandProfileInput | null };
      })
      .then(({ brand }) => {
        if (!active || !brand) {
          return;
        }
        setProfile(brand);
        setColumns(toLines(brand.columns));
        setKeywords(toLines(brand.keywords));
        setForbiddenPhrases(toLines(brand.forbiddenPhrases));
      })
      .catch(() => {
        if (active) {
          setFeedback({
            kind: "error",
            message: "无法读取品牌档案，请稍后重试。",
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

  function update<K extends keyof BrandProfileInput>(
    key: K,
    value: BrandProfileInput[K],
  ) {
    setProfile((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/settings/brand", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...profile,
          columns: fromLines(columns),
          keywords: fromLines(keywords),
          forbiddenPhrases: fromLines(forbiddenPhrases),
        }),
      });
      if (!response.ok) {
        throw new Error("Unable to save brand settings");
      }
      const result = (await response.json()) as { brand: BrandProfileInput };
      setProfile(result.brand);
      setColumns(toLines(result.brand.columns));
      setKeywords(toLines(result.brand.keywords));
      setForbiddenPhrases(toLines(result.brand.forbiddenPhrases));
      setFeedback({ kind: "success", message: "品牌档案已保存。" });
    } catch {
      setFeedback({
        kind: "error",
        message: "品牌档案保存失败，请检查必填项后重试。",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="brand-profile-title">
      <p className="dashboard-kicker">品牌基础</p>
      <h2 id="brand-profile-title" style={{ margin: 0, fontSize: 24 }}>
        品牌档案
      </h2>
      <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>
        这些信息会成为后续选题推荐、文章写作和排版的共同上下文。
      </p>

      <form onSubmit={submit}>
        <fieldset
          disabled={loading || saving}
          style={{ border: 0, margin: 0, padding: 0 }}
        >
          <div style={fieldGridStyle}>
            <label>
              品牌名称
              <input
                style={fieldStyle}
                required
                maxLength={80}
                value={profile.name}
                onChange={(event) => update("name", event.target.value)}
              />
            </label>
            <label>
              默认作者
              <input
                style={fieldStyle}
                maxLength={64}
                value={profile.defaultAuthor}
                onChange={(event) =>
                  update("defaultAuthor", event.target.value)
                }
              />
            </label>
            <label style={fullWidthStyle}>
              目标读者
              <textarea
                style={{ ...fieldStyle, minHeight: 92, resize: "vertical" }}
                required
                maxLength={500}
                value={profile.audience}
                onChange={(event) => update("audience", event.target.value)}
              />
            </label>
            <label style={fullWidthStyle}>
              内容定位
              <textarea
                style={{ ...fieldStyle, minHeight: 104, resize: "vertical" }}
                required
                maxLength={1000}
                value={profile.positioning}
                onChange={(event) =>
                  update("positioning", event.target.value)
                }
              />
            </label>
            <label style={fullWidthStyle}>
              写作语气
              <textarea
                style={{ ...fieldStyle, minHeight: 86, resize: "vertical" }}
                required
                maxLength={500}
                value={profile.tone}
                onChange={(event) => update("tone", event.target.value)}
              />
            </label>
            <label>
              栏目（一行一个）
              <textarea
                style={{ ...fieldStyle, minHeight: 118, resize: "vertical" }}
                required
                value={columns}
                onChange={(event) => setColumns(event.target.value)}
              />
            </label>
            <label>
              关键词（一行一个）
              <textarea
                style={{ ...fieldStyle, minHeight: 118, resize: "vertical" }}
                value={keywords}
                onChange={(event) => setKeywords(event.target.value)}
              />
            </label>
            <label>
              禁用表达（一行一个）
              <textarea
                style={{ ...fieldStyle, minHeight: 118, resize: "vertical" }}
                value={forbiddenPhrases}
                onChange={(event) => setForbiddenPhrases(event.target.value)}
              />
            </label>
            <div style={{ display: "grid", gap: 18 }}>
              <label>
                默认排版主题
                <input
                  style={fieldStyle}
                  required
                  value={profile.defaultTheme}
                  onChange={(event) =>
                    update("defaultTheme", event.target.value)
                  }
                />
              </label>
              <label>
                默认主色
                <input
                  style={{ ...fieldStyle, minHeight: 44 }}
                  type="color"
                  required
                  value={profile.defaultColor}
                  onChange={(event) =>
                    update("defaultColor", event.target.value)
                  }
                />
              </label>
            </div>
          </div>
          <button
            type="submit"
            style={{ marginTop: 20 }}
            disabled={loading || saving}
          >
            {saving ? "正在保存…" : "保存品牌档案"}
          </button>
        </fieldset>
      </form>
      {feedback ? (
        <p role={feedback.kind === "error" ? "alert" : "status"}>
          {feedback.message}
        </p>
      ) : null}
    </section>
  );
}
