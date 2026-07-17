# Provider Model List MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a lightweight provider model-list helper so users can fetch available model IDs from their configured OpenAI-compatible provider and select one instead of typing from memory.

**Architecture:** Add a focused provider-model-list contract/module beside the existing provider-test module, expose it through one guarded settings API route, and extend the settings form with a fetch-and-select UI while preserving manual input. The implementation uses the existing encrypted stored-key fallback and provider Base URL validation patterns.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript 5.9, Zod 4, Vitest, Testing Library, local encrypted settings service, fetch-compatible provider APIs.

## Global Constraints

- Use the lightweight MVP from `docs/superpowers/specs/2026-07-17-provider-model-list-design.md`.
- Do not infer or guarantee exact model capabilities.
- Do not add provider-specific model catalogs.
- Do not add background refresh, cache invalidation, pagination UI, or account-level model management.
- Do not change existing provider save/test behavior.
- Do not call AI generation endpoints while fetching model lists.
- The new mutation route must call `guardMutationRequest(request, { body: "json" })` before `request.json()`.
- Never return, log, or reflect API keys.
- Keep manual model-name input available at all times.
- Preserve existing unrelated local edits in `src/modules/auth/application-lock.ts` and `tests/unit/application-lock.test.ts`.

---

## File Structure

Create or modify these files:

- Create: `src/modules/settings/provider-model-list-contract.ts` — public result schemas/types for model-list fetching.
- Create: `src/modules/settings/provider-model-list.ts` — provider transport, `/models` parsing, error mapping, model sanitization and sorting.
- Create: `src/app/api/settings/providers/models/route.ts` — guarded App Router endpoint using current or stored API key.
- Modify: `src/app/settings/provider-settings-form.tsx` — fetch buttons, model select UI, state handling.
- Modify: `tests/integration/mutation-route-security.test.ts` — include new mutation route in guard coverage.
- Modify/Create tests:
  - `tests/unit/provider-model-list.test.ts`
  - `tests/unit/settings-feedback.test.tsx`
  - `tests/integration/settings-service.test.ts`

---

### Task 1: Provider model-list domain module

**Files:**
- Create: `src/modules/settings/provider-model-list-contract.ts`
- Create: `src/modules/settings/provider-model-list.ts`
- Test: `tests/unit/provider-model-list.test.ts`

**Interfaces:**
- Produces: `providerModelListKindSchema`, `providerModelListResultSchema`, `parseProviderModelListResult`
- Produces: `type ProviderModelListKind`, `ProviderModelListResult`, `ProviderModelListSuccess`, `ProviderModelListFailure`
- Produces: `createProviderModelListFailure(input)`
- Produces: `listProviderModels(input, fetchImpl = fetch): Promise<ProviderModelListResult>`
- Consumes: existing provider settings schemas from `src/modules/settings/schemas.ts`

- [ ] **Step 1: Write failing unit tests**

Add `tests/unit/provider-model-list.test.ts` with tests that import `listProviderModels` and `parseProviderModelListResult`.

Cover:

```ts
it("lists and normalizes provider models from /models", async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        data: [
          { id: "gpt5.5", owned_by: "custom" },
          { id: "gpt-5.5", owned_by: "openai" },
          { id: "gpt-5.5", owned_by: "duplicate" },
          { id: "  qwen-plus  " },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  );

  const result = await listProviderModels(
    {
      kind: "text",
      baseUrl: "https://api.example.com/v1",
      apiKey: "secret-key",
      timeoutMs: 30000,
    },
    fetchMock,
  );

  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.example.com/v1/models",
    expect.objectContaining({
      method: "GET",
      headers: { authorization: "Bearer secret-key" },
      redirect: "error",
    }),
  );
  expect(result).toEqual({
    ok: true,
    kind: "text",
    latencyMs: expect.any(Number),
    models: [
      { id: "gpt-5.5", ownedBy: "openai" },
      { id: "gpt5.5", ownedBy: "custom" },
      { id: "qwen-plus" },
    ],
  });
});
```

Also cover:

- HTTP 503 maps to `HTTP_503`.
- network throw maps to `NETWORK_ERROR`.
- invalid JSON maps to `INVALID_RESPONSE`.
- response model IDs that reflect the API key are removed.
- empty/invalid settings return `INVALID_SETTINGS` without calling fetch.

- [ ] **Step 2: Run unit tests to verify RED**

Run:

```bash
npx vitest run tests/unit/provider-model-list.test.ts
```

Expected: FAIL because the new module does not exist.

- [ ] **Step 3: Implement contract schemas**

Create `src/modules/settings/provider-model-list-contract.ts`:

- Define `providerModelListKindSchema = z.enum(["text", "image"])`.
- Reuse the same error-code vocabulary as `provider-test-contract.ts` or duplicate a local schema with the same literals.
- Define success and failure result schemas.
- Define `parseProviderModelListResult(value)`.

- [ ] **Step 4: Implement provider model-list module**

Create `src/modules/settings/provider-model-list.ts`:

- Parse input with a local schema:

```ts
type ProviderModelListInput = {
  kind: "text" | "image";
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
};
```

- Validate `baseUrl` using `providerBaseUrlSchema`.
- Build endpoint using the existing provider-test path behavior:
  - strip trailing slashes from base path
  - append `/models`
- Fetch with:
  - `method: "GET"`
  - `authorization: Bearer <apiKey>`
  - `AbortSignal.timeout(timeoutMs)`
  - `redirect: "error"`
- Map common HTTP status codes to existing error codes.
- Bound JSON response body size to a small limit, e.g. 256 KiB.
- Accept OpenAI-compatible response shape `{ data: Array<{ id: string; owned_by?: string; ownedBy?: string }> }`.
- Trim, bound, deduplicate, and sort model IDs.
- Drop any ID or owner string that reflects the API key or bearer token.

- [ ] **Step 5: Run focused tests**

Run:

```bash
npx vitest run tests/unit/provider-model-list.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit Task 1**

```bash
git add src/modules/settings/provider-model-list-contract.ts src/modules/settings/provider-model-list.ts tests/unit/provider-model-list.test.ts
git commit -m "feat: add provider model list service"
```

---

### Task 2: Provider models API route

**Files:**
- Create: `src/app/api/settings/providers/models/route.ts`
- Modify: `tests/integration/settings-service.test.ts`
- Modify: `tests/integration/mutation-route-security.test.ts`

**Interfaces:**
- Consumes: `listProviderModels(...)` and `createProviderModelListFailure(...)` from Task 1.
- Produces: `POST /api/settings/providers/models` returning `ProviderModelListResult`.

- [ ] **Step 1: Write failing integration tests**

In `tests/integration/settings-service.test.ts`, add cases for the new route:

- Success with request-provided API key and settings.
- Success using stored encrypted API key when request omits `settings.apiKey`.
- Missing API key returns `INVALID_SETTINGS`.
- Invalid route body returns HTTP 400 JSON failure.

Mock `@/modules/settings/provider-model-list` for route-level tests, following the existing provider-test route mocking patterns in the same file.

In `tests/integration/mutation-route-security.test.ts`, include `@/app/api/settings/providers/models/route` in foreign-origin and JSON-body guard matrices.

- [ ] **Step 2: Run tests to verify RED**

Run:

```bash
npx vitest run tests/integration/settings-service.test.ts tests/integration/mutation-route-security.test.ts
```

Expected: FAIL because route does not exist.

- [ ] **Step 3: Implement route**

Create `src/app/api/settings/providers/models/route.ts`:

- Import `guardMutationRequest`.
- In `POST`, call the guard before reading JSON.
- Parse discriminated union:

```ts
z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), settings: textProviderSaveSchema }),
  z.object({ kind: z.literal("image"), settings: imageProviderSaveSchema }),
])
```

- Get stored API key from namespace `ai.text` or `ai.image` if omitted.
- If no API key, return `createProviderModelListFailure({ kind, code: "INVALID_SETTINGS" })` with HTTP 400.
- Call `listProviderModels({ kind, baseUrl, apiKey, timeoutMs })`.
- Return JSON result. Provider failures can still use HTTP 200 because the payload describes the provider failure, matching existing provider-test behavior.

- [ ] **Step 4: Run focused tests**

Run:

```bash
npx vitest run tests/unit/provider-model-list.test.ts tests/integration/settings-service.test.ts tests/integration/mutation-route-security.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/app/api/settings/providers/models/route.ts tests/integration/settings-service.test.ts tests/integration/mutation-route-security.test.ts
git commit -m "feat: add provider models API route"
```

---

### Task 3: Settings UI model-list selector

**Files:**
- Modify: `src/app/settings/provider-settings-form.tsx`
- Modify: `tests/unit/settings-feedback.test.tsx`

**Interfaces:**
- Consumes: `POST /api/settings/providers/models` result from Task 2.
- Produces: UI controls to fetch/select models while preserving existing manual model inputs.

- [ ] **Step 1: Write failing UI tests**

In `tests/unit/settings-feedback.test.tsx`, add tests that render `ProviderSettingsForm` with mocked fetch:

- Clicking `获取文本模型列表` posts current text settings to `/api/settings/providers/models`.
- Returned IDs appear in a select/list.
- Selecting `gpt-5.5` updates `文本模型名` input.
- A failure response shows error text and leaves the typed model intact.
- Image model list mirrors text behavior and updates `图片模型名`.

- [ ] **Step 2: Run UI tests to verify RED**

Run:

```bash
npx vitest run tests/unit/settings-feedback.test.tsx
```

Expected: FAIL because controls do not exist.

- [ ] **Step 3: Implement model-list UI state**

In `ProviderSettingsForm`:

- Add state per kind:

```ts
type ModelListState = {
  loading: boolean;
  models: Array<{ id: string; ownedBy?: string }>;
  error: string | null;
};
```

- Add `fetchModels(kind: "text" | "image")`:
  - POST to `/api/settings/providers/models`.
  - Send the current form state for that kind.
  - Parse result defensively.
  - On success, store models and clear error.
  - On failure, store combined `message` + `suggestion` and keep current input.

- [ ] **Step 4: Implement UI controls**

For text and image sections:

- Add button next to save/test actions or near model field:
  - `获取文本模型列表`
  - `获取图片模型列表`
- Disable only while that kind is loading.
- Show a select after models are fetched:
  - First option: `选择一个模型…`
  - Options use `model.id`; include `ownedBy` in visible label if available.
- On select change, update the existing model input value.
- If model list is empty, show `未返回可用模型，请手动填写模型名。`
- If error, show alert/status text without clearing manual input.

- [ ] **Step 5: Run focused UI tests**

Run:

```bash
npx vitest run tests/unit/settings-feedback.test.tsx
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit Task 3**

```bash
git add src/app/settings/provider-settings-form.tsx tests/unit/settings-feedback.test.tsx
git commit -m "feat: add provider model selector UI"
```

---

### Task 4: Integration hardening and final verification

**Files:**
- Modify only files required by failing verification.

**Interfaces:**
- Consumes all prior tasks.
- Produces a clean branch ready to merge.

- [ ] **Step 1: Run focused feature suite**

```bash
npx vitest run tests/unit/provider-model-list.test.ts tests/unit/settings-feedback.test.tsx tests/integration/settings-service.test.ts tests/integration/mutation-route-security.test.ts
```

- [ ] **Step 2: Run full verification**

```bash
npm test
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [ ] **Step 3: Inspect changed files**

```bash
git status --short
git diff --stat main...HEAD
```

Confirm no unrelated local changes are included.

- [ ] **Step 4: Fix any verification failures with tests first**

If failures appear:

- Identify root cause.
- Add or adjust a focused failing test if missing.
- Implement the minimal fix.
- Re-run the relevant focused command, then full verification.
- Commit fixes with a focused message.

- [ ] **Step 5: Final branch review**

Request final review against the plan and spec. Critical and Important issues must be fixed before merge.

- [ ] **Step 6: Finish branch**

Use the finishing branch workflow:

- Merge locally only after full verification passes.
- Preserve unrelated local edits in the main checkout.
