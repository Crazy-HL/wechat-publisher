# Provider Model List MVP Design

## Goal

Add a lightweight “fetch model list” helper to the provider settings page so users can choose a valid model ID instead of typing it from memory. The feature reduces mistakes such as entering `gpt5.5` instead of `gpt-5.5`.

## Scope

In scope:

- Add model-list fetching for both text and image provider settings.
- Use the currently entered Base URL and API Key, or the stored encrypted API Key when the API Key field is left blank.
- Call the OpenAI-compatible models endpoint: `GET {baseUrl}/models`.
- Show fetched model IDs in the settings UI and let the user select one to fill the model input.
- Keep manual model-name input available at all times.
- Surface model-list fetch errors without clearing existing settings.
- Add tests for backend route behavior and frontend interaction.

Out of scope:

- Do not infer or guarantee exact model capabilities.
- Do not add provider-specific model catalogs.
- Do not add background refresh, cache invalidation, pagination UI, or account-level model management.
- Do not change existing provider save/test behavior.
- Do not call AI generation endpoints while fetching model lists.

## User Experience

On the settings page, each provider section keeps the existing model-name input and adds a nearby action:

- Text model section: `获取文本模型列表`
- Image model section: `获取图片模型列表`

When the user clicks the button:

1. The app validates the current Base URL and API Key availability.
2. The server requests `GET {baseUrl}/models` with `Authorization: Bearer <apiKey>`.
3. The UI displays a model select/list if any models are returned.
4. Choosing a model updates the existing model-name input.
5. If fetching fails, an inline error explains the reason and the user can still type manually.

The UI should not replace the existing text input with a select-only control. Manual override is required because some providers may not expose every usable model through `/models`.

## Backend Design

Create a guarded App Router mutation endpoint:

- `POST /api/settings/providers/models`

Request shape:

```ts
type ProviderModelListRequest =
  | { kind: "text"; settings: TextProviderSaveInput }
  | { kind: "image"; settings: ImageProviderSaveInput };
```

Response shape on success:

```ts
type ProviderModelListSuccess = {
  ok: true;
  kind: "text" | "image";
  models: Array<{
    id: string;
    ownedBy?: string;
  }>;
  latencyMs: number;
};
```

Response shape on failure:

```ts
type ProviderModelListFailure = {
  ok: false;
  kind: "text" | "image";
  code:
    | "HTTP_400"
    | "HTTP_401"
    | "HTTP_403"
    | "HTTP_404"
    | "HTTP_429"
    | "HTTP_500"
    | "HTTP_503"
    | "TIMEOUT"
    | "NETWORK_ERROR"
    | "INVALID_RESPONSE"
    | "INVALID_SETTINGS"
    | "PROVIDER_ERROR";
  message: string;
  suggestion: string;
  latencyMs?: number;
};
```

Security and validation requirements:

- The route must call `guardMutationRequest(request, { body: "json" })` before `request.json()`.
- The route must not return or log API keys.
- Base URL must use the existing provider Base URL schema.
- If `settings.apiKey` is empty, use the stored encrypted key for the selected namespace.
- If no key is available, return `INVALID_SETTINGS`.
- Limit response body size to a small bounded JSON payload before parsing.
- Validate model IDs before returning them:
  - non-empty string
  - trimmed
  - bounded length
  - no credential reflection
- Deduplicate models by ID and sort them for stable UI.

## Provider Compatibility

The first implementation targets OpenAI-compatible providers that support:

```text
GET /v1/models
```

Because this app stores Base URL without a fixed path contract, the endpoint builder should follow the existing provider-test pattern:

- `baseUrl = https://api.openai.com/v1` → `https://api.openai.com/v1/models`
- `baseUrl = https://example.com/openai/v1` → `https://example.com/openai/v1/models`

If a provider does not support `/models`, the UI reports the failure and keeps manual entry available.

## Frontend Design

Update `ProviderSettingsForm` only enough to support model selection:

- Add per-kind model-list state:
  - loading state
  - last result models
  - last error
- Add buttons for fetching text/image model lists.
- Add a select control only after models are fetched successfully.
- Selecting an option updates the existing `text.model` or `image.model` field.
- Existing save/test buttons remain unchanged.

Suggested labels:

- Button while idle: `获取文本模型列表`, `获取图片模型列表`
- Button while loading: `正在获取模型列表…`
- Empty success: `未返回可用模型，请手动填写模型名。`
- Error: show backend `message` and `suggestion`.

## Sorting and Filtering

Do not hide returned models by default. Providers differ in model naming, and over-filtering may hide valid choices.

For usability, sort models with a lightweight priority:

1. IDs containing common text/image keywords for the selected kind.
2. Newer-looking IDs before older-looking IDs when lexicographic order is otherwise close.
3. Plain alphabetical order as the fallback.

This sorting is a UI convenience only. It must not be treated as capability validation.

## Tests

Backend tests:

- Successful `/models` response returns deduplicated model IDs.
- Uses stored API Key when the request omits `apiKey`.
- Maps HTTP failures to existing provider-style failure codes.
- Rejects invalid settings without calling the provider.
- Mutation guard coverage includes the new route.

Frontend tests:

- Clicking fetch calls `/api/settings/providers/models` with current text settings.
- Returned model IDs appear in a select/list.
- Selecting a model updates the model input.
- Failure response shows a user-readable error and preserves manual input.
- Image model list behavior mirrors text behavior.

## Acceptance Criteria

- A user can fetch text models, select `gpt-5.5`, save, and then run the existing text model test.
- A user can still manually type a model name when `/models` is unavailable.
- No API key appears in UI responses, test output, logs, or returned model metadata.
- Existing provider save/test behavior continues to pass all tests.
- Full verification passes: focused tests, `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`.
