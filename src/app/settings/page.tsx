import { AppShell } from "@/components/app-shell";
import { BrandProfileForm } from "./brand-profile-form";
import { ProviderSettingsForm } from "./provider-settings-form";
import { WechatPublishingSettingsForm } from "./wechat-publishing-settings-form";
import { SecuritySettingsForm } from "./security-settings-form";

const cardStyle = {
  padding: "clamp(22px, 3vw, 32px)",
  border: "1px solid var(--line)",
  borderRadius: 18,
  background: "var(--surface)",
  boxShadow: "var(--shadow-warm)",
} as const;

export default function SettingsPage() {
  return (
    <AppShell activePath="/settings">
      <section
        className="settings-workspace"
        style={{ maxWidth: 1080, margin: "0 auto" }}
      >
        <p className="dashboard-kicker">系统设置</p>
        <h1 className="dashboard-title">设置工作台</h1>
        <p className="dashboard-intro">
          先完成品牌与模型连接，再开始内容创作。所有凭证只在本机加密保存。
        </p>

        <style>{`
          .settings-workspace button {
            min-height: 42px;
            padding: 10px 16px;
            border: 1px solid #d9633e;
            border-radius: 10px;
            background: #fff1e8;
            color: #a84224;
            font: inherit;
            font-weight: 800;
            cursor: pointer;
          }
          .settings-workspace button:hover:not(:disabled) {
            background: #f9dfd0;
          }
          .settings-workspace button:disabled {
            cursor: wait;
            opacity: .58;
          }
          .settings-workspace :is(input, textarea, button):focus-visible {
            outline: 3px solid rgba(238, 114, 70, .28);
            outline-offset: 2px;
          }
        `}</style>

        <div style={{ display: "grid", gap: 24 }}>
          <div style={cardStyle}>
            <BrandProfileForm />
          </div>
          <div style={cardStyle}>
            <ProviderSettingsForm />
          </div>
          <div style={cardStyle}>
            <WechatPublishingSettingsForm />
          </div>
          <div style={cardStyle}>
            <SecuritySettingsForm />
          </div>
        </div>
      </section>
    </AppShell>
  );
}
