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

type ImageFormat = "png" | "jpeg" | "webp" | "gif";

const maxImageDataUrlLength = 16 * 1024 * 1024 + 64;
const imageDataUrlPattern =
  /^data:image\/(png|jpeg|webp|gif);base64,(.*)$/;
const strictBase64Pattern =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function decodeStrictBase64(value: string): string | null {
  if (!value || !strictBase64Pattern.test(value)) {
    return null;
  }

  try {
    const decoded = atob(value);
    return btoa(decoded) === value ? decoded : null;
  } catch {
    return null;
  }
}

function hasByteSignature(value: string, signature: readonly number[]): boolean {
  return (
    value.length >= signature.length &&
    signature.every((byte, index) => value.charCodeAt(index) === byte)
  );
}

function detectImageFormat(value: string): ImageFormat | null {
  if (hasByteSignature(value, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "png";
  }
  if (hasByteSignature(value, [0xff, 0xd8, 0xff])) {
    return "jpeg";
  }
  if (value.startsWith("GIF87a") || value.startsWith("GIF89a")) {
    return "gif";
  }
  if (value.startsWith("RIFF") && value.slice(8, 12) === "WEBP") {
    return "webp";
  }
  return null;
}

const imageDataUrlSchema = z
  .string()
  .max(maxImageDataUrlLength)
  .superRefine((value, context) => {
    if (value.length > maxImageDataUrlLength) {
      return;
    }

    const match = imageDataUrlPattern.exec(value);
    if (!match) {
      context.addIssue({ code: "custom", message: "Invalid image data URL" });
      return;
    }

    const declaredFormat = match[1] as ImageFormat;
    const decoded = decodeStrictBase64(match[2] ?? "");
    if (decoded === null) {
      context.addIssue({ code: "custom", message: "Invalid image Base64" });
      return;
    }

    const detectedFormat = detectImageFormat(decoded);
    if (detectedFormat === null) {
      context.addIssue({ code: "custom", message: "Invalid image signature" });
      return;
    }
    if (detectedFormat !== declaredFormat) {
      context.addIssue({ code: "custom", message: "Image MIME type mismatch" });
    }
  });

function hasAtMostCodePoints(value: string, maximum: number): boolean {
  let count = 0;
  const codePoints = value[Symbol.iterator]();
  while (!codePoints.next().done) {
    count += 1;
    if (count > maximum) {
      return false;
    }
  }
  return true;
}

const latencySchema = z.number().finite().int().nonnegative();
const modelSchema = z.string().trim().min(1).max(512);
const dimensionSchema = z.number().int().positive().max(100_000);

const textSuccessSchema = z.object({
  ok: z.literal(true),
  kind: z.literal("text"),
  model: modelSchema,
  latencyMs: latencySchema,
  preview: z.object({
    text: z
      .string()
      .min(1)
      .refine((value) => hasAtMostCodePoints(value, 200), {
        message: "Text preview must contain at most 200 Unicode code points",
      }),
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
