import { z } from "zod";

export const textProviderSettingsSchema = z.object({
  baseUrl: z.url(),
  apiKey: z.string().min(1),
  model: z.string().min(1),
  temperature: z.number().min(0).max(2).default(0.7),
  maxOutputTokens: z.number().int().positive().default(8000),
  timeoutMs: z.number().int().min(1000).max(120000).default(30000),
});

export const imageProviderSettingsSchema = z.object({
  baseUrl: z.url(),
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

export type TextProviderSettings = z.infer<
  typeof textProviderSettingsSchema
>;
export type ImageProviderSettings = z.infer<
  typeof imageProviderSettingsSchema
>;

export type TextProviderSettingsInput = z.input<
  typeof textProviderSettingsSchema
>;
export type ImageProviderSettingsInput = z.input<
  typeof imageProviderSettingsSchema
>;
