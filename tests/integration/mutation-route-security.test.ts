// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/modules/auth/server-context", () => ({
  createServerAuthContext: vi
    .fn()
    .mockRejectedValue(new Error("mutation guard was bypassed")),
}));

const jsonBodyByRoute = {
  bootstrap: { password: "a secure local password" },
  login: { password: "a secure local password" },
  changePassword: {
    currentPassword: "a secure local password",
    nextPassword: "a newer secure local password",
  },
  providerSave: {
    kind: "text",
    settings: {
      baseUrl: "https://provider.example/v1",
      apiKey: "secret",
      model: "model",
      temperature: 0.2,
      maxOutputTokens: 512,
      timeoutMs: 5000,
    },
  },
  providerTest: {
    kind: "text",
    settings: {
      baseUrl: "https://provider.example/v1",
      apiKey: "secret",
      model: "model",
      temperature: 0.2,
      maxOutputTokens: 512,
      timeoutMs: 5000,
    },
  },
  providerModels: {
    kind: "text",
    settings: {
      baseUrl: "https://provider.example/v1",
      apiKey: "secret",
      model: "model",
      temperature: 0.2,
      maxOutputTokens: 512,
      timeoutMs: 5000,
    },
  },
  brandSave: {
    name: "Product Notes",
    audience: "Builders",
    positioning: "Practical product work",
    tone: "Clear",
    columns: ["Notes"],
    keywords: ["product"],
    forbiddenPhrases: [],
    defaultAuthor: "Editor",
    defaultTheme: "warm",
    defaultColor: "#c85f36",
  },
  workflowTemplateCreate: { name: "日更流程" },
  workflowTemplateUpdate: { name: "更新流程" },
  workflowRunCreate: { templateId: "template-id", title: "测试文章" },
  workflowTransition: { action: "start" },
} as const;

type JsonRouteName = keyof typeof jsonBodyByRoute;
type Route = {
  name: JsonRouteName | "logout";
  path: string;
  body?: unknown;
  invoke(request: Request): Promise<Response>;
};

const routes: Route[] = [];

beforeAll(async () => {
  const [
    bootstrap,
    login,
    changePassword,
    logout,
    providers,
    providerTest,
    providerModels,
    brand,
    workflowTemplates,
    workflowTemplateUpdate,
    workflowRuns,
    workflowTransition,
  ] = await Promise.all([
    import("@/app/api/auth/bootstrap/route"),
    import("@/app/api/auth/login/route"),
    import("@/app/api/auth/change-password/route"),
    import("@/app/api/auth/logout/route"),
    import("@/app/api/settings/providers/route"),
    import("@/app/api/settings/providers/test/route"),
    import("@/app/api/settings/providers/models/route"),
    import("@/app/api/settings/brand/route"),
    import("@/app/api/workflows/templates/route"),
    import("@/app/api/workflows/templates/[id]/route"),
    import("@/app/api/workflows/runs/route"),
    import("@/app/api/workflows/runs/[id]/transition/route"),
  ]);

  routes.push(
    {
      name: "bootstrap",
      path: "/api/auth/bootstrap",
      body: jsonBodyByRoute.bootstrap,
      invoke: bootstrap.POST,
    },
    {
      name: "login",
      path: "/api/auth/login",
      body: jsonBodyByRoute.login,
      invoke: login.POST,
    },
    {
      name: "changePassword",
      path: "/api/auth/change-password",
      body: jsonBodyByRoute.changePassword,
      invoke: changePassword.POST,
    },
    {
      name: "logout",
      path: "/api/auth/logout",
      invoke: logout.POST,
    },
    {
      name: "providerSave",
      path: "/api/settings/providers",
      body: jsonBodyByRoute.providerSave,
      invoke: providers.PUT,
    },
    {
      name: "providerTest",
      path: "/api/settings/providers/test",
      body: jsonBodyByRoute.providerTest,
      invoke: providerTest.POST,
    },
    {
      name: "providerModels",
      path: "/api/settings/providers/models",
      body: jsonBodyByRoute.providerModels,
      invoke: providerModels.POST,
    },
    {
      name: "brandSave",
      path: "/api/settings/brand",
      body: jsonBodyByRoute.brandSave,
      invoke: brand.PUT,
    },
    {
      name: "workflowTemplateCreate",
      path: "/api/workflows/templates",
      body: jsonBodyByRoute.workflowTemplateCreate,
      invoke: workflowTemplates.POST,
    },
    {
      name: "workflowTemplateUpdate",
      path: "/api/workflows/templates/template-id",
      body: jsonBodyByRoute.workflowTemplateUpdate,
      invoke: (request) =>
        workflowTemplateUpdate.PUT(request, {
          params: Promise.resolve({ id: "template-id" }),
        }),
    },
    {
      name: "workflowRunCreate",
      path: "/api/workflows/runs",
      body: jsonBodyByRoute.workflowRunCreate,
      invoke: workflowRuns.POST,
    },
    {
      name: "workflowTransition",
      path: "/api/workflows/runs/run-id/transition",
      body: jsonBodyByRoute.workflowTransition,
      invoke: (request) =>
        workflowTransition.POST(request, {
          params: Promise.resolve({ id: "run-id" }),
        }),
    },
  );
});

function mutationRequest(
  route: Route,
  headers: Record<string, string>,
  body = route.body,
) {
  return new Request(`http://127.0.0.1:3000${route.path}`, {
    method:
      route.name === "providerSave" ||
      route.name === "brandSave" ||
      route.name === "workflowTemplateUpdate"
        ? "PUT"
        : "POST",
    headers: {
      host: "127.0.0.1:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("Phase 1 mutation route security", () => {
  it.each([
    "bootstrap",
    "login",
    "changePassword",
    "logout",
    "providerSave",
    "providerTest",
    "providerModels",
    "brandSave",
    "workflowTemplateCreate",
    "workflowTemplateUpdate",
    "workflowRunCreate",
    "workflowTransition",
  ] as const)("rejects a foreign Origin before the %s mutation", async (name) => {
    const route = routes.find((candidate) => candidate.name === name)!;
    const response = await route.invoke(
      mutationRequest(route, { origin: "https://foreign.example" }),
    );

    expect(response.status).toBe(403);
  });

  it.each([
    "bootstrap",
    "login",
    "changePassword",
    "providerSave",
    "providerTest",
    "providerModels",
    "brandSave",
    "workflowTemplateCreate",
    "workflowTemplateUpdate",
    "workflowRunCreate",
    "workflowTransition",
  ] as const)("requires application/json on the %s mutation", async (name) => {
    const route = routes.find((candidate) => candidate.name === name)!;
    const response = await route.invoke(
      mutationRequest(route, {
        origin: "http://127.0.0.1:3000",
        "content-type": "text/plain",
      }),
    );

    expect(response.status).toBe(415);
  });

  it("keeps logout bodyless", async () => {
    const route = routes.find((candidate) => candidate.name === "logout")!;
    const response = await route.invoke(
      mutationRequest(
        route,
        {
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
        },
        {},
      ),
    );

    expect(response.status).toBe(415);
  });

  it("rejects a foreign Host before a provider save", async () => {
    const route = routes.find((candidate) => candidate.name === "providerSave")!;
    const response = await route.invoke(
      mutationRequest(route, {
        host: "publisher.example:3000",
        origin: "http://publisher.example:3000",
      }),
    );

    expect(response.status).toBe(403);
  });
});
