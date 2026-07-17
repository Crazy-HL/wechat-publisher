// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDatabase } from "../helpers/database";
import {
  trustedNonBrowserRequestHeader,
  trustedNonBrowserRequestValue,
} from "@/modules/security/mutation-request";

const authContext = vi.hoisted(() => ({ database: null as unknown }));

vi.mock("@/modules/auth/server-context", () => ({
  createServerAuthContext: vi.fn(async () => ({ database: authContext.database })),
}));

function jsonRequest(path: string, method: string, body: unknown) {
  return new Request(`http://127.0.0.1:3000${path}`, {
    method,
    headers: {
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("workflow routes", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("creates templates, runs, transitions, and lists persisted state", async () => {
    const { database, cleanup } = createTestDatabase();
    authContext.database = database;
    try {
      const listRoute = await import("@/app/api/workflows/route");
      const templatesRoute = await import("@/app/api/workflows/templates/route");
      const templateUpdateRoute = await import(
        "@/app/api/workflows/templates/[id]/route"
      );
      const runsRoute = await import("@/app/api/workflows/runs/route");
      const transitionRoute = await import(
        "@/app/api/workflows/runs/[id]/transition/route"
      );

      const templateResponse = await templatesRoute.POST(
        jsonRequest("/api/workflows/templates", "POST", {
          name: "公众号日更",
          description: "每天产出一篇文章",
          publishMethod: "api",
        }),
      );
      expect(templateResponse.status).toBe(200);
      const { template } = (await templateResponse.json()) as {
        template: { id: string };
      };

      const updateResponse = await templateUpdateRoute.PUT(
        jsonRequest(`/api/workflows/templates/${template.id}`, "PUT", {
          name: "公众号周更",
        }),
        { params: Promise.resolve({ id: template.id }) },
      );
      expect(updateResponse.status).toBe(200);
      const updatePayload = (await updateResponse.json()) as {
        template?: { id: string; name: string };
      };
      expect(Object.keys(updatePayload)).toEqual(["template"]);
      expect(updatePayload.template).toMatchObject({
        id: template.id,
        name: "公众号周更",
      });

      const runResponse = await runsRoute.POST(
        jsonRequest("/api/workflows/runs", "POST", {
          templateId: template.id,
          title: "第一篇自动化文章",
          topic: "从人工流程开始",
          columnName: "产品笔记",
        }),
      );
      expect(runResponse.status).toBe(200);
      const { run } = (await runResponse.json()) as {
        run: { id: string; status: string };
      };
      expect(run.status).toBe("draft");

      const transitionResponse = await transitionRoute.POST(
        jsonRequest(`/api/workflows/runs/${run.id}/transition`, "POST", {
          action: "start",
        }),
        { params: Promise.resolve({ id: run.id }) },
      );
      expect(transitionResponse.status).toBe(200);
      const transitioned = (await transitionResponse.json()) as {
        run: { status: string };
      };
      expect(transitioned.run.status).toBe("running");

      const listResponse = await listRoute.GET();
      expect(listResponse.status).toBe(200);
      const listed = (await listResponse.json()) as {
        templates: Array<{ id: string; name: string }>;
        runs: Array<{ steps: unknown[] }>;
      };
      expect(listed.templates).toHaveLength(5);
      expect(listed.templates[0]).toMatchObject({
        id: template.id,
        name: "公众号周更",
      });
      expect(listed.templates.map((item) => item.name)).toEqual([
        "公众号周更",
        "公众号自动发布流程",
        "公众号浏览器发布流程",
        "公众号远程 API 发布流程",
        "公众号贴图发布流程",
      ]);
      expect(listed.runs).toHaveLength(1);
      expect(listed.runs[0]!.steps).toHaveLength(5);
    } finally {
      cleanup();
    }
  });

  it("rejects invalid template input", async () => {
    const { database, cleanup } = createTestDatabase();
    authContext.database = database;
    try {
      const templatesRoute = await import("@/app/api/workflows/templates/route");
      const response = await templatesRoute.POST(
        jsonRequest("/api/workflows/templates", "POST", { name: "" }),
      );
      expect(response.status).toBe(400);
    } finally {
      cleanup();
    }
  });

  it("allows trusted non-browser requests for route tests", async () => {
    const { database, cleanup } = createTestDatabase();
    authContext.database = database;
    try {
      const templatesRoute = await import("@/app/api/workflows/templates/route");
      const response = await templatesRoute.POST(
        new Request("http://127.0.0.1:3000/api/workflows/templates", {
          method: "POST",
          headers: {
            host: "127.0.0.1:3000",
            "content-type": "application/json",
            [trustedNonBrowserRequestHeader]: trustedNonBrowserRequestValue,
          },
          body: JSON.stringify({ name: "脚本创建流程" }),
        }),
      );
      expect(response.status).toBe(200);
    } finally {
      cleanup();
    }
  });
});
