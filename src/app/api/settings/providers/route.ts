import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import type { SettingsService } from "@/modules/settings/service";
import {
  imageProviderPublicSettingsSchema,
  imageProviderSaveSchema,
  textProviderPublicSettingsSchema,
  textProviderSaveSchema,
} from "@/modules/settings/schemas";

const textNamespace = "ai.text";
const imageNamespace = "ai.image";
const settingsKey = "settings";
const apiKey = "apiKey";

const providerInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), settings: textProviderSaveSchema }),
  z.object({ kind: z.literal("image"), settings: imageProviderSaveSchema }),
]);

function publicTextSettings(settings: unknown, hasApiKey: boolean) {
  return settings === null
    ? null
    : {
        ...textProviderPublicSettingsSchema.parse(settings),
        hasApiKey,
      };
}

function publicImageSettings(settings: unknown, hasApiKey: boolean) {
  return settings === null
    ? null
    : {
        ...imageProviderPublicSettingsSchema.parse(settings),
        hasApiKey,
      };
}

async function createProviderSettingsService() {
  const { database } = await createServerAuthContext();
  return createMachineSettingsService(
    database,
    createRuntimePaths().machineKeyPath,
  );
}

async function loadTextSettings(service: SettingsService) {
  try {
    const [settings, secret] = await Promise.all([
      service.getJson<unknown>(textNamespace, settingsKey),
      service.getSecret(textNamespace, apiKey),
    ]);
    return publicTextSettings(settings, secret !== null);
  } catch {
    return null;
  }
}

async function loadImageSettings(service: SettingsService) {
  try {
    const [settings, secret] = await Promise.all([
      service.getJson<unknown>(imageNamespace, settingsKey),
      service.getSecret(imageNamespace, apiKey),
    ]);
    return publicImageSettings(settings, secret !== null);
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const service = await createProviderSettingsService();
    const [text, image] = await Promise.all([
      loadTextSettings(service),
      loadImageSettings(service),
    ]);
    return NextResponse.json({ text, image });
  } catch {
    return NextResponse.json(
      { error: "Unable to load provider settings" },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = providerInputSchema.parse(await request.json());
    const service = await createProviderSettingsService();
    const settings =
      input.kind === "text"
        ? await service.saveTextProvider(input.settings)
        : await service.saveImageProvider(input.settings);
    return NextResponse.json({ kind: input.kind, settings });
  } catch {
    return NextResponse.json(
      { error: "Unable to save provider settings" },
      { status: 400 },
    );
  }
}
