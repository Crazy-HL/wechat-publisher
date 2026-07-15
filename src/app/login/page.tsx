"use client";

import { FormEvent, useEffect, useState } from "react";

type Mode = "loading" | "bootstrap" | "login";

const panelStyle = {
  width: "min(440px, calc(100vw - 32px))",
  padding: "32px",
  border: "1px solid var(--line)",
  borderRadius: "18px",
  background: "var(--surface)",
  boxShadow: "var(--shadow-warm)",
} as const;

const inputStyle = {
  width: "100%",
  marginTop: "8px",
  padding: "12px 14px",
  border: "1px solid var(--line)",
  borderRadius: "10px",
  background: "white",
  color: "var(--ink)",
  font: "inherit",
} as const;

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("loading");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void fetch("/api/auth/status", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Unable to load authentication status");
        }
        return (await response.json()) as { hasAdmin: boolean };
      })
      .then(({ hasAdmin }) => setMode(hasAdmin ? "login" : "bootstrap"))
      .catch(() => setError("无法读取本地管理员状态，请稍后重试。"));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (mode === "bootstrap" && password !== confirmation) {
      setError("两次输入的密码不一致。 ");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        mode === "bootstrap" ? "/api/auth/bootstrap" : "/api/auth/login",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password }),
        },
      );
      if (!response.ok) {
        throw new Error("Unable to authenticate");
      }
      window.location.assign("/");
    } catch {
      setError(
        mode === "bootstrap"
          ? "无法创建管理员，请确认密码至少包含 12 个字符。"
          : "登录失败，请检查管理员密码。",
      );
      setSubmitting(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
      }}
    >
      <section style={panelStyle} aria-labelledby="auth-title">
        <p className="dashboard-kicker">文流 · 本地工作台</p>
        <h1 id="auth-title" style={{ margin: "0 0 10px", fontSize: "28px" }}>
          {mode === "bootstrap" ? "设置管理员密码" : "管理员登录"}
        </h1>
        <p style={{ margin: "0 0 24px", color: "var(--muted)", lineHeight: 1.7 }}>
          {mode === "bootstrap"
            ? "首次使用时创建唯一的本地管理员。密码只用于这台设备。"
            : "输入本地管理员密码以进入内容工作台。"}
        </p>

        {mode === "loading" ? (
          <p role="status">正在读取本地管理员状态…</p>
        ) : (
          <form onSubmit={submit}>
            <label style={{ display: "block", fontWeight: 700 }}>
              管理员密码
              <input
                style={inputStyle}
                type="password"
                autoComplete={
                  mode === "bootstrap" ? "new-password" : "current-password"
                }
                minLength={mode === "bootstrap" ? 12 : 1}
                maxLength={1024}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>

            {mode === "bootstrap" ? (
              <label
                style={{ display: "block", marginTop: "18px", fontWeight: 700 }}
              >
                确认管理员密码
                <input
                  style={inputStyle}
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  required
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </label>
            ) : null}

            {error ? (
              <p role="alert" style={{ color: "#a33b22", lineHeight: 1.5 }}>
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              style={{
                width: "100%",
                marginTop: "22px",
                padding: "12px 16px",
                border: 0,
                borderRadius: "10px",
                background: "var(--accent)",
                color: "white",
                font: "inherit",
                fontWeight: 800,
                cursor: submitting ? "wait" : "pointer",
              }}
            >
              {mode === "bootstrap" ? "创建管理员并进入工作台" : "登录"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
