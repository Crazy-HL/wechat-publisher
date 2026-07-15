import { join } from "node:path";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createBrandService } from "@/modules/brand/service";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import {
  imageProviderPublicSettingsSchema,
  textProviderPublicSettingsSchema,
} from "@/modules/settings/schemas";
import type { SettingsService } from "@/modules/settings/service";

export const dynamic = "force-dynamic";

const machineKeyPath = join(process.cwd(), "data", "machine.key");

async function providerIsConfigured(
  service: SettingsService,
  namespace: "ai.text" | "ai.image",
): Promise<boolean> {
  try {
    const [settings, apiKey] = await Promise.all([
      service.getJson<unknown>(namespace, "settings"),
      service.getSecret(namespace, "apiKey"),
    ]);
    const schema =
      namespace === "ai.text"
        ? textProviderPublicSettingsSchema
        : imageProviderPublicSettingsSchema;
    return schema.safeParse(settings).success && apiKey !== null;
  } catch {
    return false;
  }
}

async function loadSetupState() {
  try {
    const { database } = await createServerAuthContext();
    const brand = await createBrandService(database).getActive();
    const settings = await createMachineSettingsService(
      database,
      machineKeyPath,
    );
    const [text, image] = await Promise.all([
      providerIsConfigured(settings, "ai.text"),
      providerIsConfigured(settings, "ai.image"),
    ]);
    return { brand: brand !== null, text, image };
  } catch {
    return { brand: false, text: false, image: false };
  }
}

const setupItems = [
  {
    key: "brand",
    title: "品牌档案",
    description: "明确定位、读者、栏目与写作语气。",
    action: "配置品牌档案",
  },
  {
    key: "text",
    title: "文本模型",
    description: "连接用于选题与文章写作的文本服务。",
    action: "配置文本模型",
  },
  {
    key: "image",
    title: "图片模型",
    description: "连接用于封面与正文配图的图片服务。",
    action: "配置图片模型",
  },
] as const;

export default async function HomePage() {
  const setup = await loadSetupState();
  const completed = Object.values(setup).filter(Boolean).length;

  return (
    <AppShell activePath="/">
      <section className="dashboard" aria-labelledby="dashboard-title">
        <p className="dashboard-kicker">今日工作台</p>
        <h1 className="dashboard-title" id="dashboard-title">
          把今天的内容工作放在一处
        </h1>
        <p className="dashboard-intro">
          第一阶段先完成本机创作环境。文章、工作流和发布记录会在后续阶段接入，这里不会展示虚构数据。
        </p>

        <section
          aria-labelledby="setup-title"
          style={{
            padding: "clamp(24px, 4vw, 38px)",
            border: "1px solid var(--line)",
            borderRadius: 18,
            background: "var(--surface)",
            boxShadow: "var(--shadow-warm)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 20,
              alignItems: "start",
              flexWrap: "wrap",
            }}
          >
            <div>
              <p className="dashboard-kicker">开始之前</p>
              <h2 id="setup-title" style={{ margin: 0, fontSize: 23 }}>
                完成内容工作台设置
              </h2>
            </div>
            <p
              aria-label={`已完成 ${completed} 项，共 3 项`}
              style={{ margin: 0, color: "var(--muted)", fontWeight: 700 }}
            >
              {completed} / 3 已完成
            </p>
          </div>

          <ul
            style={{
              listStyle: "none",
              margin: "24px 0 0",
              padding: 0,
              display: "grid",
              gap: 12,
            }}
          >
            {setupItems.map((item, index) => {
              const done = setup[item.key];
              return (
                <li
                  key={item.key}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "42px minmax(0, 1fr) auto",
                    alignItems: "center",
                    gap: 14,
                    padding: 16,
                    border: "1px solid var(--line)",
                    borderRadius: 14,
                    background: done ? "#f8fbf5" : "#fffaf4",
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 38,
                      height: 38,
                      display: "grid",
                      placeItems: "center",
                      borderRadius: 12,
                      background: done ? "#dfead8" : "#f9e4d8",
                      color: done ? "#55724b" : "#b64a29",
                      fontWeight: 900,
                    }}
                  >
                    {done ? "✓" : index + 1}
                  </span>
                  <span>
                    <strong style={{ display: "block" }}>{item.title}</strong>
                    <span
                      style={{
                        display: "block",
                        marginTop: 4,
                        color: "var(--muted)",
                        lineHeight: 1.5,
                      }}
                    >
                      {item.description}
                    </span>
                  </span>
                  {done ? (
                    <span style={{ color: "#55724b", fontWeight: 800 }}>
                      已完成
                    </span>
                  ) : (
                    <Link
                      href="/settings"
                      style={{ color: "#b64a29", fontWeight: 800 }}
                    >
                      {item.action}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </section>
    </AppShell>
  );
}
