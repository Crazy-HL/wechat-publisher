import { z } from "zod";
import { providerBaseUrlSchema } from "./schemas";
import type {
  ProviderListedModel,
  ProviderModelListErrorCode,
  ProviderModelListFailure,
  ProviderModelListKind,
  ProviderModelListResult,
} from "./provider-model-list-contract";
import { providerModelListKindSchema } from "./provider-model-list-contract";

type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

type ProviderModelListInput = {
  kind: ProviderModelListKind;
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
};

const providerErrorCopy: Record<
  ProviderModelListErrorCode,
  { message: string; suggestion: string }
> = {
  HTTP_400: {
    message: "供应商拒绝了模型列表请求。",
    suggestion: "核对 Base URL，并确认该供应商支持 OpenAI 兼容的 /models 接口。",
  },
  HTTP_401: {
    message: "API Key 无效、已过期或未被供应商识别。",
    suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
  },
  HTTP_403: {
    message: "API Key 有效，但没有读取模型列表的权限。",
    suggestion: "在供应商后台确认模型列表接口权限或改为手动填写模型名。",
  },
  HTTP_404: {
    message: "没有找到模型列表接口。",
    suggestion: "核对 Base URL 是否应包含 /v1；若供应商不支持 /models，请手动填写模型名。",
  },
  HTTP_429: {
    message: "请求过于频繁、额度不足或账号受限。",
    suggestion: "检查余额与配额，稍后重试，或暂时手动填写模型名。",
  },
  HTTP_500: {
    message: "供应商发生内部错误。",
    suggestion: "稍后重试；持续失败时联系供应商或手动填写模型名。",
  },
  HTTP_503: {
    message: "供应商服务暂不可用，无法读取模型列表。",
    suggestion: "稍后重试；如果持续失败，请在供应商后台复制正确模型名手动填写。",
  },
  TIMEOUT: {
    message: "供应商未在超时时间内返回模型列表。",
    suggestion: "检查网络、Base URL 和供应商状态后重试。",
  },
  NETWORK_ERROR: {
    message: "应用无法连接供应商模型列表接口。",
    suggestion: "检查网络、代理、DNS 和 Base URL。",
  },
  INVALID_RESPONSE: {
    message: "供应商返回的模型列表格式不兼容。",
    suggestion: "确认供应商使用 OpenAI 兼容的 /models 返回格式，或手动填写模型名。",
  },
  INVALID_SETTINGS: {
    message: "Base URL 或 API Key 缺失或非法。",
    suggestion: "补全并修正供应商配置后重新获取模型列表。",
  },
  PROVIDER_ERROR: {
    message: "发生未分类的供应商错误。",
    suggestion: "检查配置后重试；持续失败时手动填写模型名。",
  },
};

const providerModelListInputSchema = z.object({
  kind: providerModelListKindSchema,
  baseUrl: providerBaseUrlSchema,
  apiKey: z.string().trim().min(1).max(8192),
  timeoutMs: z.number().int().min(1000).max(180000),
});

const maxModelCodePoints = 512;
const maxModelCodeUnits = 512;
const maxOwnerCodePoints = 256;
const maxOwnerCodeUnits = 256;
const maxModels = 1000;
const maxModelListResponseBytes = 256 * 1024;

function normalizedLatencyMs(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

function elapsedSince(startedAt: number): number {
  return normalizedLatencyMs(Date.now() - startedAt);
}

function trimBoundedString(
  value: unknown,
  maxCodePoints: number,
  maxCodeUnits: number,
): string | null {
  const source = typeof value === "string" ? value.trim() : "";
  if (!source) {
    return null;
  }

  let result = "";
  let codePoints = 0;
  for (const character of source) {
    if (
      codePoints >= maxCodePoints ||
      result.length + character.length > maxCodeUnits
    ) {
      break;
    }
    result += character;
    codePoints += 1;
  }

  return result || null;
}

function credentialCandidates(apiKey: string): string[] {
  if (!apiKey) {
    return [];
  }
  const bearer = `Bearer ${apiKey}`;
  return [
    apiKey,
    bearer,
    Buffer.from(apiKey, "utf8").toString("base64"),
    Buffer.from(bearer, "utf8").toString("base64"),
  ];
}

function isHexDigit(value: string): boolean {
  return /^[0-9a-f]$/i.test(value);
}

function safelyDecodePercentEncoding(value: string): string {
  let decoded = "";
  let index = 0;
  while (index < value.length) {
    if (
      value[index] !== "%" ||
      index + 2 >= value.length ||
      !isHexDigit(value[index + 1] ?? "") ||
      !isHexDigit(value[index + 2] ?? "")
    ) {
      decoded += value[index];
      index += 1;
      continue;
    }

    const bytes: number[] = [];
    while (
      value[index] === "%" &&
      index + 2 < value.length &&
      isHexDigit(value[index + 1] ?? "") &&
      isHexDigit(value[index + 2] ?? "")
    ) {
      bytes.push(Number.parseInt(value.slice(index + 1, index + 3), 16));
      index += 3;
    }
    decoded += Buffer.from(bytes).toString("utf8");
  }
  return decoded;
}

function reflectsCredential(value: string, apiKey: string): boolean {
  const candidates = credentialCandidates(apiKey);
  if (candidates.length === 0) {
    return false;
  }

  const values = [value];
  const percentDecoded = safelyDecodePercentEncoding(value);
  if (percentDecoded !== value) {
    values.push(percentDecoded);
  }

  return values.some((candidateValue) =>
    candidates.some((credential) => candidateValue.includes(credential)),
  );
}

export function createProviderModelListFailure(input: {
  kind: ProviderModelListKind;
  code: ProviderModelListErrorCode;
  latencyMs?: number;
}): ProviderModelListFailure {
  const copy = providerErrorCopy[input.code];
  const latencyMs =
    input.latencyMs === undefined
      ? undefined
      : normalizedLatencyMs(input.latencyMs);
  return {
    ok: false,
    kind: input.kind,
    code: input.code,
    message: copy.message,
    suggestion: copy.suggestion,
    ...(latencyMs === undefined ? {} : { latencyMs }),
  };
}

function mapHttpStatus(status: number): ProviderModelListErrorCode {
  switch (status) {
    case 400:
    case 401:
    case 403:
    case 404:
    case 429:
    case 500:
    case 503:
      return `HTTP_${status}`;
    default:
      return "PROVIDER_ERROR";
  }
}

function endpoint(baseUrl: string, path: string): string {
  const url = new URL(baseUrl);
  const basePath = url.pathname.replace(/\/+$/, "");
  const endpointPath = path.replace(/^\/+/, "");
  url.pathname = `${basePath}/${endpointPath}`;
  return url.toString();
}

function hasJsonContentType(response: Response): boolean {
  const mediaType = response.headers
    .get("content-type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase();
  return (
    mediaType === "application/json" ||
    (mediaType?.startsWith("application/") === true &&
      mediaType.endsWith("+json"))
  );
}

async function cancelResponseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Best-effort cancellation only.
  }
}

type BoundedJsonResult = { ok: true; value: unknown } | { ok: false };

async function readBoundedJson(
  response: Response,
  maxBytes: number,
): Promise<BoundedJsonResult> {
  if (!hasJsonContentType(response)) {
    await cancelResponseBody(response);
    return { ok: false };
  }

  const contentLength = response.headers.get("content-length");
  if (/^\d+$/.test(contentLength ?? "")) {
    try {
      if (BigInt(contentLength!) > BigInt(maxBytes)) {
        await cancelResponseBody(response);
        return { ok: false };
      }
    } catch {
      await cancelResponseBody(response);
      return { ok: false };
    }
  }

  if (!response.body) {
    return { ok: false };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel();
        return { ok: false };
      }
      chunks.push(value);
    }

    const body = new Uint8Array(byteLength);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const json = new TextDecoder("utf-8", { fatal: true }).decode(body);
    return { ok: true, value: JSON.parse(json) as unknown };
  } catch {
    try {
      await reader.cancel();
    } catch {
      // Preserve invalid-response boundary.
    }
    return { ok: false };
  } finally {
    reader.releaseLock();
  }
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseModels(
  value: unknown,
  apiKey: string,
): ProviderListedModel[] | null {
  if (!isJsonObject(value) || !Array.isArray(value.data)) {
    return null;
  }

  const models = new Map<string, ProviderListedModel>();
  for (const item of value.data) {
    if (!isJsonObject(item)) {
      continue;
    }

    const id = trimBoundedString(
      item.id,
      maxModelCodePoints,
      maxModelCodeUnits,
    );
    if (id === null || reflectsCredential(id, apiKey) || models.has(id)) {
      continue;
    }

    const owner = trimBoundedString(
      item.owned_by ?? item.ownedBy,
      maxOwnerCodePoints,
      maxOwnerCodeUnits,
    );
    if (owner !== null && reflectsCredential(owner, apiKey)) {
      continue;
    }

    models.set(id, owner === null ? { id } : { id, ownedBy: owner });
    if (models.size >= maxModels) {
      break;
    }
  }

  return Array.from(models.values()).sort((left, right) =>
    left.id.localeCompare(right.id),
  );
}

export async function listProviderModels(
  input: ProviderModelListInput,
  fetchImpl: FetchImplementation = fetch,
): Promise<ProviderModelListResult> {
  const kind = providerModelListKindSchema.safeParse(input?.kind).success
    ? input.kind
    : "text";
  const parsed = providerModelListInputSchema.safeParse(input);
  if (!parsed.success) {
    return createProviderModelListFailure({
      kind,
      code: "INVALID_SETTINGS",
    });
  }

  const settings = parsed.data;
  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetchImpl(endpoint(settings.baseUrl, "/models"), {
      method: "GET",
      headers: { authorization: `Bearer ${settings.apiKey}` },
      signal: AbortSignal.timeout(settings.timeoutMs),
      redirect: "error",
    });
  } catch (error) {
    return createProviderModelListFailure({
      kind: settings.kind,
      code: isTimeoutError(error) ? "TIMEOUT" : "NETWORK_ERROR",
      latencyMs: elapsedSince(startedAt),
    });
  }

  if (!response.ok) {
    await cancelResponseBody(response);
    return createProviderModelListFailure({
      kind: settings.kind,
      code: mapHttpStatus(response.status),
      latencyMs: elapsedSince(startedAt),
    });
  }

  const bounded = await readBoundedJson(response, maxModelListResponseBytes);
  const models = bounded.ok ? parseModels(bounded.value, settings.apiKey) : null;
  if (models === null) {
    return createProviderModelListFailure({
      kind: settings.kind,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }

  return {
    ok: true,
    kind: settings.kind,
    latencyMs: elapsedSince(startedAt),
    models,
  };
}
