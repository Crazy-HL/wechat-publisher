import {
  imageProviderSettingsSchema,
  textProviderSettingsSchema,
} from "./schemas";
import type { SettingsService } from "./service";

export async function providerIsConfigured(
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
        ? textProviderSettingsSchema
        : imageProviderSettingsSchema;
    const publicSettings =
      typeof settings === "object" && settings !== null ? settings : {};

    return schema.safeParse({ ...publicSettings, apiKey }).success;
  } catch {
    return false;
  }
}
