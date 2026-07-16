import { z } from "zod";

export const providerTestKindSchema = z.enum(["text", "image"]);
export type ProviderTestKind = z.infer<typeof providerTestKindSchema>;

export const providerTestErrorCodeSchema = z.enum([
  "HTTP_400",
  "HTTP_401",
  "HTTP_403",
  "HTTP_404",
  "HTTP_429",
  "HTTP_500",
  "HTTP_503",
  "TIMEOUT",
  "NETWORK_ERROR",
  "INVALID_RESPONSE",
  "INVALID_SETTINGS",
  "PROVIDER_ERROR",
]);
export type ProviderTestErrorCode = z.infer<
  typeof providerTestErrorCodeSchema
>;

const safeHttpImageUrlSchema = z.string().min(1).superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: "custom", message: "Invalid image URL" });
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    context.addIssue({ code: "custom", message: "Invalid image URL protocol" });
  }
  if (url.username || url.password || url.hash || url.href.includes("#")) {
    context.addIssue({ code: "custom", message: "Unsafe image URL" });
  }
});

const maxImageDataUrlLength = 16 * 1024 * 1024 + 64;
const imageDataUrlSchema = z
  .string()
  .max(maxImageDataUrlLength)
  .regex(
    /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/,
    "Invalid image data URL",
  );

const latencySchema = z.number().finite().int().nonnegative();
const modelSchema = z.string().trim().min(1).max(512);
const dimensionSchema = z.number().int().positive().max(100_000);

const textSuccessSchema = z.object({
  ok: z.literal(true),
  kind: z.literal("text"),
  model: modelSchema,
  latencyMs: latencySchema,
  preview: z.object({
    text: z.string().min(1).max(200),
    truncated: z.boolean(),
  }),
});

const imageSuccessSchema = z.object({
  ok: z.literal(true),
  kind: z.literal("image"),
  model: modelSchema,
  latencyMs: latencySchema,
  preview: z.discriminatedUnion("source", [
    z.object({
      source: z.literal("url"),
      src: safeHttpImageUrlSchema,
      width: dimensionSchema.optional(),
      height: dimensionSchema.optional(),
    }),
    z.object({
      source: z.literal("data-url"),
      src: imageDataUrlSchema,
      width: dimensionSchema.optional(),
      height: dimensionSchema.optional(),
    }),
  ]),
});

const failureSchema = z.object({
  ok: z.literal(false),
  kind: providerTestKindSchema,
  model: modelSchema.optional(),
  code: providerTestErrorCodeSchema,
  message: z.string().min(1).max(500),
  suggestion: z.string().min(1).max(500),
  latencyMs: latencySchema.optional(),
});

export const providerTestResultSchema = z.union([
  textSuccessSchema,
  imageSuccessSchema,
  failureSchema,
]);

export type ProviderTestSuccess =
  | z.infer<typeof textSuccessSchema>
  | z.infer<typeof imageSuccessSchema>;
export type ProviderTestFailure = z.infer<typeof failureSchema>;
export type ProviderTestResult = z.infer<typeof providerTestResultSchema>;

export function parseProviderTestResult(value: unknown): ProviderTestResult | null {
  const parsed = providerTestResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
