import { z } from "zod";
import {
  imageProviderSettingsSchema,
  textProviderSettingsSchema,
  type ImageProviderSettingsInput,
  type TextProviderSettingsInput,
} from "./schemas";

export type ProviderTestResult =
  | { ok: true; model: string }
  | {
      ok: false;
      code:
        | `HTTP_${number}`
        | "INVALID_RESPONSE"
        | "NETWORK_ERROR"
        | "TIMEOUT";
      message: string;
    };

type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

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

function failed(
  provider: "Text" | "Image",
  code: Exclude<ProviderTestResult, { ok: true }>["code"],
): ProviderTestResult {
  return {
    ok: false,
    code,
    message: `${provider} provider connection failed`,
  };
}

async function fetchProvider(
  provider: "Text" | "Image",
  url: string,
  apiKey: string,
  timeoutMs: number,
  method: "GET" | "POST",
  body: unknown | undefined,
  fetchImpl: FetchImplementation,
): Promise<Response | ProviderTestResult> {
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
      return failed(provider, `HTTP_${response.status}`);
    }
    return response;
  } catch (error) {
    return failed(
      provider,
      isTimeoutError(error) ? "TIMEOUT" : "NETWORK_ERROR",
    );
  }
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasSuccessfulStructuredTextPayload(value: unknown): boolean {
  if (!isJsonObject(value) || !Array.isArray(value.choices)) {
    return false;
  }

  const choice = value.choices[0];
  if (!isJsonObject(choice) || !isJsonObject(choice.message)) {
    return false;
  }

  const { content, refusal } = choice.message;
  if (
    typeof content !== "string" ||
    (refusal !== undefined && refusal !== null && refusal !== "")
  ) {
    return false;
  }

  try {
    const structured = JSON.parse(content) as unknown;
    return (
      isJsonObject(structured) &&
      Object.keys(structured).length === 1 &&
      structured.ok === true
    );
  } catch {
    return false;
  }
}

export async function testTextProvider(
  input: TextProviderSettingsInput,
  fetchImpl: FetchImplementation = fetch,
): Promise<ProviderTestResult> {
  const settings = textProviderSettingsSchema.parse(input);
  const response = await fetchProvider(
    "Text",
    endpoint(settings.baseUrl, "/chat/completions"),
    settings.apiKey,
    settings.timeoutMs,
    "POST",
    {
      model: settings.model,
      messages: [
        {
          role: "user",
          content: 'Return exactly {"ok":true}.',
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
              ok: { type: "boolean", const: true },
            },
            required: ["ok"],
            additionalProperties: false,
          },
        },
      },
      temperature: 0,
      max_tokens: 8,
    },
    fetchImpl,
  );
  if (!(response instanceof Response)) {
    return response;
  }

  try {
    const bounded = await readBoundedJson(
      response,
      providerResponseBodyLimits.text,
    );
    if (!bounded.ok || !hasSuccessfulStructuredTextPayload(bounded.value)) {
      return failed("Text", "INVALID_RESPONSE");
    }
    return { ok: true, model: settings.model };
  } catch {
    return failed("Text", "INVALID_RESPONSE");
  }
}

export async function testImageProvider(
  input: ImageProviderSettingsInput,
  fetchImpl: FetchImplementation = fetch,
): Promise<ProviderTestResult> {
  const settings = imageProviderSettingsSchema.parse(input);
  const response = await fetchProvider(
    "Image",
    endpoint(settings.baseUrl, "/images/generations"),
    settings.apiKey,
    settings.timeoutMs,
    "POST",
    {
      model: settings.model,
      prompt: "A plain white square.",
      size: settings.size,
      quality: settings.quality,
      n: 1,
    },
    fetchImpl,
  );
  if (!(response instanceof Response)) {
    return response;
  }

  try {
    const bounded = await readBoundedJson(
      response,
      providerResponseBodyLimits.image,
    );
    if (!bounded.ok) {
      return failed("Image", "INVALID_RESPONSE");
    }
    const payload = bounded.value as {
      data?: Array<{ url?: unknown; b64_json?: unknown }>;
    };
    const image = payload.data?.[0];
    if (
      !image ||
      (!imageUrlMetadataSchema.safeParse(image.url).success &&
        !isStandardBase64Metadata(image.b64_json))
    ) {
      return failed("Image", "INVALID_RESPONSE");
    }
    return { ok: true, model: settings.model };
  } catch {
    return failed("Image", "INVALID_RESPONSE");
  }
}
