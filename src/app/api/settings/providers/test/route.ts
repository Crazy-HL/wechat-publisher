import { join } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import {
  testImageProvider,
  testTextProvider,
} from "@/modules/settings/provider-test";
import {
  imageProviderPublicSettingsSchema,
  imageProviderSettingsSchema,
  optionalProviderApiKeySchema,
  textProviderPublicSettingsSchema,
  textProviderSettingsSchema,
} from "@/modules/settings/schemas";

const config = {
  machineKeyPath: join(process.cwd(), "data", "machine.key"),
};

const apiKey = "apiKey";
const textInputSchema = textProviderPublicSettingsSchema.extend({
  apiKey: optionalProviderApiKeySchema,
});
const imageInputSchema = imageProviderPublicSettingsSchema.extend({
  apiKey: optionalProviderApiKeySchema,
});
const testInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), settings: textInputSchema }),
  z.object({ kind: z.literal("image"), settings: imageInputSchema }),
]);

export async function POST(request: Request) {
  try {
    const input = testInputSchema.parse(await request.json());
    const { database } = await createServerAuthContext();
    const service = await createMachineSettingsService(
      database,
      config.machineKeyPath,
    );
    const namespace = input.kind === "text" ? "ai.text" : "ai.image";
    const storedApiKey =
      input.settings.apiKey ?? (await service.getSecret(namespace, apiKey));
    if (!storedApiKey) {
      throw new Error("Provider API key is required");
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
      {
        ok: false,
        code: "INVALID_SETTINGS",
        message: "Provider settings are invalid",
      },
      { status: 400 },
    );
  }
}
