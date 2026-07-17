import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { providerModelListKindSchema } from "@/modules/settings/provider-model-list-contract";
import {
  createProviderModelListFailure,
  listProviderModels,
} from "@/modules/settings/provider-model-list";
import {
  optionalProviderApiKeySchema,
  providerBaseUrlSchema,
} from "@/modules/settings/schemas";
import { guardMutationRequest } from "@/modules/security/mutation-request";

const apiKey = "apiKey";

const textModelListSettingsSchema = z.object({
  baseUrl: providerBaseUrlSchema,
  apiKey: optionalProviderApiKeySchema,
  timeoutMs: z.number().int().min(1000).max(120000).default(30000),
});

const imageModelListSettingsSchema = z.object({
  baseUrl: providerBaseUrlSchema,
  apiKey: optionalProviderApiKeySchema,
  timeoutMs: z.number().int().min(1000).max(180000).default(90000),
});

const modelListInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), settings: textModelListSettingsSchema }),
  z.object({ kind: z.literal("image"), settings: imageModelListSettingsSchema }),
]);

function invalidRequest() {
  return NextResponse.json(
    { error: "Invalid provider model list request" },
    { status: 400 },
  );
}

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return invalidRequest();
  }

  const rawKind =
    typeof raw === "object" && raw !== null && "kind" in raw
      ? (raw as { kind?: unknown }).kind
      : undefined;
  const kindResult = providerModelListKindSchema.safeParse(rawKind);
  if (!kindResult.success) {
    return invalidRequest();
  }
  const kind = kindResult.data;

  try {
    const input = modelListInputSchema.parse(raw);
    const { database } = await createServerAuthContext();
    const service = await createMachineSettingsService(
      database,
      createRuntimePaths().machineKeyPath,
    );
    const namespace = kind === "text" ? "ai.text" : "ai.image";
    const storedApiKey =
      input.settings.apiKey ?? (await service.getSecret(namespace, apiKey));
    if (!storedApiKey) {
      return NextResponse.json(
        createProviderModelListFailure({ kind, code: "INVALID_SETTINGS" }),
        { status: 400 },
      );
    }

    return NextResponse.json(
      await listProviderModels({
        kind: input.kind,
        baseUrl: input.settings.baseUrl,
        apiKey: storedApiKey,
        timeoutMs: input.settings.timeoutMs,
      }),
    );
  } catch {
    return NextResponse.json(
      createProviderModelListFailure({ kind, code: "INVALID_SETTINGS" }),
      { status: 400 },
    );
  }
}
