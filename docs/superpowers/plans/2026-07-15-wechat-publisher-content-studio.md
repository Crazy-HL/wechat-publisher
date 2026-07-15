# WeChat Publisher AI Content Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a complete manual AI creation flow that recommends topics, generates structured articles and images, supports versioned block editing, and renders WeChat-compatible HTML with mobile preview.

**Architecture:** Extend the Phase 1 database with topic, article, version, block, and asset records. AI providers are hidden behind typed adapters that return Zod-validated structured data. The editor persists block-level changes, while a renderer produces immutable HTML snapshots without coupling content storage to presentation markup.

**Tech Stack:** Phase 1 stack plus Sharp 0.35.3, Marked 18.0.6, sanitize-html 2.17.6, React Hook Form 7.81.0.

## Global Constraints

- Phase 1 must be complete and all its tests must pass before this plan starts.
- AI text and image provider configuration must remain independent.
- Store article content as typed blocks; do not use rendered HTML as the source of truth.
- Every AI result must be editable and every major generation stage must create an article version.
- Regenerating one block must not overwrite user edits in other blocks.
- Topic generation uses only BrandProfile and user-entered keywords in the MVP; no external trend collection.
- Generated and uploaded images are stored under the application data directory and referenced by Asset records.
- No workflow scheduling or real WeChat publishing is added in this phase.

---

## Planned File Map

```text
src/modules/content/schema.ts             topic/article/block schemas
src/modules/content/repository.ts         topic/article/version persistence
src/modules/content/service.ts            editor and version operations
src/modules/ai/text-client.ts              OpenAI-compatible text adapter
src/modules/ai/structured-output.ts        schema validation and repair
src/modules/ai/topic-service.ts            topic recommendation prompts
src/modules/ai/article-service.ts          title/outline/article generation
src/modules/ai/image-client.ts             compatible image adapter
src/modules/ai/image-brief-service.ts      text-generated visual briefs and prompts
src/modules/assets/service.ts              local asset persistence and metadata
src/modules/assets/article-images.ts       candidate generation and article attachment
src/modules/render/markdown.ts             blocks to Markdown
src/modules/render/wechat-html.ts          sanitized WeChat HTML
src/app/create/*                           guided manual creation
src/app/topics/*                           topic library
src/app/articles/*                         article list and editor
src/app/api/topics/*                       topic endpoints
src/app/api/articles/*                     article generation/edit endpoints
src/app/api/assets/*                       image generation/upload endpoints
tests/unit/ai/*                            prompt and structured output tests
tests/integration/content/*                repository and service tests
tests/e2e/content-studio.spec.ts           manual creation journey
```

### Task 1: Add topic, article, version, block, and asset persistence

**Files:**
- Modify: `src/modules/db/schema.ts`
- Modify: `src/modules/db/migrate.ts`
- Create: `src/modules/content/schema.ts`
- Create: `src/modules/content/repository.ts`
- Create: `src/modules/content/service.ts`
- Create: `tests/helpers/content-blocks.ts`
- Test: `tests/integration/content/content-service.test.ts`

**Interfaces:**
- Produces: `ContentBlock`, `ArticleStatus`, `TopicStatus`, `ArticleVersionSource`
- Produces: `createContentService(database)`
- Produces: `createTopic(input)`, `createArticle(input)`, `saveVersion(articleId, source, blocks, metadata)`, `updateBlock(articleId, blockId, patch)`, `restoreVersion(articleId, versionId)`

- [ ] **Step 1: Write the failing version-preservation test**

```ts
// tests/integration/content/content-service.test.ts
it("edits one block without changing sibling blocks and can restore a version", async () => {
  const { database, cleanup } = createTestDatabase();
  const service = createContentService(database);
  const article = await service.createArticle({ title: "初始标题", summary: "摘要", author: "HL", blocks: [{ id: "intro", type: "paragraph", markdown: "第一段" }, { id: "body", type: "paragraph", markdown: "第二段" }] });
  const baseline = await service.saveVersion(article.id, "ai", article.blocks, { title: article.title, summary: article.summary });
  await service.updateBlock(article.id, "body", { markdown: "用户修改的第二段" });
  expect((await service.getArticle(article.id)).blocks).toEqual([{ id: "intro", type: "paragraph", markdown: "第一段" }, { id: "body", type: "paragraph", markdown: "用户修改的第二段" }]);
  await service.restoreVersion(article.id, baseline.id);
  expect((await service.getArticle(article.id)).blocks[1].markdown).toBe("第二段");
  cleanup();
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/content/content-service.test.ts`

Expected: FAIL because the content service does not exist.

- [ ] **Step 3: Implement typed content schemas and transactional version operations**

```ts
// src/modules/content/schema.ts
import { z } from "zod";
export const contentBlockSchema = z.discriminatedUnion("type", [
  z.object({ id: z.string().min(1), type: z.literal("heading"), level: z.union([z.literal(2), z.literal(3)]), markdown: z.string() }),
  z.object({ id: z.string().min(1), type: z.literal("paragraph"), markdown: z.string() }),
  z.object({ id: z.string().min(1), type: z.literal("quote"), markdown: z.string() }),
  z.object({ id: z.string().min(1), type: z.literal("list"), ordered: z.boolean(), items: z.array(z.string()) }),
  z.object({ id: z.string().min(1), type: z.literal("code"), language: z.string().default(""), code: z.string() }),
  z.object({ id: z.string().min(1), type: z.literal("image"), assetId: z.string(), caption: z.string().default(""), alt: z.string().default("") }),
  z.object({ id: z.string().min(1), type: z.literal("divider") })
]);
export type ContentBlock = z.infer<typeof contentBlockSchema>;
export const articleStatusSchema = z.enum(["idea", "generating", "editing", "awaiting_review", "approved", "scheduled", "publishing", "draft_saved", "published", "mass_sent", "failed", "cancelled"]);
export const articleVersionSourceSchema = z.enum(["ai_title_outline", "ai_draft", "ai_images", "user_edit", "user_image", "user_save", "restore", "review_approved", "render_snapshot", "pre_publish"]);
export type ArticleStatus = z.infer<typeof articleStatusSchema>;
export type ArticleVersionSource = z.infer<typeof articleVersionSourceSchema>;
```

`ArticleVersion` stores immutable `blocksJson` plus nullable `coverAssetId`, `renderedMarkdown`, `renderedHtml`, `theme`, and `color` snapshot fields. `saveVersion` and `restoreVersion` must run in SQLite transactions. Restoring creates a new current version instead of editing the historical row.

```ts
// tests/helpers/content-blocks.ts
export const heading = (id: string, level: 2 | 3, markdown: string): ContentBlock => ({ id, type: "heading", level, markdown });
export const paragraph = (id: string, markdown: string): ContentBlock => ({ id, type: "paragraph", markdown });
export const quote = (id: string, markdown: string): ContentBlock => ({ id, type: "quote", markdown });
export const list = (id: string, items: string[], ordered = false): ContentBlock => ({ id, type: "list", ordered, items });
export const code = (id: string, language: string, value: string): ContentBlock => ({ id, type: "code", language, code: value });
export const image = (id: string, assetId: string, caption = "", alt = ""): ContentBlock => ({ id, type: "image", assetId, caption, alt });
```

- [ ] **Step 4: Run content integration tests**

Run: `npm test -- tests/integration/content/content-service.test.ts`

Expected: PASS; sibling edits remain intact and restoration returns the prior content.

- [ ] **Step 5: Commit**

```bash
git add src/modules/db src/modules/content tests/helpers/content-blocks.ts tests/integration/content
git commit -m "feat: add versioned article content model"
```

### Task 2: Implement the OpenAI-compatible structured text adapter

**Files:**
- Create: `src/modules/ai/errors.ts`
- Create: `src/modules/ai/text-client.ts`
- Create: `src/modules/ai/structured-output.ts`
- Test: `tests/unit/ai/structured-output.test.ts`
- Test: `tests/unit/ai/text-client.test.ts`

**Interfaces:**
- Consumes: decrypted `TextProviderSettings` from Phase 1
- Produces: `TextAiClient.generateJson<T>(request: StructuredTextRequest<T>): Promise<T>`
- Produces: `parseOrRepair<T>(raw: string, schema: ZodType<T>, repair: (raw: string) => Promise<string>): Promise<T>`
- Produces: typed errors `AiTimeoutError`, `AiAuthenticationError`, `AiRateLimitError`, `AiInvalidOutputError`

- [ ] **Step 1: Write failing valid, repair, and terminal-failure tests**

```ts
// tests/unit/ai/structured-output.test.ts
const resultSchema = z.object({ title: z.string(), score: z.number() });
it("returns valid JSON without a repair request", async () => {
  const repair = vi.fn();
  await expect(parseOrRepair('{"title":"A","score":1}', resultSchema, repair)).resolves.toEqual({ title: "A", score: 1 });
  expect(repair).not.toHaveBeenCalled();
});
it("uses exactly one repair request for invalid output", async () => {
  const repair = vi.fn().mockResolvedValue('{"title":"A","score":1}');
  await expect(parseOrRepair("not json", resultSchema, repair)).resolves.toEqual({ title: "A", score: 1 });
  expect(repair).toHaveBeenCalledTimes(1);
});
it("throws AiInvalidOutputError when repaired output is still invalid", async () => {
  await expect(parseOrRepair("bad", resultSchema, async () => "still bad")).rejects.toThrow("AI returned invalid structured output");
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/unit/ai/structured-output.test.ts tests/unit/ai/text-client.test.ts`

Expected: FAIL because the AI adapter modules do not exist.

- [ ] **Step 3: Implement JSON extraction, one repair pass, abort timeout, and HTTP error mapping**

```ts
// src/modules/ai/structured-output.ts
import type { ZodType } from "zod";
import { AiInvalidOutputError } from "./errors";
function extractJson(raw: string) {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  return (fenced ?? raw).trim();
}
export async function parseOrRepair<T>(raw: string, schema: ZodType<T>, repair: (raw: string) => Promise<string>): Promise<T> {
  const parse = (value: string) => schema.safeParse(JSON.parse(extractJson(value)));
  try { const first = parse(raw); if (first.success) return first.data; } catch {}
  const repaired = await repair(raw);
  try { const second = parse(repaired); if (second.success) return second.data; } catch {}
  throw new AiInvalidOutputError("AI returned invalid structured output");
}
```

```ts
// src/modules/ai/text-client.ts
export type StructuredTextRequest<T> = { schema: ZodType<T>; system: string; user: string; temperature?: number };
export function createTextAiClient(settings: TextProviderSettings, fetchImpl = fetch): TextAiClient {
  async function request(messages: Array<{ role: "system" | "user"; content: string }>, temperature: number) {
    const response = await fetchImpl(`${settings.baseUrl.replace(/\/$/, "")}/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" }, body: JSON.stringify({ model: settings.model, messages, temperature, max_tokens: settings.maxOutputTokens }), signal: AbortSignal.timeout(settings.timeoutMs) });
    if (!response.ok) throw mapAiHttpError(response.status);
    const json = await response.json() as any;
    return String(json.choices?.[0]?.message?.content ?? "");
  }
  return { async generateJson<T>({ schema, system, user, temperature = settings.temperature }: StructuredTextRequest<T>) { const raw = await request([{ role: "system", content: system }, { role: "user", content: user }], temperature); return parseOrRepair(raw, schema, (invalid) => request([{ role: "system", content: "Repair the response into valid JSON only." }, { role: "user", content: invalid }], 0)); } };
}
```

- [ ] **Step 4: Run adapter tests**

Run: `npm test -- tests/unit/ai/structured-output.test.ts tests/unit/ai/text-client.test.ts`

Expected: all adapter tests pass and each HTTP status maps to the expected typed error.

- [ ] **Step 5: Commit**

```bash
git add src/modules/ai tests/unit/ai
git commit -m "feat: add structured text ai adapter"
```

### Task 3: Add brand-aware topic recommendation and topic library

**Files:**
- Create: `src/modules/ai/topic-service.ts`
- Create: `src/app/api/topics/recommend/route.ts`
- Create: `src/app/api/topics/route.ts`
- Create: `src/app/topics/page.tsx`
- Create: `src/app/topics/topic-list.tsx`
- Test: `tests/unit/ai/topic-service.test.ts`
- Test: `tests/e2e/topics.spec.ts`

**Interfaces:**
- Consumes: `BrandProfile`, `TextAiClient`, content topic repository
- Produces: `recommendTopics(input: { columns: string[]; keywords: string[]; count: number; freshness: "evergreen" | "balanced"; instructions?: string }): Promise<TopicRecommendation[]>`
- Produces: `TopicRecommendation = { title, angle, audienceBenefit, rationale, column }`

- [ ] **Step 1: Write the failing prompt-boundary test**

```ts
// tests/unit/ai/topic-service.test.ts
it("builds recommendations only from brand and workflow input", async () => {
  const client = { generateJson: vi.fn().mockResolvedValue([{ title: "AI 内容自动化的三个边界", angle: "从风险控制切入", audienceBenefit: "建立可执行流程", rationale: "符合产品观察栏目", column: "产品观察" }]) } as any;
  const service = createTopicService(client, brandFixture);
  await service.recommendTopics({ columns: ["产品观察"], keywords: ["AI 产品"], count: 5, freshness: "evergreen", instructions: "避免热点" });
  const request = client.generateJson.mock.calls[0][0];
  expect(request.user).toContain("AI 产品");
  expect(request.user).not.toMatch(/RSS|联网搜索|实时热榜/);
});
```

The same test file defines `brandFixture` with positioning, audience, tone, columns, keywords, and forbidden phrases; no network/search dependency is included in the fixture.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/ai/topic-service.test.ts`

Expected: FAIL because `createTopicService` does not exist.

- [ ] **Step 3: Implement the schema, prompt, persistence endpoint, and topic list**

```ts
// src/modules/ai/topic-service.ts
const topicRecommendationSchema = z.object({ title: z.string().min(4).max(80), angle: z.string().min(1).max(300), audienceBenefit: z.string().min(1).max(300), rationale: z.string().min(1).max(300), column: z.string().min(1).max(50) });
const topicRecommendationsSchema = z.array(topicRecommendationSchema).min(1).max(10);
export function createTopicService(client: TextAiClient, brand: BrandProfile) {
  return { recommendTopics(input: TopicRecommendationInput) { return client.generateJson({ schema: topicRecommendationsSchema, system: `你是公众号选题编辑。品牌定位：${brand.positioning}。目标读者：${brand.audience}。语气：${brand.tone}。禁止表达：${brand.forbiddenPhrases.join("、")}。只根据提供的信息策划，不声称掌握实时热点。`, user: JSON.stringify(input) }); } };
}
```

The topic page must show candidate, adopted, discarded, and published filters. “采用” creates an article in `idea` state without generating content yet.

- [ ] **Step 4: Run unit and browser topic tests**

Run: `npm test -- tests/unit/ai/topic-service.test.ts && npm run test:e2e -- tests/e2e/topics.spec.ts`

Expected: recommendation request saves candidates; adopting one creates exactly one linked article.

- [ ] **Step 5: Commit**

```bash
git add src/modules/ai/topic-service.ts src/app/api/topics src/app/topics tests/unit/ai/topic-service.test.ts tests/e2e/topics.spec.ts
git commit -m "feat: recommend and manage article topics"
```

### Task 4: Generate titles, outline, summary, and structured article blocks

**Files:**
- Create: `src/modules/ai/article-schemas.ts`
- Create: `src/modules/ai/article-service.ts`
- Create: `src/app/api/articles/route.ts`
- Create: `src/app/api/articles/[articleId]/generate/route.ts`
- Create: `src/app/create/page.tsx`
- Create: `src/app/create/create-article-form.tsx`
- Test: `tests/unit/ai/article-service.test.ts`
- Create: `tests/helpers/article-generation.ts`
- Test: `tests/integration/content/article-generation.test.ts`

**Interfaces:**
- Produces: `TitleOutlineResult`, `ArticleDraftResult`
- Produces: `generateTitleAndOutline(context)`, `generateDraft(context, selectedTitle, outline)`
- Produces: article creation route supporting `mode: "ai" | "manual"`
- Produces: article generation route with stage values `title_outline` and `draft`

- [ ] **Step 1: Write the failing generation-order test**

```ts
// tests/integration/content/article-generation.test.ts
it("persists title-outline and draft as separate immutable versions", async () => {
  const harness = createArticleGenerationHarness();
  const article = await harness.createIdea("让 AI 接管公众号工作流");
  await harness.generate(article.id, "title_outline");
  await harness.selectTitle(article.id, "自动化真正替你省下了什么");
  await harness.generate(article.id, "draft");
  const versions = await harness.content.listVersions(article.id);
  expect(versions.map((item) => item.source)).toEqual(["ai_title_outline", "ai_draft"]);
  expect((await harness.content.getArticle(article.id)).blocks.length).toBeGreaterThan(3);
});

it("creates a manual article without calling an AI provider", async () => {
  const harness = createArticleGenerationHarness();
  const article = await harness.createManual({ title: "我的文章", summary: "手写摘要", markdown: "第一段" });
  expect(harness.providerCalls).toHaveLength(0);
  expect((await harness.content.getArticle(article.id)).status).toBe("editing");
});
```

`tests/helpers/article-generation.ts` defines `createArticleGenerationHarness`. It creates an in-memory content service, injects deterministic title/outline and draft AI responses, exposes `createIdea`, `createManual`, `generate`, `selectTitle`, `providerCalls`, and `content`, and provides cleanup through `dispose`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/content/article-generation.test.ts`

Expected: FAIL because article generation service and routes do not exist.

- [ ] **Step 3: Implement explicit schemas and staged generation**

```ts
// src/modules/ai/article-schemas.ts
export const titleOutlineResultSchema = z.object({ titles: z.array(z.object({ title: z.string().min(4).max(80), rationale: z.string().max(200) })).min(3).max(8), recommendedTitle: z.string().min(4).max(80), summary: z.string().min(10).max(240), outline: z.array(z.object({ heading: z.string().min(2).max(80), purpose: z.string().min(2).max(300) })).min(2).max(12) });
export const articleDraftResultSchema = z.object({ summary: z.string().min(10).max(240), blocks: z.array(contentBlockSchema).min(4).max(80) });
```

```ts
// src/modules/ai/article-service.ts
export function createArticleAiService(client: TextAiClient, brand: BrandProfile) {
  return {
    generateTitleAndOutline(topic: Topic) { return client.generateJson({ schema: titleOutlineResultSchema, system: brandSystemPrompt(brand), user: `为以下选题生成标题、摘要和大纲：${JSON.stringify(topic)}` }); },
    generateDraft(input: { topic: Topic; title: string; outline: OutlineItem[] }) { return client.generateJson({ schema: articleDraftResultSchema, system: `${brandSystemPrompt(brand)} 正文必须具体、可实践，区块 id 必须唯一。`, user: JSON.stringify(input) }); }
  };
}
```

The creation form provides two explicit paths: AI-assisted creation from a typed idea or adopted topic, and an empty manual article with editable title, summary, and starter paragraph. Manual creation must not call either AI provider. AI mode presents multiple generated titles, allows selecting or editing the chosen title, and allows the outline to be edited before draft generation.

The generation route must set article status to `generating`, persist the successful stage version, then set it to `editing`. On a typed AI error it sets `failed` with a sanitized message but does not delete earlier versions.

- [ ] **Step 4: Run generation tests**

Run: `npm test -- tests/unit/ai/article-service.test.ts tests/integration/content/article-generation.test.ts`

Expected: tests pass; two AI generation stages create two distinct versions, and manual mode creates an editable article without any provider call.

- [ ] **Step 5: Commit**

```bash
git add src/modules/ai/article-schemas.ts src/modules/ai/article-service.ts src/app/api/articles src/app/create tests/unit/ai/article-service.test.ts tests/helpers/article-generation.ts tests/integration/content/article-generation.test.ts
git commit -m "feat: generate structured article drafts"
```

### Task 5: Generate image briefs, multiple candidates, and locally stored article images

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `src/modules/db/schema.ts`
- Modify: `src/modules/db/migrate.ts`
- Create: `src/modules/ai/image-client.ts`
- Create: `src/modules/ai/image-brief-service.ts`
- Create: `src/modules/assets/service.ts`
- Create: `src/modules/assets/article-images.ts`
- Create: `src/app/api/articles/[articleId]/images/route.ts`
- Create: `src/app/api/assets/upload/route.ts`
- Create: `tests/helpers/article-images.ts`
- Test: `tests/unit/ai/image-client.test.ts`
- Test: `tests/unit/ai/image-brief-service.test.ts`
- Test: `tests/integration/content/assets.test.ts`
- Test: `tests/integration/content/article-images.test.ts`

**Interfaces:**
- Consumes: independent decrypted `ImageProviderSettings`, `TextAiClient`, current article context, and an optional temporary instruction
- Produces: `ImageAiClient.generate({ prompt, size, quality, customParameters }): Promise<GeneratedImage>`
- Produces: `createImageBriefService(textClient, brand).createBrief({ article, role, blockId?, instruction? })`
- Produces: `generateImageCandidates(articleId, { role: "cover" | "inline", blockId?, count, instruction? })`
- Produces: `selectImageCandidate(articleId, { assetId, role, blockId? })` and upload replacement through the same attachment path
- Produces: `AssetService.saveGenerated`, `saveUpload`, `read`, `deleteUnreferenced`

- [ ] **Step 1: Write failing brief-first, multi-candidate, inline-image, URL/base64, and upload tests**

```ts
// tests/integration/content/article-images.test.ts
it("creates a text brief before generating cover candidates and attaches only the selected cover", async () => {
  const harness = createArticleImagesHarness();
  const article = await harness.articleWithBlocks([paragraph("intro", "正文开头")]);
  const candidates = await harness.images.generateImageCandidates(article.id, { role: "cover", count: 3, instruction: "不要出现人物" });
  expect(harness.calls.map((call) => call.kind)).toEqual(["brief", "image", "image", "image"]);
  expect(candidates).toHaveLength(3);
  expect(new Set(candidates.map((item) => item.candidateGroupId)).size).toBe(1);
  await harness.images.selectImageCandidate(article.id, { role: "cover", assetId: candidates[1].id });
  expect((await harness.content.getArticle(article.id)).coverAssetId).toBe(candidates[1].id);
});

it("generates an illustration for one body block without changing its siblings", async () => {
  const harness = createArticleImagesHarness();
  const article = await harness.articleWithBlocks([paragraph("a", "前文"), paragraph("b", "目标区块"), paragraph("c", "后文")]);
  const [candidate] = await harness.images.generateImageCandidates(article.id, { role: "inline", blockId: "b", count: 1 });
  await harness.images.selectImageCandidate(article.id, { role: "inline", blockId: "b", assetId: candidate.id });
  expect((await harness.content.getArticle(article.id)).blocks.map((block) => block.id)).toEqual(["a", "b", expect.stringMatching(/^image-/), "c"]);
});
```

```ts
// tests/unit/ai/image-client.test.ts
it.each([
  [{ data: [{ b64_json: Buffer.from("image").toString("base64") }] }, "base64"],
  [{ data: [{ url: "https://images.test/generated.png" }] }, "url"]
])("normalizes %s image responses", async (payload, source) => {
  const fetchImpl = mockImageFetch(payload);
  const image = await createImageAiClient(imageSettings, fetchImpl).generate({ prompt: "warm editorial cover", size: "1536x1024", quality: "high", customParameters: {} });
  expect(image.source).toBe(source);
  expect(image.bytes.byteLength).toBeGreaterThan(0);
});
```

`tests/helpers/article-images.ts` defines `createArticleImagesHarness` with a real content/asset service, deterministic text-brief and image adapters, temporary asset directory cleanup, and ordered call capture. `tests/integration/content/assets.test.ts` covers safe local upload replacement, while `tests/unit/ai/image-brief-service.test.ts` asserts that brand, article context, target block, and temporary instructions are included without exposing provider credentials.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/unit/ai/image-client.test.ts tests/unit/ai/image-brief-service.test.ts tests/integration/content/assets.test.ts tests/integration/content/article-images.test.ts`

Expected: FAIL because image brief, candidate, attachment, and asset services do not exist.

- [ ] **Step 3: Install Sharp and implement brief-first generation, candidate persistence, safe upload, and atomic selection**

Run: `npm install --save-exact sharp@0.35.3`

Expected: `package.json` and `package-lock.json` record Sharp 0.35.3.

```ts
// src/modules/ai/image-client.ts
export function createImageAiClient(settings: ImageProviderSettings, fetchImpl = fetch): ImageAiClient {
  return { async generate(input) { const response = await fetchImpl(`${settings.baseUrl.replace(/\/$/, "")}/images/generations`, { method: "POST", headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" }, body: JSON.stringify({ ...settings.customParameters, ...input.customParameters, model: settings.model, prompt: input.prompt, size: input.size, quality: input.quality }), signal: AbortSignal.timeout(settings.timeoutMs) }); if (!response.ok) throw mapAiHttpError(response.status); const item = (await response.json() as any).data?.[0]; if (item?.b64_json) return { source: "base64", bytes: Buffer.from(item.b64_json, "base64") }; if (item?.url) { const image = await fetchImpl(item.url); return { source: "url", bytes: Buffer.from(await image.arrayBuffer()) }; } throw new AiInvalidOutputError("Image provider returned no image"); } };
}
```

`createImageBriefService` must use the text model and a validated schema to produce `{ brief, prompt, negativePrompt?, alt, caption }` before any image request. It follows the prompt hierarchy `built-in → BrandProfile → article context → target block → temporary instruction`. The image API accepts `count` from 1 through 4, creates one `candidateGroupId`, and persists every generated candidate with article id, role, optional target block id, prompt, dimensions, MIME type, local path, and selection state.

`AssetService` must use Sharp to validate bytes, reject animated or unsupported input, cap uploads at 15 MB, strip unsafe metadata, create a normalized PNG/JPEG/WebP output file, and insert the database record only after the file write succeeds. `selectImageCandidate` runs in a transaction: cover selection updates `Article.coverAssetId`; inline selection inserts or replaces one image block immediately after the specified target block while preserving all other blocks. Generated and uploaded replacements share this path, mark the chosen asset selected, and save an immutable `ai_images` or `user_image` article version. Unselected candidates remain available for comparison until explicit cleanup.

In this manual-content phase, typed image-generation failures keep the article editable and show a retry/upload action. Phase 3 will make the same failure terminal for unattended workflow runs.

- [ ] **Step 4: Run image, brief, candidate, and asset tests**

Run: `npm test -- tests/unit/ai/image-client.test.ts tests/unit/ai/image-brief-service.test.ts tests/integration/content/assets.test.ts tests/integration/content/article-images.test.ts`

Expected: brief generation precedes image calls; three cover candidates can be retained while exactly one is selected; a target-block illustration preserves siblings; URL/base64 responses normalize; invalid MIME and oversized uploads fail without orphaned files or database rows.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/modules/db src/modules/ai/image-client.ts src/modules/ai/image-brief-service.ts src/modules/assets src/app/api/articles/*/images src/app/api/assets tests/helpers/article-images.ts tests/unit/ai/image-client.test.ts tests/unit/ai/image-brief-service.test.ts tests/integration/content/assets.test.ts tests/integration/content/article-images.test.ts
git commit -m "feat: generate and manage article image candidates"
```

### Task 6: Build the full block editor, local regeneration, image replacement, and version comparison

**Files:**
- Create: `src/app/articles/page.tsx`
- Create: `src/app/articles/[articleId]/page.tsx`
- Create: `src/app/articles/[articleId]/article-editor.tsx`
- Create: `src/app/articles/[articleId]/block-editor.tsx`
- Create: `src/app/articles/[articleId]/version-drawer.tsx`
- Create: `src/app/api/articles/[articleId]/route.ts`
- Create: `src/app/api/articles/[articleId]/blocks/[blockId]/regenerate/route.ts`
- Create: `src/app/api/articles/[articleId]/versions/route.ts`
- Create: `tests/helpers/block-regeneration.ts`
- Test: `tests/integration/content/block-regeneration.test.ts`
- Test: `tests/e2e/content-studio.spec.ts`

**Interfaces:**
- Consumes: content and AI article services
- Produces: PATCH article metadata and ordered blocks API
- Produces: add, delete, duplicate, and reorder block actions
- Produces: `regenerateBlock(articleId, blockId, instruction)` preserving all sibling blocks
- Consumes: image candidate, selection, and upload APIs from Task 5
- Produces: version list, comparison, explicit save-version, and restore actions

- [ ] **Step 1: Write the failing sibling-preservation regeneration test**

```ts
// tests/integration/content/block-regeneration.test.ts
it("regenerates one block and preserves user-edited siblings", async () => {
  const harness = createBlockRegenerationHarness({ generatedMarkdown: "新的中间段" });
  const article = await harness.articleWithBlocks([paragraph("a", "用户前言"), paragraph("b", "旧中间段"), paragraph("c", "用户结尾")]);
  await harness.regenerate(article.id, "b", "增加一个具体例子");
  expect((await harness.content.getArticle(article.id)).blocks).toEqual([paragraph("a", "用户前言"), paragraph("b", "新的中间段"), paragraph("c", "用户结尾")]);
});
```

`tests/helpers/block-regeneration.ts` defines `createBlockRegenerationHarness` using the real content service and a deterministic block-generation adapter. The test imports `paragraph` from `tests/helpers/content-blocks.ts`; the harness owns database cleanup.

- [ ] **Step 2: Run integration and e2e tests to verify they fail**

Run: `npm test -- tests/integration/content/block-regeneration.test.ts && npm run test:e2e -- tests/e2e/content-studio.spec.ts`

Expected: FAIL because editor routes and components do not exist.

- [ ] **Step 3: Implement autosave, block operations, block-scoped regeneration, image candidate/replacement controls, and version restore UI**

```tsx
// src/app/articles/[articleId]/block-editor.tsx
export function BlockEditor({ block, onChange, onRegenerate }: Props) {
  if (block.type === "divider") return <div className="editor-divider" />;
  if (block.type === "image") return <ImageBlockEditor block={block} onChange={onChange} />;
  const value = block.type === "list" ? block.items.join("\n") : block.markdown;
  return <section className="editor-block"><textarea aria-label={`编辑 ${block.id}`} value={value} onChange={(event) => onChange(toUpdatedBlock(block, event.target.value))} /><button type="button" onClick={() => onRegenerate(block.id)}>重新生成此区块</button></section>;
}
```

The editor uses the confirmed three-column layout: left structure/reorder list, center current-block editor, and right live preview plus metadata; the top bar shows article status, save state, version, review, and publish actions. It must support direct title/summary/body edits, drag reorder, add/delete/duplicate block, caption/alt editing, current-block regeneration with a temporary instruction, cover candidate galleries, target-block illustration generation, candidate reselection, and local upload replacement.

Autosave must debounce PATCH requests, show `保存中/已保存/保存失败`, and never start regeneration or image attachment while an unsaved patch is unresolved. An explicit “保存版本” action creates a user version. Version comparison shows metadata plus block-level added/removed/changed indicators; restoring asks for confirmation and creates a new current version.

- [ ] **Step 4: Run editor integration and browser tests**

Run: `npm test -- tests/integration/content/block-regeneration.test.ts && npm run test:e2e -- tests/e2e/content-studio.spec.ts`

Expected: the browser journey can start from AI recommendations or create an empty manual article; it selects or edits a generated title, reorders/adds/duplicates/deletes blocks, regenerates exactly one block, generates multiple cover candidates, selects one, generates an illustration for a chosen body block, replaces an image with a local upload, edits caption/alt text, saves and restores a version, and reloads with all changes persisted.

- [ ] **Step 5: Commit**

```bash
git add src/app/articles src/app/api/articles tests/helpers/block-regeneration.ts tests/integration/content/block-regeneration.test.ts tests/e2e/content-studio.spec.ts
git commit -m "feat: add versioned article editor"
```

### Task 7: Render sanitized WeChat HTML and mobile preview

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `src/modules/content/service.ts`
- Create: `src/modules/render/markdown.ts`
- Create: `src/modules/render/wechat-html.ts`
- Create: `src/modules/render/themes.ts`
- Create: `src/app/api/articles/[articleId]/preview/route.ts`
- Create: `src/app/articles/[articleId]/wechat-preview.tsx`
- Modify: `src/app/articles/[articleId]/article-editor.tsx`
- Test: `tests/unit/render/wechat-html.test.ts`
- Test: `tests/integration/content/render-snapshot.test.ts`
- Test: `tests/e2e/preview.spec.ts`

**Interfaces:**
- Produces: `blocksToMarkdown(blocks, assets): string`
- Produces: `renderWechatHtml({ blocks, assets, theme, color }): { markdown, html }`
- Produces: `saveRenderedSnapshot(articleId, { markdown, html, theme, color })` creating an immutable article version
- Produces: preview endpoint returning the current generated preview or a selected immutable version snapshot without scripts

- [ ] **Step 1: Write failing renderer safety and semantics tests**

```ts
// tests/unit/render/wechat-html.test.ts
it("renders all supported blocks and strips scripts and event handlers", () => {
  const blocks = [heading("h", 2, "标题"), paragraph("p", "正文 <script>alert(1)</script>"), quote("q", "引用"), list("l", ["一", "二"]), code("c", "ts", "const ok = true;"), { id: "d", type: "divider" } as const, image("i", "asset-1", "说明", "封面")];
  const result = renderWechatHtml({ blocks, assets: new Map([["asset-1", { publicUrl: "/api/assets/asset-1" }]]), theme: "default", color: "#ee7246" });
  expect(result.html).toContain("标题");
  expect(result.html).toContain("blockquote");
  expect(result.html).toContain("<ul");
  expect(result.html).toContain("<code");
  expect(result.html).toContain("<hr");
  expect(result.html).toContain('/api/assets/asset-1');
  expect(result.html).not.toContain("script");
  expect(result.html).not.toMatch(/on\w+=/);
});
```

```ts
// tests/integration/content/render-snapshot.test.ts
it("keeps a rendered HTML version unchanged after later edits", async () => {
  const harness = createRenderSnapshotHarness();
  const article = await harness.article([paragraph("p", "发布前正文")]);
  const snapshot = await harness.renderAndSave(article.id, { theme: "default", color: "#ee7246" });
  await harness.content.updateBlock(article.id, "p", { markdown: "后来修改" });
  expect((await harness.content.getVersion(snapshot.versionId)).renderedHtml).toContain("发布前正文");
  expect((await harness.content.getVersion(snapshot.versionId)).renderedHtml).not.toContain("后来修改");
});
```

The renderer test imports `heading`, `paragraph`, `quote`, `list`, `code`, and `image` from `tests/helpers/content-blocks.ts`. `tests/integration/content/render-snapshot.test.ts` defines `createRenderSnapshotHarness` with real content/render services and cleanup; no undeclared global fixture functions are used.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/render/wechat-html.test.ts tests/integration/content/render-snapshot.test.ts`

Expected: FAIL because the renderer and persisted render snapshots do not exist.

- [ ] **Step 3: Install renderer dependencies and implement deterministic Markdown and sanitized inline-style HTML**

Run: `npm install --save-exact marked@18.0.6 sanitize-html@2.17.6 && npm install --save-dev --save-exact @types/sanitize-html@2.16.1`

Expected: renderer dependencies are pinned in the lockfile.

```ts
// src/modules/render/wechat-html.ts
const allowedTags = ["section", "p", "h2", "h3", "blockquote", "ul", "ol", "li", "strong", "em", "code", "pre", "img", "hr", "a", "br", "span"];
export function renderWechatHtml(input: RenderInput) {
  const markdown = blocksToMarkdown(input.blocks, input.assets);
  const raw = marked.parse(markdown, { async: false }) as string;
  const safe = sanitizeHtml(raw, { allowedTags, allowedAttributes: { a: ["href"], img: ["src", "alt"], "*": ["style"] }, allowedSchemes: ["http", "https", "data"] });
  return { markdown, html: applyWechatTheme(safe, resolveTheme(input.theme, input.color)) };
}
```

`applyWechatTheme` must add only inline styles accepted by WeChat, use the approved warm palette for `default`, and produce deterministic output for the same input. Rendering for preview does not mutate content; explicit preview snapshot creation writes a new immutable `ArticleVersion` containing blocks, cover, theme, color, Markdown, and HTML. Publishing in Phase 4 always consumes one of these saved snapshots rather than rerendering mutable current content silently.

- [ ] **Step 4: Run renderer, browser, type, and build tests**

Run: `npm test && npm run test:e2e -- tests/e2e/preview.spec.ts && npm run typecheck && npm run build`

Expected: all tests pass; preview switches between desktop and 375-pixel mobile frames; generated HTML contains no executable script.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/modules/content/service.ts src/modules/render src/app/api/articles/*/preview src/app/articles/*/wechat-preview.tsx src/app/articles/*/article-editor.tsx tests/unit/render tests/integration/content/render-snapshot.test.ts tests/e2e/preview.spec.ts
git commit -m "feat: render wechat article previews"
```

## Phase 2 Completion Check

Run:

```bash
npm test
npm run typecheck
npm run build
npm run test:e2e
```

Expected:

- brand-aware topics can be generated and adopted;
- a manual article can be generated in explicit stages;
- every major generation creates a version;
- one block or image can be regenerated without overwriting siblings;
- uploaded and generated images persist locally;
- WeChat HTML is deterministic, sanitized, and visible in mobile preview;
- no workflow or publishing behavior is active yet.
