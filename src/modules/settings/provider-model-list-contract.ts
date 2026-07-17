import { z } from "zod";
import { providerTestErrorCodeSchema } from "./provider-test-contract";

export const providerModelListKindSchema = z.enum(["text", "image"]);
export type ProviderModelListKind = z.infer<typeof providerModelListKindSchema>;

export const providerModelListErrorCodeSchema = providerTestErrorCodeSchema;
export type ProviderModelListErrorCode = z.infer<
  typeof providerModelListErrorCodeSchema
>;

const latencySchema = z.number().finite().int().nonnegative();
const modelIdSchema = z.string().trim().min(1).max(512);
const ownedBySchema = z.string().trim().min(1).max(256);

const providerModelSchema = z.object({
  id: modelIdSchema,
  ownedBy: ownedBySchema.optional(),
});

const successSchema = z.object({
  ok: z.literal(true),
  kind: providerModelListKindSchema,
  latencyMs: latencySchema,
  models: z.array(providerModelSchema).max(1000),
});

const failureSchema = z.object({
  ok: z.literal(false),
  kind: providerModelListKindSchema,
  code: providerModelListErrorCodeSchema,
  message: z.string().min(1).max(500),
  suggestion: z.string().min(1).max(500),
  latencyMs: latencySchema.optional(),
});

export const providerModelListResultSchema = z.union([
  successSchema,
  failureSchema,
]);

export type ProviderListedModel = z.infer<typeof providerModelSchema>;
export type ProviderModelListSuccess = z.infer<typeof successSchema>;
export type ProviderModelListFailure = z.infer<typeof failureSchema>;
export type ProviderModelListResult = z.infer<
  typeof providerModelListResultSchema
>;

export function parseProviderModelListResult(
  value: unknown,
): ProviderModelListResult | null {
  const parsed = providerModelListResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
