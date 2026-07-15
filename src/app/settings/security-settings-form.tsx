"use client";

import { useState, type CSSProperties, type FormEvent } from "react";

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

export function SecuritySettingsForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("");

    if (nextPassword !== confirmation) {
      setStatus("两次输入的新密码不一致。");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, nextPassword }),
      });
      if (!response.ok) {
        throw new Error("Unable to change password");
      }
      window.location.assign("/login");
    } catch {
      setStatus("密码修改失败，请确认当前密码后重试。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="security-settings-title">
      <p className="dashboard-kicker">本机安全</p>
      <h2 id="security-settings-title" style={{ margin: 0, fontSize: 24 }}>
        管理员与安全
      </h2>
      <p style={{ color: "var(--muted)", lineHeight: 1.7 }}>
        修改密码后当前会话会立即结束。已保存的模型密钥会使用同一数据密钥继续安全解密。
      </p>
      <form onSubmit={submit}>
        <fieldset
          disabled={submitting}
          style={{ border: 0, margin: 0, padding: 0, display: "grid", gap: 18 }}
        >
          <label>
            当前管理员密码
            <input
              style={fieldStyle}
              type="password"
              autoComplete="current-password"
              required
              maxLength={1024}
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label>
            新管理员密码
            <input
              style={fieldStyle}
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={1024}
              value={nextPassword}
              onChange={(event) => setNextPassword(event.target.value)}
            />
          </label>
          <label>
            确认新管理员密码
            <input
              style={fieldStyle}
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={1024}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
          <button type="submit" disabled={submitting}>
            {submitting ? "正在更新…" : "修改密码并重新登录"}
          </button>
        </fieldset>
      </form>
      {status ? <p role="alert">{status}</p> : null}
    </section>
  );
}
