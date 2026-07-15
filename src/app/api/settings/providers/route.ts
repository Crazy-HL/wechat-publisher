import { join } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import {
  imageProviderSettingsSchema,
  textProviderSettingsSchema,
  type ImageProviderSettings,
  type TextProviderSettings,
} from "@/modules/settings/schemas";

const config = {
  machineKeyPath: join(process.cwd(), "data", "machine.key"),
};

const textNamespace = "ai.text";
const imageNamespace = "ai.image";
const settingsKey = "settings";
const apiKey = "apiKey";

const textInputSchema = textProviderSettingsSchema.omit({ apiKey: true }).extend({
  apiKey: z.string().min(1).max(8192).optional(),
});
const imageInputSchema = imageProviderSettingsSchema
  .omit({ apiKey: true })
  .extend({ apiKey: z.string().min(1).max(8192).optional() });
const providerInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), settings: textInputSchema }),
  z.object({ kind: z.literal("image"), settings: imageInputSchema }),
]);

type StoredTextSettings = Omit<TextProviderSettings, "apiKey">;
type StoredImageSettings = Omit<ImageProviderSettings, "apiKey">;

function publicSettings<T extends object>(
  settings: T | null,
  hasApiKey: boolean,
): (T & { hasApiKey: boolean }) | null {
  return settings ? { ...settings, hasApiKey } : null;
}

async function loadSettings() {
  const { database } = await createServerAuthContext();
  const service = await createMachineSettingsService(
    database,
    config.machineKeyPath,
  );
  const [text, textSecret, image, imageSecret] = await Promise.all([
    service.getJson<StoredTextSettings>(textNamespace, settingsKey),
    service.getSecret(textNamespace, apiKey),
    service.getJson<StoredImageSettings>(imageNamespace, settingsKey),
    service.getSecret(imageNamespace, apiKey),
  ]);
  return {
    service,
    text: publicSettings(text, textSecret !== null),
    image: publicSettings(image, imageSecret !== null),
  };
}

export async function GET() {
  try {
    const { text, image } = await loadSettings();
    return NextResponse.json({ text, image });
  } catch {
    return NextResponse.json(
      { error: "Unable to load provider settings" },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  try {
    const input = providerInputSchema.parse(await request.json());
    const { service } = await loadSettings();
    const namespace = input.kind === "text" ? textNamespace : imageNamespace;
    const storedApiKey =
      input.settings.apiKey ?? (await service.getSecret(namespace, apiKey));
    if (!storedApiKey) {
      throw new Error("Provider API key is required");
    }

    if (input.kind === "text") {
      const parsed = textProviderSettingsSchema.parse({
        ...input.settings,
        apiKey: storedApiKey,
      });
      const { apiKey: secret, ...settings } = parsed;
      await service.setJson(namespace, settingsKey, settings);
      if (input.settings.apiKey) {
        await service.setSecret(namespace, apiKey, secret);
      }
      return NextResponse.json({
        kind: input.kind,
        settings: { ...settings, hasApiKey: true },
      });
    }

    const parsed = imageProviderSettingsSchema.parse({
      ...input.settings,
      apiKey: storedApiKey,
    });
    const { apiKey: secret, ...settings } = parsed;
    await service.setJson(namespace, settingsKey, settings);
    if (input.settings.apiKey) {
      await service.setSecret(namespace, apiKey, secret);
    }
    return NextResponse.json({
      kind: input.kind,
      settings: { ...settings, hasApiKey: true },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to save provider settings" },
      { status: 400 },
    );
  }
}
