import { z } from "zod";
import {
  decodeCanonicalBase64,
  verifyRasterImage,
  type RasterImageMime,
} from "./image-data-verifier";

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
const supportedImageMimes: readonly RasterImageMime[] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];

function parseImageDataUrl(
  value: string,
): { mime: RasterImageMime; base64: string } | null {
  if (value.length > maxImageDataUrlLength) {
    return null;
  }
  for (const mime of supportedImageMimes) {
    const prefix = `data:${mime};base64,`;
    if (value.startsWith(prefix)) {
      return { mime, base64: value.slice(prefix.length) };
    }
  }
  return null;
}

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

const urlImagePreviewSchema = z
  .object({
    source: z.literal("url"),
    src: safeHttpImageUrlSchema,
    width: dimensionSchema.optional(),
    height: dimensionSchema.optional(),
  })
  .superRefine((value, context) => {
    if ((value.width === undefined) !== (value.height === undefined)) {
      context.addIssue({
        code: "custom",
        message: "Image URL dimensions must be supplied together",
      });
    }
  });

const dataUrlImagePreviewSchema = z
  .object({
    source: z.literal("data-url"),
    src: z.string().max(maxImageDataUrlLength),
    width: dimensionSchema,
    height: dimensionSchema,
  })
  .superRefine((value, context) => {
    const parsed = parseImageDataUrl(value.src);
    if (parsed === null) {
      context.addIssue({ code: "custom", message: "Invalid image data URL" });
      return;
    }
    const bytes = decodeCanonicalBase64(parsed.base64);
    const verified = bytes === null ? null : verifyRasterImage(bytes);
    if (verified === null) {
      context.addIssue({ code: "custom", message: "Invalid raster image data" });
      return;
    }
    if (verified.mime !== parsed.mime) {
      context.addIssue({ code: "custom", message: "Image MIME type mismatch" });
    }
    if (verified.width !== value.width || verified.height !== value.height) {
      context.addIssue({ code: "custom", message: "Image dimensions mismatch" });
    }
  });

const imageSuccessSchema = z.object({
  ok: z.literal(true),
  kind: z.literal("image"),
  model: modelSchema,
  latencyMs: latencySchema,
  preview: z.discriminatedUnion("source", [
    urlImagePreviewSchema,
    dataUrlImagePreviewSchema,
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
