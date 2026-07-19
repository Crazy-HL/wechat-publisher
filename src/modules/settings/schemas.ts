import { z } from "zod";

function urlHasCredentials(value: string): boolean {
  const schemeSeparator = value.indexOf("://");
  if (schemeSeparator < 0) {
    return false;
  }
  const authority = value
    .slice(schemeSeparator + 3)
    .split(/[/?#]/, 1)[0];
  return authority?.includes("@") === true;
}

export const providerBaseUrlSchema = z.string().min(1).superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: "custom", message: "Invalid provider base URL" });
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    context.addIssue({ code: "custom", message: "Provider URL must use HTTP or HTTPS" });
  }
  if (url.username || url.password || urlHasCredentials(value)) {
    context.addIssue({ code: "custom", message: "Provider URL must not include credentials" });
  }
  if (url.search || url.href.includes("?")) {
    context.addIssue({ code: "custom", message: "Provider URL must not include a query" });
  }
  if (url.hash || url.href.includes("#")) {
    context.addIssue({ code: "custom", message: "Provider URL must not include a fragment" });
  }
});

export const textProviderSettingsSchema = z.object({
  baseUrl: providerBaseUrlSchema,
  apiKey: z.string().min(1),
  model: z.string().min(1),
  temperature: z.number().min(0).max(2).default(0.7),
  maxOutputTokens: z.number().int().positive().default(8000),
  timeoutMs: z.number().int().min(1000).max(120000).default(30000),
});

export const imageProviderSettingsSchema = z.object({
  baseUrl: providerBaseUrlSchema,
  apiKey: z.string().min(1),
  model: z.string().min(1),
  size: z.string().min(1).default("1536x1024"),
  quality: z.string().min(1).default("high"),
  timeoutMs: z.number().int().min(1000).max(180000).default(90000),
});

export const textProviderPublicSettingsSchema = textProviderSettingsSchema.omit(
  { apiKey: true },
);
export const imageProviderPublicSettingsSchema =
  imageProviderSettingsSchema.omit({ apiKey: true });

export const optionalProviderApiKeySchema = z
  .string()
  .max(8192)
  .transform((value) => (value === "" ? undefined : value))
  .optional();

export const textProviderSaveSchema = textProviderPublicSettingsSchema.extend({
  apiKey: optionalProviderApiKeySchema,
});
export const imageProviderSaveSchema = imageProviderPublicSettingsSchema.extend({
  apiKey: optionalProviderApiKeySchema,
});

export const wechatPublishingMethodSchema = z.enum(["browser", "api", "remote-api"]);
export const wechatPublishingSettingsSchema = z.object({
  publishMethod: wechatPublishingMethodSchema.default("browser"),
  appId: z.string().trim().max(200).default(""),
  appSecret: z.string().trim().max(8192).default(""),
});
export const wechatPublishingPublicSettingsSchema = wechatPublishingSettingsSchema.omit({
  appSecret: true,
});
export const optionalWechatAppSecretSchema = z
  .string()
  .max(8192)
  .transform((value) => (value.trim() === "" ? undefined : value.trim()))
  .optional();
export const wechatPublishingSaveSchema = wechatPublishingPublicSettingsSchema.extend({
  appSecret: optionalWechatAppSecretSchema,
});

export type TextProviderSaveInput = z.input<typeof textProviderSaveSchema>;
export type ImageProviderSaveInput = z.input<typeof imageProviderSaveSchema>;
export type WechatPublishingSaveInput = z.input<typeof wechatPublishingSaveSchema>;

export type TextProviderSettings = z.infer<
  typeof textProviderSettingsSchema
>;
export type ImageProviderSettings = z.infer<
  typeof imageProviderSettingsSchema
>;
export type WechatPublishingSettings = z.infer<
  typeof wechatPublishingSettingsSchema
>;

export type TextProviderSettingsInput = z.input<
  typeof textProviderSettingsSchema
>;
export type ImageProviderSettingsInput = z.input<
  typeof imageProviderSettingsSchema
>;
export type WechatPublishingSettingsInput = z.input<
  typeof wechatPublishingSettingsSchema
>;
