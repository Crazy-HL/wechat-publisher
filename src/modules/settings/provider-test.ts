import { z } from "zod";
import {
  imageProviderSettingsSchema,
  textProviderSettingsSchema,
  type ImageProviderSettingsInput,
  type TextProviderSettingsInput,
} from "./schemas";
import type {
  ProviderTestErrorCode,
  ProviderTestFailure,
  ProviderTestKind,
  ProviderTestResult,
  ProviderTestSuccess,
} from "./provider-test-contract";

type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

type ProviderTransportFailure = {
  ok: false;
  code: ProviderTestErrorCode;
};

const providerErrorCopy: Record<
  ProviderTestErrorCode,
  { message: string; suggestion: string }
> = {
  HTTP_400: {
    message: "请求参数、模型名或能力配置不受支持。",
    suggestion: "核对模型名，并确认该模型支持当前文本或图片能力。",
  },
  HTTP_401: {
    message: "API Key 无效、已过期或未被供应商识别。",
    suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
  },
  HTTP_403: {
    message: "API Key 有效，但没有当前接口或模型权限。",
    suggestion: "在供应商后台确认模型授权和账号权限。",
  },
  HTTP_404: {
    message: "Base URL、接口路径或模型不存在。",
    suggestion: "核对 Base URL、兼容接口路径和模型名称。",
  },
  HTTP_429: {
    message: "请求过于频繁、额度不足或账号受限。",
    suggestion: "检查余额与配额，稍后重试。",
  },
  HTTP_500: {
    message: "供应商发生内部错误。",
    suggestion: "稍后重试；持续失败时联系供应商。",
  },
  HTTP_503: {
    message: "服务暂不可用，或所选模型不支持当前能力。",
    suggestion: "稍后重试，并确认图片测试使用图片生成模型。",
  },
  TIMEOUT: {
    message: "供应商未在超时时间内响应。",
    suggestion: "检查网络、Base URL 和供应商状态后重试。",
  },
  NETWORK_ERROR: {
    message: "应用无法连接供应商。",
    suggestion: "检查网络、代理、DNS 和 Base URL。",
  },
  INVALID_RESPONSE: {
    message: "供应商返回的数据格式不兼容。",
    suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
  },
  INVALID_SETTINGS: {
    message: "Base URL、API Key 或模型名缺失或非法。",
    suggestion: "补全并修正模型配置后重新测试。",
  },
  PROVIDER_ERROR: {
    message: "发生未分类的供应商错误。",
    suggestion: "检查配置后重试；持续失败时检查服务端脱敏日志。",
  },
};

const maxModelCodePoints = 512;
const maxModelCodeUnits = 512;
const defaultModelFallback = "provider-model";

function normalizedLatencyMs(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

function elapsedSince(startedAt: number): number {
  return normalizedLatencyMs(Date.now() - startedAt);
}

function normalizedModel(value: unknown, fallback = defaultModelFallback): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  const normalizedFallback = fallback.trim() || defaultModelFallback;
  const source = normalized || normalizedFallback;
  let result = "";
  let codePoints = 0;

  for (const character of source) {
    if (
      codePoints >= maxModelCodePoints ||
      result.length + character.length > maxModelCodeUnits
    ) {
      break;
    }
    result += character;
    codePoints += 1;
  }

  return result || defaultModelFallback;
}

const maxCredentialReflectionTextLength = 256 * 1024;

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

function reflectsCredential(
  value: string,
  apiKey: string,
  options: { decodePercent?: boolean } = {},
): boolean {
  const candidates = credentialCandidates(apiKey);
  if (candidates.length === 0) {
    return false;
  }
  if (candidates.some((candidate) => value.includes(candidate))) {
    return true;
  }
  if (options.decodePercent === false) {
    return false;
  }
  if (value.length > maxCredentialReflectionTextLength) {
    return true;
  }
  if (!value.includes("%")) {
    return false;
  }
  const decoded = safelyDecodePercentEncoding(value);
  return candidates.some((candidate) => decoded.includes(candidate));
}

function bytesReflectCredential(bytes: Uint8Array, apiKey: string): boolean {
  if (!apiKey) {
    return false;
  }
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return [apiKey, `Bearer ${apiKey}`].some((candidate) =>
    buffer.includes(Buffer.from(candidate, "utf8")),
  );
}

function nonReflectingModelFallback(apiKey: string): string {
  return (
    [defaultModelFallback, "model", "_", "x"].find(
      (candidate) => !reflectsCredential(candidate, apiKey),
    ) ?? "_"
  );
}

function configuredModelForResult(model: string, apiKey: string): string {
  const normalized = normalizedModel(model);
  return reflectsCredential(normalized, apiKey)
    ? nonReflectingModelFallback(apiKey)
    : normalized;
}

export function createProviderTestFailure(input: {
  kind: ProviderTestKind;
  model?: string;
  code: ProviderTestErrorCode;
  latencyMs?: number;
}): ProviderTestFailure {
  const copy = providerErrorCopy[input.code];
  const model =
    input.model === undefined ? undefined : normalizedModel(input.model);
  const latencyMs =
    input.latencyMs === undefined
      ? undefined
      : normalizedLatencyMs(input.latencyMs);
  return {
    ok: false,
    kind: input.kind,
    ...(model === undefined ? {} : { model }),
    code: input.code,
    message: copy.message,
    suggestion: copy.suggestion,
    ...(latencyMs === undefined ? {} : { latencyMs }),
  };
}

function mapHttpStatus(status: number): ProviderTestErrorCode {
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

const imageUrlMetadataSchema = z.string().min(1).superRefine((value, context) => {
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
  if (
    url.username ||
    url.password ||
    urlHasCredentials(value) ||
    url.hash ||
    url.href.includes("#")
  ) {
    context.addIssue({ code: "custom", message: "Unsafe image URL" });
  }
});
const maxImageBase64MetadataLength = 16 * 1024 * 1024;

// Connection probes return small metadata. The image allowance includes one
// bounded base64 field plus JSON structure without permitting an unbounded body.
export const providerResponseBodyLimits = Object.freeze({
  text: 64 * 1024,
  image: maxImageBase64MetadataLength + 64 * 1024,
});

function isBase64AlphabetCode(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 43 ||
    code === 47
  );
}

function isStandardBase64Metadata(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > maxImageBase64MetadataLength ||
    value.length % 4 !== 0
  ) {
    return false;
  }

  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const payloadLength = value.length - padding;
  if (payloadLength === 0) {
    return false;
  }
  for (let index = 0; index < payloadLength; index += 1) {
    if (!isBase64AlphabetCode(value.charCodeAt(index))) {
      return false;
    }
  }
  return true;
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
    // Cancellation is best-effort; callers still return a deterministic error.
  }
}

type BoundedJsonResult =
  | { ok: true; value: unknown }
  | { ok: false };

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
      // Reading already failed; preserve the safe invalid-response boundary.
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

async function fetchProvider(
  url: string,
  apiKey: string,
  timeoutMs: number,
  method: "GET" | "POST",
  body: unknown | undefined,
  fetchImpl: FetchImplementation,
): Promise<Response | ProviderTransportFailure> {
  try {
    const response = await fetchImpl(url, {
      method,
      headers:
        body === undefined
          ? { authorization: `Bearer ${apiKey}` }
          : {
              authorization: `Bearer ${apiKey}`,
              "content-type": "application/json",
            },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
    if (!response.ok) {
      await cancelResponseBody(response);
      return { ok: false, code: mapHttpStatus(response.status) };
    }
    return response;
  } catch (error) {
    return {
      ok: false,
      code: isTimeoutError(error) ? "TIMEOUT" : "NETWORK_ERROR",
    };
  }
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const maxTextPreviewCharacters = 200;

function normalizedTextPreview(value: string): {
  text: string;
  truncated: boolean;
} | null {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return null;
  }
  const characters = Array.from(normalized);
  if (characters.length <= maxTextPreviewCharacters) {
    return { text: normalized, truncated: false };
  }
  return {
    text: `${characters.slice(0, maxTextPreviewCharacters - 1).join("")}…`,
    truncated: true,
  };
}

function textPayload(
  value: unknown,
  fallbackModel: string,
  apiKey: string,
) {
  if (!isJsonObject(value) || !Array.isArray(value.choices)) {
    return null;
  }

  const choice = value.choices[0];
  if (!isJsonObject(choice) || !isJsonObject(choice.message)) {
    return null;
  }

  const { content, refusal } = choice.message;
  const upstreamModel =
    typeof value.model === "string" ? value.model : undefined;
  if (
    typeof content !== "string" ||
    reflectsCredential(content, apiKey) ||
    (upstreamModel !== undefined &&
      reflectsCredential(upstreamModel, apiKey)) ||
    (refusal !== undefined && refusal !== null && refusal !== "")
  ) {
    return null;
  }

  try {
    const structured = JSON.parse(content) as unknown;
    if (!isJsonObject(structured) || typeof structured.message !== "string") {
      return null;
    }
    const preview = normalizedTextPreview(structured.message);
    if (!preview) {
      return null;
    }
    if (reflectsCredential(structured.message, apiKey)) {
      return null;
    }
    return {
      model: normalizedModel(upstreamModel, fallbackModel),
      preview,
    };
  } catch {
    return null;
  }
}

export async function testTextProvider(
  input: TextProviderSettingsInput,
  fetchImpl: FetchImplementation = fetch,
): Promise<ProviderTestResult> {
  const settings = textProviderSettingsSchema.parse(input);
  const resultModel = configuredModelForResult(settings.model, settings.apiKey);
  const startedAt = Date.now();
  const response = await fetchProvider(
    endpoint(settings.baseUrl, "/chat/completions"),
    settings.apiKey,
    settings.timeoutMs,
    "POST",
    {
      model: settings.model,
      messages: [
        {
          role: "user",
          content:
            '请返回 JSON：{"message":"一句简短的中文连接成功确认"}。不要输出其他内容。',
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "provider_connection_test",
          strict: true,
          schema: {
            type: "object",
            properties: {
              message: { type: "string", minLength: 1, maxLength: 1000 },
            },
            required: ["message"],
            additionalProperties: false,
          },
        },
      },
      temperature: 0,
      max_tokens: 128,
    },
    fetchImpl,
  );

  if (!(response instanceof Response)) {
    return createProviderTestFailure({
      kind: "text",
      model: resultModel,
      code: response.code,
      latencyMs: elapsedSince(startedAt),
    });
  }

  const bounded = await readBoundedJson(
    response,
    providerResponseBodyLimits.text,
  );
  const parsed = bounded.ok
    ? textPayload(bounded.value, resultModel, settings.apiKey)
    : null;
  if (!parsed) {
    return createProviderTestFailure({
      kind: "text",
      model: resultModel,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }

  return {
    ok: true,
    kind: "text",
    model: parsed.model,
    latencyMs: elapsedSince(startedAt),
    preview: parsed.preview,
  };
}

type SupportedImageMime =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/gif";

type VerifiedImage = {
  mime: SupportedImageMime;
  width: number;
  height: number;
};

type ImageDimensions = Pick<VerifiedImage, "width" | "height">;

const maxImageDimension = 100_000;

function startsWithBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function validDimensions(width: number, height: number): boolean {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= maxImageDimension &&
    height <= maxImageDimension
  );
}

function pngDimensions(bytes: Uint8Array): ImageDimensions | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!startsWithBytes(bytes, signature)) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = signature.length;
  let dimensions: ImageDimensions | null = null;
  let sawImageData = false;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > bytes.length) {
      return null;
    }
    const type = Buffer.from(
      bytes.buffer,
      bytes.byteOffset + offset + 4,
      4,
    ).toString("ascii");
    if (dimensions === null) {
      if (type !== "IHDR" || length !== 13) {
        return null;
      }
      const width = view.getUint32(offset + 8);
      const height = view.getUint32(offset + 12);
      if (!validDimensions(width, height)) {
        return null;
      }
      dimensions = { width, height };
    } else if (type === "IHDR") {
      return null;
    }
    if (type === "IDAT" && length > 0) {
      sawImageData = true;
    }
    if (type === "IEND") {
      return length === 0 && sawImageData && chunkEnd === bytes.length
        ? dimensions
        : null;
    }
    offset = chunkEnd;
  }
  return null;
}

function isJpegStartOfFrame(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function jpegDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (!startsWithBytes(bytes, [0xff, 0xd8])) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let dimensions: ImageDimensions | null = null;
  let sawScan = false;
  let pendingMarker: number | null = null;

  while (offset < bytes.length) {
    let marker: number;
    if (pendingMarker !== null) {
      marker = pendingMarker;
      pendingMarker = null;
    } else {
      if (bytes[offset] !== 0xff) {
        return null;
      }
      while (bytes[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= bytes.length) {
        return null;
      }
      marker = bytes[offset] as number;
      offset += 1;
    }

    if (marker === 0xd9) {
      return dimensions && sawScan && offset === bytes.length ? dimensions : null;
    }
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue;
    }
    if (marker === 0x00 || offset + 2 > bytes.length) {
      return null;
    }

    const segmentLength = view.getUint16(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) {
      return null;
    }
    if (isJpegStartOfFrame(marker)) {
      if (segmentLength < 8) {
        return null;
      }
      const height = view.getUint16(offset + 3);
      const width = view.getUint16(offset + 5);
      if (!validDimensions(width, height)) {
        return null;
      }
      dimensions = { width, height };
    }

    offset += segmentLength;
    if (marker !== 0xda) {
      continue;
    }
    sawScan = true;
    while (offset < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (bytes[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= bytes.length) {
        return null;
      }
      const scanMarker = bytes[offset] as number;
      offset += 1;
      if (scanMarker === 0x00 || (scanMarker >= 0xd0 && scanMarker <= 0xd7)) {
        continue;
      }
      if (scanMarker === 0xd9) {
        return dimensions && offset === bytes.length ? dimensions : null;
      }
      pendingMarker = scanMarker;
      break;
    }
  }
  return null;
}

function webpLossyDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (
    bytes.length < 10 ||
    (bytes[0] as number) & 1 ||
    !startsWithBytes(bytes.subarray(3), [0x9d, 0x01, 0x2a])
  ) {
    return null;
  }
  const width = ((bytes[7] as number) << 8 | (bytes[6] as number)) & 0x3fff;
  const height = ((bytes[9] as number) << 8 | (bytes[8] as number)) & 0x3fff;
  return validDimensions(width, height) ? { width, height } : null;
}

function webpLosslessDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 5 || bytes[0] !== 0x2f) {
    return null;
  }
  const width = 1 + (bytes[1] as number) + (((bytes[2] as number) & 0x3f) << 8);
  const height =
    1 +
    (((bytes[2] as number) & 0xc0) >> 6) +
    ((bytes[3] as number) << 2) +
    (((bytes[4] as number) & 0x0f) << 10);
  return validDimensions(width, height) ? { width, height } : null;
}

function webpDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (
    bytes.length < 20 ||
    Buffer.from(bytes.subarray(0, 4)).toString("ascii") !== "RIFF" ||
    Buffer.from(bytes.subarray(8, 12)).toString("ascii") !== "WEBP"
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) {
    return null;
  }

  let offset = 12;
  let dimensions: ImageDimensions | null = null;
  let sawImageChunk = false;
  while (offset + 8 <= bytes.length) {
    const type = Buffer.from(bytes.subarray(offset, offset + 4)).toString("ascii");
    const length = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + (length % 2);
    if (chunkEnd > bytes.length) {
      return null;
    }
    const chunk = bytes.subarray(dataStart, dataEnd);
    if (type === "VP8 ") {
      dimensions = webpLossyDimensions(chunk);
      sawImageChunk = dimensions !== null;
    } else if (type === "VP8L") {
      dimensions = webpLosslessDimensions(chunk);
      sawImageChunk = dimensions !== null;
    }
    if ((type === "VP8 " || type === "VP8L") && dimensions === null) {
      return null;
    }
    offset = chunkEnd;
  }
  return offset === bytes.length && sawImageChunk ? dimensions : null;
}

function skipGifSubBlocks(bytes: Uint8Array, start: number): number | null {
  let offset = start;
  while (offset < bytes.length) {
    const length = bytes[offset] as number;
    offset += 1;
    if (length === 0) {
      return offset;
    }
    if (offset + length > bytes.length) {
      return null;
    }
    offset += length;
  }
  return null;
}

function gifDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 13) {
    return null;
  }
  const header = Buffer.from(bytes.subarray(0, 6)).toString("ascii");
  if (header !== "GIF87a" && header !== "GIF89a") {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  if (!validDimensions(width, height)) {
    return null;
  }

  let offset = 13;
  const packed = bytes[10] as number;
  if (packed & 0x80) {
    offset += 3 * 2 ** ((packed & 0x07) + 1);
  }
  if (offset > bytes.length) {
    return null;
  }

  let sawImage = false;
  while (offset < bytes.length) {
    const blockType = bytes[offset] as number;
    offset += 1;
    if (blockType === 0x3b) {
      return sawImage && offset === bytes.length ? { width, height } : null;
    }
    if (blockType === 0x21) {
      if (offset >= bytes.length) {
        return null;
      }
      offset += 1;
      const next = skipGifSubBlocks(bytes, offset);
      if (next === null) {
        return null;
      }
      offset = next;
      continue;
    }
    if (blockType !== 0x2c || offset + 9 > bytes.length) {
      return null;
    }
    const imagePacked = bytes[offset + 8] as number;
    offset += 9;
    if (imagePacked & 0x80) {
      offset += 3 * 2 ** ((imagePacked & 0x07) + 1);
    }
    if (offset >= bytes.length) {
      return null;
    }
    const minimumCodeSize = bytes[offset] as number;
    offset += 1;
    if (minimumCodeSize < 2 || minimumCodeSize > 8) {
      return null;
    }
    const next = skipGifSubBlocks(bytes, offset);
    if (next === null || next === offset + 1) {
      return null;
    }
    offset = next;
    sawImage = true;
  }
  return null;
}

function verifyImage(base64: string, apiKey: string): VerifiedImage | null {
  if (
    !isStandardBase64Metadata(base64) ||
    reflectsCredential(base64, apiKey, { decodePercent: false })
  ) {
    return null;
  }
  const bytes = Buffer.from(base64, "base64");
  if (bytes.toString("base64") !== base64 || bytesReflectCredential(bytes, apiKey)) {
    return null;
  }

  const formats: Array<{
    mime: SupportedImageMime;
    dimensions: (value: Uint8Array) => ImageDimensions | null;
  }> = [
    { mime: "image/png", dimensions: pngDimensions },
    { mime: "image/jpeg", dimensions: jpegDimensions },
    { mime: "image/webp", dimensions: webpDimensions },
    { mime: "image/gif", dimensions: gifDimensions },
  ];
  for (const format of formats) {
    const dimensions = format.dimensions(bytes);
    if (dimensions) {
      return { mime: format.mime, ...dimensions };
    }
  }
  return null;
}

export async function testImageProvider(
  input: ImageProviderSettingsInput,
  fetchImpl: FetchImplementation = fetch,
): Promise<ProviderTestResult> {
  const settings = imageProviderSettingsSchema.parse(input);
  const resultModel = configuredModelForResult(settings.model, settings.apiKey);
  const startedAt = Date.now();
  const response = await fetchProvider(
    endpoint(settings.baseUrl, "/images/generations"),
    settings.apiKey,
    settings.timeoutMs,
    "POST",
    {
      model: settings.model,
      prompt: "A minimal orange circle centered on a plain white background.",
      size: settings.size,
      quality: settings.quality,
      n: 1,
    },
    fetchImpl,
  );

  if (!(response instanceof Response)) {
    return createProviderTestFailure({
      kind: "image",
      model: resultModel,
      code: response.code,
      latencyMs: elapsedSince(startedAt),
    });
  }

  const bounded = await readBoundedJson(
    response,
    providerResponseBodyLimits.image,
  );
  if (!bounded.ok || !isJsonObject(bounded.value)) {
    return createProviderTestFailure({
      kind: "image",
      model: resultModel,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }

  const data = Array.isArray(bounded.value.data) ? bounded.value.data : [];
  const image = isJsonObject(data[0]) ? data[0] : null;
  const upstreamModel =
    typeof bounded.value.model === "string" ? bounded.value.model : undefined;
  const returnedImageStrings = [
    upstreamModel,
    typeof image?.url === "string" ? image.url : undefined,
  ];
  if (
    returnedImageStrings.some(
      (value) => value !== undefined && reflectsCredential(value, settings.apiKey),
    )
  ) {
    return createProviderTestFailure({
      kind: "image",
      model: resultModel,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }
  const model = normalizedModel(upstreamModel, resultModel);

  let preview:
    | Extract<ProviderTestSuccess, { kind: "image" }>["preview"]
    | null = null;

  if (image && imageUrlMetadataSchema.safeParse(image.url).success) {
    preview = {
      source: "url",
      src: image.url as string,
    };
  } else if (image && isStandardBase64Metadata(image.b64_json)) {
    const verified = verifyImage(image.b64_json, settings.apiKey);
    if (verified) {
      preview = {
        source: "data-url",
        src: `data:${verified.mime};base64,${image.b64_json}`,
        width: verified.width,
        height: verified.height,
      };
    }
  }

  if (!preview) {
    return createProviderTestFailure({
      kind: "image",
      model: resultModel,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }

  return {
    ok: true,
    kind: "image",
    model,
    latencyMs: elapsedSince(startedAt),
    preview,
  };
}
