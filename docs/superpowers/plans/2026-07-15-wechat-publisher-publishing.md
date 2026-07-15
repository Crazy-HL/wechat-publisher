# WeChat Publisher Publishing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect prepared articles to WeChat through official API and Playwright browser adapters, supporting draft save, publish, and authorized mass send with capability checks, idempotency, audit records, fallback rules, and failure recovery.

**Architecture:** Define one publisher contract and persist every external attempt before execution. The WeChat API adapter owns tokens, media uploads, draft creation, publish submission, status polling, and mass-send calls. The browser adapter owns a dedicated persistent profile and UI automation. A publishing orchestrator validates immutable snapshots, enforces content fingerprints and authorization, and only falls back before a submission has an ambiguous outcome.

**Tech Stack:** Phase 1–3 stack plus Playwright 1.61.1, Sharp 0.35.3, native fetch, SQLite audit persistence, pino 10.3.1.

## Global Constraints

- Phase 1–3 must be complete and passing.
- Real publishing tests default to mocked WeChat services; no automated test may mass-send to real followers.
- Always create an immutable render snapshot before an external attempt.
- Always persist a PublishAttempt row before sending the external request.
- Never retry or fall back after a request may have succeeded but returned an ambiguous result.
- Automatic mass send requires workflow authorization, current capability confirmation, non-duplicate content, and unchanged critical configuration.
- Store AppID, AppSecret, access tokens, and browser session data securely; redact them from logs.
- Browser automation uses an application-specific persistent profile, never the user’s normal browser profile.
- Consecutive critical failures pause the workflow and notify the administrator.

---

## Planned File Map

```text
src/modules/publishing/types.ts               common publisher contract
src/modules/publishing/validation.ts          content and target checks
src/modules/publishing/fingerprint.ts         normalized duplicate detection
src/modules/publishing/repository.ts          attempts and receipts
src/modules/publishing/orchestrator.ts         idempotent submission and fallback
src/modules/publishing/wechat-api/client.ts    HTTP and error mapping
src/modules/publishing/wechat-api/token.ts     access-token cache
src/modules/publishing/wechat-api/media.ts     image and cover upload
src/modules/publishing/wechat-api/publisher.ts draft/publish/mass-send adapter
src/modules/publishing/browser/session.ts      persistent Playwright context
src/modules/publishing/browser/selectors.ts    centralized UI selectors
src/modules/publishing/browser/publisher.ts    browser adapter
src/modules/publishing/capabilities.ts         connection and permission state
src/app/settings/wechat-*                      API/browser setup UI
src/app/publishing/*                           attempts and receipt UI
src/app/api/settings/wechat/*                  connection routes
src/app/api/articles/[articleId]/publish/*     manual publish routes
src/modules/jobs/publish-handler.ts            workflow publish-stage handler
tests/unit/publishing/*                        validation and error tests
tests/integration/publishing/*                 mocked adapter/orchestration tests
tests/e2e/publishing.spec.ts                   safe end-to-end journey
```

### Task 1: Add publisher contract, immutable snapshots, validation, and fingerprints

**Files:**
- Modify: `src/modules/db/schema.ts`
- Modify: `src/modules/db/migrate.ts`
- Create: `src/modules/publishing/types.ts`
- Create: `src/modules/publishing/validation.ts`
- Create: `src/modules/publishing/fingerprint.ts`
- Create: `src/modules/publishing/repository.ts`
- Create: `tests/helpers/publishing-fixtures.ts`
- Test: `tests/unit/publishing/validation.test.ts`
- Test: `tests/integration/publishing/repository.test.ts`

**Interfaces:**
- Produces: `PublisherType = "api" | "browser"`
- Produces: `PublishTarget = "draft" | "publish" | "mass_send"`
- Produces: `Publisher.publish(input: PublishInput): Promise<PublishReceipt>`
- Produces: `validatePublishSnapshot(snapshot, target): PublishValidationResult`
- Produces: `fingerprintArticle(snapshot): string`
- Produces: `PublishRepository.startAttempt`, `markSucceeded`, `markFailed`, `markAmbiguous`, `findRecentFingerprint`

- [ ] **Step 1: Write failing validation and normalization tests**

```ts
// tests/unit/publishing/validation.test.ts
it("requires title, cover, rendered html, and summary before submission", () => {
  const result = validatePublishSnapshot({ articleId: "a1", title: "", summary: "", author: "HL", cover: null, html: "", fingerprint: "" }, "draft");
  expect(result).toEqual({ ok: false, issues: ["title_required", "summary_required", "cover_required", "html_required"] });
});
it("produces the same fingerprint for whitespace-only changes", () => {
  expect(fingerprintArticle(snapshot({ title: "标题", html: "<p>正文 内容</p>" }))).toBe(fingerprintArticle(snapshot({ title: " 标题 ", html: "<p>正文   内容</p>" })));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/unit/publishing/validation.test.ts tests/integration/publishing/repository.test.ts`

Expected: FAIL because publishing modules and tables do not exist.

- [ ] **Step 3: Implement contract, SHA-256 normalization, and attempt persistence**

```ts
// src/modules/publishing/types.ts
export type PublishInput = { attemptId: string; target: "draft" | "publish" | "mass_send"; articleId: string; title: string; summary: string; author: string; sourceUrl?: string; cover: PublishAsset; inlineAssets: PublishAsset[]; html: string; fingerprint: string; massSendFilter?: { isToAll: boolean; tagId?: number } };
export type PublishReceipt = { status: "draft_saved" | "published" | "mass_sent" | "ambiguous"; externalId?: string; draftMediaId?: string; publishId?: string; raw: unknown };
export interface Publisher { readonly type: "api" | "browser"; checkConnection(): Promise<PublisherCapabilities>; publish(input: PublishInput): Promise<PublishReceipt>; }
```

```ts
// src/modules/publishing/fingerprint.ts
import { createHash } from "node:crypto";
export function fingerprintArticle(snapshot: Pick<PublishSnapshot, "title" | "summary" | "html">) {
  const normalize = (value: string) => value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  return createHash("sha256").update([normalize(snapshot.title), normalize(snapshot.summary), normalize(snapshot.html)].join("\n")).digest("hex");
}
```

`PublishAttempt` must store snapshot JSON, target, publisher type, status, external identifiers, sanitized response, timestamps, and error classification. The snapshot row is immutable after `startAttempt`.

`tests/helpers/publishing-fixtures.ts` exports typed `snapshot(patch)`, `publishInput(patch)`, and `fakePublisher(behavior)` factories. Defaults include a valid title, summary, author, cover, rendered HTML, fingerprint, and a Vitest-spied `publish` method so every later publishing test uses declared fixtures.

- [ ] **Step 4: Run publishing foundation tests**

Run: `npm test -- tests/unit/publishing/validation.test.ts tests/integration/publishing/repository.test.ts`

Expected: missing fields are explicit, normalized duplicates match, and attempt state transitions reject invalid backward changes.

- [ ] **Step 5: Commit**

```bash
git add src/modules/db src/modules/publishing/types.ts src/modules/publishing/validation.ts src/modules/publishing/fingerprint.ts src/modules/publishing/repository.ts tests/helpers/publishing-fixtures.ts tests/unit/publishing/validation.test.ts tests/integration/publishing/repository.test.ts
git commit -m "feat: add safe publishing contract"
```

### Task 2: Implement WeChat API tokens, media upload, and draft creation

**Files:**
- Create: `src/modules/publishing/wechat-api/errors.ts`
- Create: `src/modules/publishing/wechat-api/client.ts`
- Create: `src/modules/publishing/wechat-api/token.ts`
- Create: `src/modules/publishing/wechat-api/media.ts`
- Create: `src/modules/publishing/wechat-api/publisher.ts`
- Create: `tests/helpers/mock-wechat-server.ts`
- Test: `tests/unit/publishing/wechat-api-client.test.ts`
- Test: `tests/integration/publishing/wechat-draft.test.ts`

**Interfaces:**
- Produces: `WechatApiClient.request<T>(path, options): Promise<T>`
- Produces: `AccessTokenService.get(): Promise<string>` with expiry cache and one invalid-token refresh
- Produces: `uploadInlineImage(asset): Promise<{ url: string }>`
- Produces: `uploadCover(asset): Promise<{ mediaId: string }>`
- Produces: `createDraft(input): Promise<{ mediaId: string }>`
- Produces: `createWechatApiPublisher(settings, fetchImpl): Publisher`

- [ ] **Step 1: Write failing token-cache and draft-payload tests**

```ts
// tests/integration/publishing/wechat-draft.test.ts
it("uploads images, rewrites html, and creates a complete news draft", async () => {
  const server = createMockWechatServer();
  const publisher = createWechatApiPublisher(server.settings, server.fetch);
  const receipt = await publisher.publish(publishInput({ target: "draft", html: '<p><img src="asset:inline-1"></p>' }));
  expect(server.requests.map((item) => item.path)).toEqual(["/cgi-bin/token", "/cgi-bin/media/uploadimg", "/cgi-bin/material/add_material", "/cgi-bin/draft/add"]);
  const draft = server.lastJson("/cgi-bin/draft/add");
  expect(draft.articles[0]).toMatchObject({ title: "测试文章", digest: "测试摘要", thumb_media_id: "cover-media", need_open_comment: 1, only_fans_can_comment: 0 });
  expect(draft.articles[0].content).toContain("https://mmbiz.example/inline.png");
  expect(receipt.status).toBe("draft_saved");
});
```

`tests/helpers/mock-wechat-server.ts` defines `createMockWechatServer()` with an in-memory `fetch`, request history, `settings`, `lastJson(path)`, and fluent response controls for token, image upload, cover upload, draft, publish status, and mass send. Tests import `publishInput` from `tests/helpers/publishing-fixtures.ts`.

- [ ] **Step 2: Run WeChat API tests to verify they fail**

Run: `npm test -- tests/unit/publishing/wechat-api-client.test.ts tests/integration/publishing/wechat-draft.test.ts`

Expected: FAIL because the WeChat API adapter does not exist.

- [ ] **Step 3: Implement redacted API calls, token refresh, image rewriting, and `draft/add`**

```ts
// src/modules/publishing/wechat-api/client.ts
export function createWechatApiClient(fetchImpl = fetch, baseUrl = "https://api.weixin.qq.com") {
  return { async request<T>(path: string, init: RequestInit & { token?: string } = {}) { const url = new URL(path, baseUrl); if (init.token) url.searchParams.set("access_token", init.token); const response = await fetchImpl(url, init); const body = await response.json() as any; if (!response.ok || (typeof body.errcode === "number" && body.errcode !== 0)) throw mapWechatError(response.status, body); return body as T; } };
}
```

```ts
// draft payload inside src/modules/publishing/wechat-api/publisher.ts
const article = { article_type: "news", title: input.title, author: input.author, digest: input.summary, content: rewrittenHtml, content_source_url: input.sourceUrl ?? "", thumb_media_id: cover.mediaId, need_open_comment: 1, only_fans_can_comment: 0 };
const draft = await client.request<{ media_id: string }>("/cgi-bin/draft/add", { method: "POST", token, headers: { "content-type": "application/json" }, body: JSON.stringify({ articles: [article] }) });
```

Token service must cache until 5 minutes before expiry, invalidate and retry once for explicit invalid-token error codes, and never log the token URL query.

- [ ] **Step 4: Run API client and draft tests**

Run: `npm test -- tests/unit/publishing/wechat-api-client.test.ts tests/integration/publishing/wechat-draft.test.ts`

Expected: API error mapping passes; image references are replaced; the draft receipt preserves `media_id`.

- [ ] **Step 5: Commit**

```bash
git add src/modules/publishing/wechat-api tests/helpers/mock-wechat-server.ts tests/unit/publishing/wechat-api-client.test.ts tests/integration/publishing/wechat-draft.test.ts
git commit -m "feat: save wechat drafts through api"
```

### Task 3: Add API publish, status polling, mass send, and capability state

**Files:**
- Create: `src/modules/publishing/capabilities.ts`
- Modify: `src/modules/publishing/wechat-api/publisher.ts`
- Create: `src/modules/publishing/wechat-api/status.ts`
- Test: `tests/integration/publishing/wechat-publish.test.ts`
- Test: `tests/integration/publishing/wechat-mass-send.test.ts`
- Test: `tests/unit/publishing/capabilities.test.ts`

**Interfaces:**
- Produces: `PublisherCapabilities = { connected, draft, publish, massSend, checkedAt, reasons }`
- Produces: `submitPublish(mediaId): Promise<{ publishId: string }>`
- Produces: `pollPublishStatus(publishId, policy): Promise<PublishReceipt>`
- Produces: `sendAll(mediaId, targetFilter): Promise<{ messageId: string }>`

- [ ] **Step 1: Write failing publish-success, ambiguous-timeout, and mass-send-authorization tests**

```ts
// tests/integration/publishing/wechat-publish.test.ts
it("marks a publish receipt ambiguous when status remains unknown after submission", async () => {
  const server = createMockWechatServer().withPublishSubmit("pub-1").withPublishStatus("unknown");
  const receipt = await createWechatApiPublisher(server.settings, server.fetch).publish(publishInput({ target: "publish" }));
  expect(receipt).toMatchObject({ status: "ambiguous", publishId: "pub-1" });
});
```

```ts
// tests/integration/publishing/wechat-mass-send.test.ts
it("sends to the explicitly configured follower target", async () => {
  const server = createMockWechatServer().withMassSend("message-1");
  const receipt = await createWechatApiPublisher(server.settings, server.fetch).publish(publishInput({ target: "mass_send", massSendFilter: { isToAll: false, tagId: 7 } }));
  expect(server.lastJson("/cgi-bin/message/mass/sendall").filter).toEqual({ is_to_all: false, tag_id: 7 });
  expect(receipt).toMatchObject({ status: "mass_sent", externalId: "message-1" });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/integration/publishing/wechat-publish.test.ts tests/integration/publishing/wechat-mass-send.test.ts tests/unit/publishing/capabilities.test.ts`

Expected: FAIL because publish/status/capability behavior does not exist.

- [ ] **Step 3: Implement submit/status polling, mass-send request, and persisted capability results**

```ts
// src/modules/publishing/wechat-api/status.ts
export async function pollPublishStatus(client: WechatApiClient, token: string, publishId: string, policy = { attempts: 8, intervalMs: 2000 }) {
  for (let attempt = 0; attempt < policy.attempts; attempt++) { const result = await client.request<any>("/cgi-bin/freepublish/get", { method: "POST", token, headers: { "content-type": "application/json" }, body: JSON.stringify({ publish_id: publishId }) }); if (result.publish_status === 0) return { status: "published" as const, externalId: result.article_id, publishId, raw: result }; if (result.publish_status === 2) throw new WechatPublishRejectedError(result.fail_idx); await sleep(policy.intervalMs); }
  return { status: "ambiguous" as const, publishId, raw: { reason: "status_poll_timeout" } };
}
```

The API adapter must always create a draft first. `publish` then calls `/cgi-bin/freepublish/submit`; `mass_send` calls the configured official mass-send endpoint with an explicit target filter. Capability state is updated from connection tests and typed WeChat permission errors. A failed capability test disables the corresponding UI action without deleting credentials.

- [ ] **Step 4: Run publish, mass-send, and capability tests**

Run: `npm test -- tests/integration/publishing/wechat-publish.test.ts tests/integration/publishing/wechat-mass-send.test.ts tests/unit/publishing/capabilities.test.ts`

Expected: published status returns external identifiers; poll timeout returns ambiguous; mass send includes the exact configured follower filter and receipt identifier.

- [ ] **Step 5: Commit**

```bash
git add src/modules/publishing/capabilities.ts src/modules/publishing/wechat-api tests/integration/publishing/wechat-publish.test.ts tests/integration/publishing/wechat-mass-send.test.ts tests/unit/publishing/capabilities.test.ts
git commit -m "feat: publish and mass send through wechat api"
```

### Task 4: Add dedicated Playwright session and login-state detection

**Files:**
- Create: `src/modules/publishing/browser/session.ts`
- Create: `src/modules/publishing/browser/selectors.ts`
- Create: `src/modules/publishing/browser/login.ts`
- Create: `src/app/api/settings/wechat/browser/open-login/route.ts`
- Create: `src/app/api/settings/wechat/browser/status/route.ts`
- Create: `tests/helpers/wechat-editor-fixture.ts`
- Test: `tests/unit/publishing/browser-session.test.ts`
- Test: `tests/integration/publishing/browser-login.test.ts`

**Interfaces:**
- Produces: `BrowserSession.open(): Promise<BrowserContext>`
- Produces: `BrowserLoginService.status(): Promise<"logged_in" | "logged_out" | "unknown">`
- Produces: `openLoginWindow(): Promise<void>`
- Produces: profile directory `${DATA_DIR}/playwright-profile/wechat`

- [ ] **Step 1: Write failing profile isolation and login-state tests**

```ts
// tests/unit/publishing/browser-session.test.ts
it("always launches with the application-owned profile directory", async () => {
  const launchPersistentContext = vi.fn().mockResolvedValue(fakeContext);
  await createBrowserSession({ profileDir: "/data/playwright-profile/wechat", launchPersistentContext }).open();
  expect(launchPersistentContext).toHaveBeenCalledWith("/data/playwright-profile/wechat", expect.objectContaining({ headless: false }));
});
```

`tests/helpers/wechat-editor-fixture.ts` defines `startWechatEditorFixture(state = "logged_in")` and serves deterministic local login/editor pages. The unit test defines `fakeContext` inline; the integration login test uses the fixture's `baseUrl`, isolated `profileDir`, and `close()` method. No test opens the real WeChat site.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/unit/publishing/browser-session.test.ts tests/integration/publishing/browser-login.test.ts`

Expected: FAIL because browser session services do not exist.

- [ ] **Step 3: Implement persistent context, centralized selectors, status detection, and visible login launch**

```ts
// src/modules/publishing/browser/session.ts
import { chromium } from "playwright";
export function createBrowserSession(options: BrowserSessionOptions) {
  return { open() { return (options.launchPersistentContext ?? chromium.launchPersistentContext)(options.profileDir, { headless: false, viewport: { width: 1440, height: 960 }, args: ["--disable-blink-features=AutomationControlled"] }); } };
}
```

Selectors must be centralized in `selectors.ts` and support multiple locator strategies by visible Chinese labels and stable attributes. Login status must not infer success from URL alone; it must confirm an authenticated navigation element. On expiry, save a sanitized screenshot and emit a `login_expired` notification.

- [ ] **Step 4: Run browser-session tests with a local fixture server**

Run: `npm test -- tests/unit/publishing/browser-session.test.ts tests/integration/publishing/browser-login.test.ts`

Expected: tests pass for logged-in, logged-out, and unknown fixture pages; the configured profile directory is always used.

- [ ] **Step 5: Commit**

```bash
git add src/modules/publishing/browser src/app/api/settings/wechat/browser tests/helpers/wechat-editor-fixture.ts tests/unit/publishing/browser-session.test.ts tests/integration/publishing/browser-login.test.ts
git commit -m "feat: manage isolated wechat browser sessions"
```

### Task 5: Implement browser draft, publish, and mass-send adapter

**Files:**
- Create: `src/modules/publishing/browser/editor.ts`
- Create: `src/modules/publishing/browser/publisher.ts`
- Create: `src/modules/publishing/browser/evidence.ts`
- Modify: `tests/helpers/wechat-editor-fixture.ts`
- Test: `tests/integration/publishing/browser-draft.test.ts`
- Test: `tests/integration/publishing/browser-submit.test.ts`

**Interfaces:**
- Implements: `Publisher`
- Produces: browser receipts with page evidence, detected draft identifier where available, and screenshot paths on error
- Produces: `fillArticle(page, input)`, `saveDraft(page)`, `submitPublish(page, target)`

- [ ] **Step 1: Write failing local-fixture browser draft test**

```ts
// tests/integration/publishing/browser-draft.test.ts
it("fills title, author, summary, html, cover, and saves a draft", async () => {
  const fixture = await startWechatEditorFixture();
  const publisher = createBrowserPublisher({ session: fixture.session, startUrl: fixture.url });
  const receipt = await publisher.publish(publishInput({ target: "draft" }));
  expect(await fixture.editorState()).toMatchObject({ title: "测试文章", author: "HL", summary: "测试摘要", saved: true });
  expect(receipt.status).toBe("draft_saved");
});
```

Extend `tests/helpers/wechat-editor-fixture.ts` with editable title/author/summary/content/cover controls, deterministic draft/publish/mass-send confirmations, `session`, `url`, `editorState()`, and ambiguous post-click mode. Tests import `publishInput` from the declared publishing fixture module.

- [ ] **Step 2: Run browser adapter tests to verify they fail**

Run: `npm test -- tests/integration/publishing/browser-draft.test.ts tests/integration/publishing/browser-submit.test.ts`

Expected: FAIL because browser editor and publisher do not exist.

- [ ] **Step 3: Implement visible, stepwise UI automation with evidence capture**

```ts
// src/modules/publishing/browser/publisher.ts
export function createBrowserPublisher(context: BrowserPublisherContext): Publisher {
  return { type: "browser", checkConnection: () => context.login.capabilities(), async publish(input) { const browser = await context.session.open(); const page = browser.pages()[0] ?? await browser.newPage(); try { await page.goto(context.startUrl); await context.login.requireLoggedIn(page); await fillArticle(page, input); if (input.target === "draft") { await saveDraft(page); return { status: "draft_saved", raw: await captureEvidence(page) }; } await submitPublish(page, input.target); return await detectBrowserReceipt(page, input.target); } catch (error) { const evidence = await captureFailure(page, input.attemptId); throw new BrowserPublishError(classifyBrowserError(error), evidence); } finally { await browser.close(); } } };
}
```

Each irreversible browser action must wait for the expected confirmation state. If the click occurs but success cannot be confirmed, return an ambiguous receipt and do not click again. Real selectors are maintained in one file and documented with last verified page labels.

- [ ] **Step 4: Run fixture-based browser publishing tests**

Run: `npm test -- tests/integration/publishing/browser-draft.test.ts tests/integration/publishing/browser-submit.test.ts`

Expected: draft fixture saves successfully; publish fixture returns success; missing confirmation returns ambiguous with screenshot evidence.

- [ ] **Step 5: Commit**

```bash
git add src/modules/publishing/browser tests/helpers/wechat-editor-fixture.ts tests/integration/publishing/browser-draft.test.ts tests/integration/publishing/browser-submit.test.ts
git commit -m "feat: publish through wechat browser automation"
```

### Task 6: Add idempotent publishing orchestration and safe fallback

**Files:**
- Create: `src/modules/publishing/orchestrator.ts`
- Create: `src/modules/publishing/safety.ts`
- Create: `src/modules/jobs/publish-handler.ts`
- Modify: `src/modules/jobs/handlers.ts`
- Modify: `src/modules/workflows/service.ts`
- Create: `tests/helpers/orchestrator-harness.ts`
- Test: `tests/integration/publishing/orchestrator.test.ts`
- Test: `tests/integration/publishing/fallback.test.ts`

**Interfaces:**
- Produces: `PublishingOrchestrator.publishArticle(command): Promise<PublishReceipt>`
- Consumes: article snapshot, Publisher registry, capabilities, workflow authorization, repository, notifications
- Produces: workflow pause after configured critical-failure threshold

- [ ] **Step 1: Write failing duplicate, fallback, and ambiguous-result tests**

```ts
// tests/integration/publishing/fallback.test.ts
it("falls back only when the primary fails before submission", async () => {
  const primary = fakePublisher({ error: { kind: "connection", submissionStarted: false } });
  const fallback = fakePublisher({ receipt: { status: "draft_saved", externalId: "browser-draft" } });
  const receipt = await createOrchestratorHarness({ primary, fallback, fallbackEnabled: true }).publishDraft();
  expect(receipt.externalId).toBe("browser-draft");
});
it("does not fall back after an ambiguous primary submission", async () => {
  const primary = fakePublisher({ receipt: { status: "ambiguous", publishId: "pub-1" } });
  const fallback = fakePublisher();
  await expect(createOrchestratorHarness({ primary, fallback, fallbackEnabled: true }).publishDraft()).resolves.toMatchObject({ status: "ambiguous" });
  expect(fallback.publish).not.toHaveBeenCalled();
});
```

`tests/helpers/orchestrator-harness.ts` defines `createOrchestratorHarness(options)` with migrated attempts/snapshot repositories, configurable primary/fallback publishers, capabilities, authorization, notifications, and `publishDraft()`. It reuses `fakePublisher` and `publishInput` from `tests/helpers/publishing-fixtures.ts` and owns cleanup.

- [ ] **Step 2: Run orchestration tests to verify they fail**

Run: `npm test -- tests/integration/publishing/orchestrator.test.ts tests/integration/publishing/fallback.test.ts`

Expected: FAIL because orchestrator and safety gates do not exist.

- [ ] **Step 3: Implement preflight gates, immutable attempt, duplicate block, and fallback classification**

```ts
// src/modules/publishing/orchestrator.ts
export function createPublishingOrchestrator(context: PublishingContext) {
  return { async publishArticle(command: PublishCommand) { const snapshot = await context.snapshots.createImmutable(command.articleId); const validation = validatePublishSnapshot(snapshot, command.target); if (!validation.ok) throw new PublishValidationError(validation.issues); await context.safety.assertAuthorized(command, snapshot); const duplicate = await context.attempts.findRecentFingerprint(snapshot.fingerprint); if (duplicate && !command.duplicateOverride) throw new DuplicatePublishError(duplicate.articleId); const attempt = await context.attempts.startAttempt(command, snapshot); const primary = context.publishers.get(command.publisherType); try { const receipt = await primary.publish(toPublishInput(attempt, snapshot)); await context.attempts.applyReceipt(attempt.id, receipt); return receipt; } catch (error) { const classified = classifyPublishError(error); if (command.fallbackEnabled && !classified.submissionStarted && classified.retryableBeforeSubmit) { const fallback = context.publishers.get(otherPublisher(command.publisherType)); const receipt = await fallback.publish(toPublishInput(attempt, snapshot)); await context.attempts.applyReceipt(attempt.id, receipt); return receipt; } await context.attempts.applyError(attempt.id, classified); throw error; } } };
}
```

Safety checks must confirm current capability timestamp, mass-send authorization, unchanged workflow revision, article fingerprint, and no unresolved ambiguous attempt. Three consecutive critical failures pause the workflow and emit `workflow_paused`. Browser login expiry before any external submission pauses the publish job as `paused_login`; after the user re-authenticates, resume uses the same immutable snapshot and attempt identity and runs only the publish stage. Any expiry or connection loss after submission may have started is classified `ambiguous` and cannot auto-resume or fall back.

- [ ] **Step 4: Run all orchestrator and worker publish-handler tests**

Run: `npm test -- tests/integration/publishing/orchestrator.test.ts tests/integration/publishing/fallback.test.ts`

Expected: duplicate content is blocked, safe fallback works, ambiguous results never retry, and critical failures pause at threshold.

- [ ] **Step 5: Commit**

```bash
git add src/modules/publishing/orchestrator.ts src/modules/publishing/safety.ts src/modules/jobs/publish-handler.ts src/modules/jobs/handlers.ts src/modules/workflows/service.ts tests/helpers/orchestrator-harness.ts tests/integration/publishing/orchestrator.test.ts tests/integration/publishing/fallback.test.ts
git commit -m "feat: orchestrate idempotent wechat publishing"
```

### Task 7: Build WeChat setup, manual publish controls, and publish records

**Files:**
- Create: `src/app/settings/wechat-settings.tsx`
- Create: `src/app/settings/wechat-api-form.tsx`
- Create: `src/app/settings/wechat-browser-form.tsx`
- Create: `src/app/api/settings/wechat/api/route.ts`
- Create: `src/app/api/settings/wechat/api/test/route.ts`
- Create: `src/app/api/articles/[articleId]/publish/route.ts`
- Create: `src/app/publishing/page.tsx`
- Create: `src/app/publishing/[attemptId]/page.tsx`
- Modify: `src/app/settings/page.tsx`
- Modify: `src/app/articles/[articleId]/article-editor.tsx`
- Create: `tests/e2e/helpers/publishing.ts`
- Test: `tests/e2e/publishing.spec.ts`

**Interfaces:**
- Produces: encrypted API credential endpoints
- Produces: connection/capability cards for API and browser
- Produces: manual publish confirmation modal
- Produces: attempt list/detail pages with redacted request, receipt, errors, and evidence

- [ ] **Step 1: Write failing connection and manual draft browser journey**

```ts
// tests/e2e/publishing.spec.ts
test("connects a mocked API account and saves an approved article as draft", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/settings");
  await page.getByLabel("AppID").fill("wx-test");
  await page.getByLabel("AppSecret").fill("secret-test");
  await page.getByRole("button", { name: "测试公众号 API" }).click();
  await expect(page.getByText("草稿能力可用")).toBeVisible();
  await openApprovedArticle(page);
  await page.getByRole("button", { name: "发布" }).click();
  await page.getByLabel("仅保存草稿").check();
  await page.getByRole("button", { name: "确认执行" }).click();
  await expect(page.getByText("已保存到公众号草稿箱")).toBeVisible();
});
```

`tests/e2e/helpers/publishing.ts` imports `loginAsAdmin` from the Phase 1 helper and exports `openApprovedArticle(page)`, `openAuthorizedMassSendWorkflow(page)`, and `openArticleWithAmbiguousAttempt(page)`. Each helper seeds state through local test-only APIs and navigates to a stable page before returning.

- [ ] **Step 2: Run the e2e test to verify it fails**

Run: `npm run test:e2e -- tests/e2e/publishing.spec.ts`

Expected: FAIL because settings and publishing UI do not exist.

- [ ] **Step 3: Implement setup forms, explicit confirmation, capability display, and audit views**

```tsx
// confirmation core in article-editor.tsx
<PublishDialog article={article} capabilities={capabilities} onConfirm={async (command) => { const response = await fetch(`/api/articles/${article.id}/publish`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(command) }); const result = await response.json(); if (!response.ok) throw result; router.push(`/publishing/${result.attemptId}`); }} />
```

The dialog must use three separate labels: `保存到草稿箱`, `发布文章`, and `群发给粉丝`. Mass send shows target, time, account, workflow authorization, and duplicate status before enabling confirmation. Publish detail must redact secrets and show whether fallback was used.

- [ ] **Step 4: Run browser, type, and production-build checks**

Run: `npm run test:e2e -- tests/e2e/publishing.spec.ts && npm run typecheck && npm run build`

Expected: mocked API setup saves encrypted credentials, capability cards render, draft action succeeds, and attempt detail shows the receipt.

- [ ] **Step 5: Commit**

```bash
git add src/app/settings src/app/api/settings/wechat src/app/api/articles/*/publish src/app/publishing src/app/articles/*/article-editor.tsx tests/e2e/helpers/publishing.ts tests/e2e/publishing.spec.ts
git commit -m "feat: add wechat connection and publish workspace"
```

### Task 8: Verify full safety, recovery, and real-account manual smoke procedure

**Files:**
- Create: `tests/e2e/publishing-safety.spec.ts`
- Create: `tests/integration/publishing/restart-recovery.test.ts`
- Create: `docs/operations/local-setup.md`
- Create: `docs/operations/wechat-connection.md`
- Create: `docs/operations/publishing-safety.md`
- Modify: `README.md`

**Interfaces:**
- Produces: documented local startup, credential setup, browser login, capability test, backup, and safe real-account smoke test
- Produces: regression tests for ambiguous attempts, restart recovery, duplicate block, authorization revocation, login-expiry resume, and missed mass send
- Consumes: `loginAsAdmin`, `openAuthorizedMassSendWorkflow`, and `openArticleWithAmbiguousAttempt` from declared E2E helpers

- [ ] **Step 1: Write the final failing safety suite**

```ts
// tests/e2e/publishing-safety.spec.ts
test("critical changes revoke mass-send authorization", async ({ page }) => {
  await loginAsAdmin(page);
  await openAuthorizedMassSendWorkflow(page);
  await page.getByRole("link", { name: "发布设置" }).click();
  await page.getByLabel("发布时间").fill("21:00");
  await page.getByRole("button", { name: "保存工作流" }).click();
  await expect(page.getByText("工作流已暂停，需要重新授权群发")).toBeVisible();
});
test("an ambiguous attempt blocks another submission", async ({ page }) => {
  await openArticleWithAmbiguousAttempt(page);
  await expect(page.getByRole("button", { name: "发布" })).toBeDisabled();
  await expect(page.getByText("存在结果未确认的发布记录")).toBeVisible();
});
```

```ts
// tests/integration/publishing/restart-recovery.test.ts
it("resumes only the browser publish stage after login is restored", async () => {
  const harness = createPublishingRecoveryHarness({ browserLogin: "expired", submissionStarted: false });
  const run = await harness.workflowAtPublishStage();
  await harness.handlePublish(run.id);
  expect(await harness.jobs.state(run.publishJobId)).toBe("paused_login");
  await harness.restoreBrowserLogin();
  await harness.resume(run.publishJobId);
  expect(harness.executedStages).toEqual(["publish", "publish"]);
  expect(harness.publisher.submissions).toHaveLength(1);
});

it("never automatically catches up a missed mass send", async () => {
  const harness = createPublishingRecoveryHarness();
  const run = await harness.missedMassSend("2026-07-14T12:00:00Z");
  await harness.recover(new Date("2026-07-15T00:00:00Z"));
  expect(await harness.runs.get(run.id)).toMatchObject({ status: "paused", pausedReason: "missed_mass_send_confirmation" });
  expect(harness.publisher.submissions).toHaveLength(0);
});
```

The integration test file defines `createPublishingRecoveryHarness` with migrated workflow/job/publish repositories, deterministic publisher and login-state adapters, and cleanup. A login-expired error before submission pauses the existing publish job and emits `login_expired`; re-login resumes that job with the same immutable snapshot and attempt identity without rerunning content stages. If expiry or transport loss occurs after submission may have started, the attempt becomes `ambiguous` and remains manual. A missed mass send is always paused for explicit confirmation and is never enqueued automatically by restart recovery.

- [ ] **Step 2: Run the full suite to expose remaining gaps**

Run: `npm test && npm run test:e2e -- tests/e2e/publishing-safety.spec.ts`

Expected: new safety tests fail until all UI and recovery paths are connected.

- [ ] **Step 3: Complete recovery wiring and write exact operational documentation**

```md
<!-- docs/operations/publishing-safety.md required checklist -->
# Publishing Safety

1. Test API and browser connections from Settings.
2. Save a non-sensitive test article to Draft before enabling Publish.
3. Confirm the capability card shows the intended action as available.
4. Enable mass send only on one test workflow and verify its target/time summary.
5. Treat an ambiguous attempt as possibly successful; inspect WeChat before resolving it.
6. Never use “retry” to bypass duplicate or ambiguous-result protection.
7. After changing account, method, target, or schedule, re-enable and re-authorize the workflow.
```

`README.md` must provide exact commands for install, migration, development, production local start, tests, data location, backup, and browser profile reset. The real-account smoke procedure must stop at draft save by default; publish and mass send require a human to opt in manually.

- [ ] **Step 4: Run final verification and perform a draft-only manual smoke test**

Run:

```bash
npm test
npm run typecheck
npm run build
npm run test:e2e
npm run dev
```

Expected:

- all automated commands pass;
- Web Server and Worker are both ready;
- mocked API and browser journeys pass;
- restart recovery does not duplicate submission;
- critical changes revoke authorization;
- optional real-account smoke creates one draft only and records its receipt.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e/publishing-safety.spec.ts tests/integration/publishing/restart-recovery.test.ts docs/operations README.md
git commit -m "test: verify publishing safety and operations"
```

## Phase 4 Completion Check

Run:

```bash
npm test
npm run typecheck
npm run build
npm run test:e2e
```

Expected:

- API and browser connections expose current capabilities;
- draft save works through both adapters in controlled tests;
- publish and mass-send actions are explicit and auditable;
- duplicate, authorization, ambiguous-result, fallback, failure-threshold, login-expiry, and restart rules pass;
- no test sends a real mass message;
- local operations documentation enables a new operator to install, connect, back up, recover, and safely run the application.
