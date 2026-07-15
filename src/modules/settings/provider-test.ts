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

const imageUrlMetadataSchema = z.string().min(1).pipe(z.url());
const maxImageBase64MetadataLength = 16 * 1024 * 1024;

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
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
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
  body: unknown,
  fetchImpl: FetchImplementation,
): Promise<Response | ProviderTestResult> {
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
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
    {
      model: settings.model,
      messages: [
        {
          role: "user",
          content: 'Return only this JSON object: {"ok":true}',
        },
      ],
      response_format: { type: "json_object" },
      temperature: 0,
      max_tokens: 20,
    },
    fetchImpl,
  );
  if (!(response instanceof Response)) {
    return response;
  }

  try {
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      return failed("Text", "INVALID_RESPONSE");
    }
    const structured = JSON.parse(content) as { ok?: unknown };
    if (structured.ok !== true) {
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
    const payload = (await response.json()) as {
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
