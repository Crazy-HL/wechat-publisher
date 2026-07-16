import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { providerTestKindSchema } from "@/modules/settings/provider-test-contract";
import {
  createProviderTestFailure,
  testImageProvider,
  testTextProvider,
} from "@/modules/settings/provider-test";
import {
  imageProviderSaveSchema,
  imageProviderSettingsSchema,
  textProviderSaveSchema,
  textProviderSettingsSchema,
} from "@/modules/settings/schemas";
import { guardMutationRequest } from "@/modules/security/mutation-request";

const apiKey = "apiKey";
const testInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), settings: textProviderSaveSchema }),
  z.object({ kind: z.literal("image"), settings: imageProviderSaveSchema }),
]);

function invalidRequest() {
  return NextResponse.json(
    { error: "Invalid provider test request" },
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
  const kindResult = providerTestKindSchema.safeParse(rawKind);
  if (!kindResult.success) {
    return invalidRequest();
  }
  const kind = kindResult.data;

  try {
    const input = testInputSchema.parse(raw);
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
        createProviderTestFailure({ kind, code: "INVALID_SETTINGS" }),
        { status: 400 },
      );
    }

    if (input.kind === "text") {
      const settings = textProviderSettingsSchema.parse({
        ...input.settings,
        apiKey: storedApiKey,
      });
      return NextResponse.json(await testTextProvider(settings));
    }

    const settings = imageProviderSettingsSchema.parse({
      ...input.settings,
      apiKey: storedApiKey,
    });
    return NextResponse.json(await testImageProvider(settings));
  } catch {
    return NextResponse.json(
      createProviderTestFailure({ kind, code: "INVALID_SETTINGS" }),
      { status: 400 },
    );
  }
}
