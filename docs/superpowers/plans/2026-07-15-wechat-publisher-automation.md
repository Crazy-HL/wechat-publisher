# WeChat Publisher Workflow Automation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add durable scheduled workflows, a separate background worker, review and unattended modes, restart recovery, content calendar, dashboard metrics, and local notifications.

**Architecture:** Persist workflow definitions, run records, stage records, jobs, leases, and notifications in SQLite. A separate TypeScript worker claims due jobs with short leases, executes idempotent stages through existing Phase 2 services, and checkpoints after each stage. The web process only edits definitions, enqueues commands, and reads progress.

**Tech Stack:** Phase 1–2 stack plus cron-parser 5.6.2, pino 10.3.1, tsx 4.23.1, concurrently 10.0.3.

## Global Constraints

- Phase 1 and Phase 2 must be complete and passing.
- Web request handlers must not execute long AI or image jobs directly.
- Every stage input and output is persisted before the next stage starts.
- A job can be owned by only one active worker lease.
- Review mode must stop after content preparation; unattended mode must stop on any critical validation failure.
- Closing the browser page must not stop the worker.
- Closing the whole program pauses tasks; restart must recover safe work.
- Missed automatic mass-send work is not executed in this phase and must remain blocked for Phase 4.

---

## Planned File Map

```text
src/modules/workflows/schema.ts              workflow configuration schemas
src/modules/workflows/repository.ts          definitions and run records
src/modules/workflows/service.ts             enable/pause/update rules
src/modules/jobs/repository.ts               durable SQLite jobs and leases
src/modules/jobs/worker.ts                   claim/heartbeat/complete loop
src/modules/jobs/handlers.ts                 stage dispatch
src/modules/scheduler/service.ts             cron next-run calculation
src/modules/scheduler/recovery.ts            restart and missed-job policy
src/modules/review/service.ts                 approve/reject/reschedule
src/modules/notifications/service.ts          persisted notifications
src/worker/index.ts                           standalone worker entry
scripts/dev.mjs                               start web plus worker
src/app/workflows/*                           list and sectioned configuration
src/app/reviews/*                             review queue
src/app/calendar/*                            month/week schedule view
src/app/notifications/*                       notification center
src/app/api/workflows/*                       workflow endpoints
src/app/api/reviews/*                         review actions
src/app/api/notifications/*                   read/permission endpoints
tests/unit/workflows/*                        validation and schedule tests
tests/integration/jobs/*                      leases and recovery tests
tests/e2e/automation.spec.ts                  scheduled review journey
```

### Task 1: Persist workflow definitions, runs, stages, jobs, and notifications

**Files:**
- Modify: `src/modules/db/schema.ts`
- Modify: `src/modules/db/migrate.ts`
- Create: `src/modules/workflows/schema.ts`
- Create: `src/modules/workflows/repository.ts`
- Create: `src/modules/workflows/service.ts`
- Create: `tests/helpers/workflows.ts`
- Test: `tests/integration/workflows/workflow-service.test.ts`

**Interfaces:**
- Produces: `WorkflowMode = "review" | "unattended"`
- Produces: `PublishTarget = "draft" | "publish" | "mass_send"`
- Produces: `WorkflowStageName = "topic" | "title_outline" | "draft" | "images" | "render" | "review" | "publish"`
- Produces: `createWorkflowService(database)` with `create`, `update`, `enable`, `pause`, `recordRun`, `recordStage`

- [ ] **Step 1: Write the failing safety-update test**

```ts
// tests/integration/workflows/workflow-service.test.ts
it("pauses an enabled workflow when a critical publishing field changes", async () => {
  const { database, cleanup } = createTestDatabase();
  const service = createWorkflowService(database);
  const workflow = await service.create(workflowFixture({ enabled: true, publishTarget: "draft", publisherType: "api" }));
  const changed = await service.update(workflow.id, { publishTarget: "mass_send" });
  expect(changed.enabled).toBe(false);
  expect(changed.pausedReason).toBe("critical_configuration_changed");
  cleanup();
});
```

```ts
// tests/helpers/workflows.ts
export const workflowFixture = (patch: Partial<WorkflowConfigInput> = {}): WorkflowConfigInput => ({
  name: "每周内容", enabled: false, schedule: "0 20 * * 1", timezone: "Asia/Shanghai", mode: "review", publishTarget: "draft", publisherType: "api", fallbackEnabled: false, ...patch
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/workflows/workflow-service.test.ts`

Expected: FAIL because workflow persistence does not exist.

- [ ] **Step 3: Implement workflow schemas and critical-change pause rules**

```ts
// src/modules/workflows/schema.ts
export const workflowConfigSchema = z.object({
  name: z.string().min(1).max(100), enabled: z.boolean().default(false), schedule: z.string().min(1), timezone: z.string().default("Asia/Shanghai"), mode: z.enum(["review", "unattended"]),
  publishTarget: z.enum(["draft", "publish", "mass_send"]), publisherType: z.enum(["api", "browser"]), fallbackEnabled: z.boolean().default(false), massSendAuthorized: z.boolean().default(false),
  stages: z.object({ topic: topicStageConfigSchema, titleOutline: titleOutlineStageConfigSchema, draft: draftStageConfigSchema, images: imageStageConfigSchema, render: renderStageConfigSchema, review: reviewStageConfigSchema, publish: publishStageConfigSchema })
});
export const criticalWorkflowFields = ["publishTarget", "publisherType", "fallbackEnabled", "massSendAuthorized", "schedule"] as const;
```

The migration must persist each StageRun input snapshot, output snapshot, start/end timestamps, retry count, executor/model identifier, token or image usage JSON, and sanitized error JSON. The service must clear `massSendAuthorized` when `publishTarget`, `publisherType`, or schedule changes, and must prevent enabling an unattended mass-send workflow until Phase 4 capability checks mark the target ready.

- [ ] **Step 4: Run workflow service tests**

Run: `npm test -- tests/integration/workflows/workflow-service.test.ts`

Expected: create/update tests pass and critical changes pause the workflow.

- [ ] **Step 5: Commit**

```bash
git add src/modules/db src/modules/workflows tests/helpers/workflows.ts tests/integration/workflows
git commit -m "feat: persist safe workflow definitions"
```

### Task 2: Add durable SQLite jobs and exclusive worker leases

**Files:**
- Create: `src/modules/jobs/types.ts`
- Create: `src/modules/jobs/repository.ts`
- Create: `src/modules/jobs/worker.ts`
- Create: `src/worker/index.ts`
- Create: `src/worker/context.ts`
- Test: `tests/integration/jobs/job-repository.test.ts`
- Test: `tests/integration/jobs/worker-lease.test.ts`
- Test: `tests/integration/jobs/worker-context.test.ts`

**Interfaces:**
- Produces: `JobType = "start_workflow" | "run_stage" | "resume_run" | "send_notification"`
- Produces: `JobRepository.enqueue`, `claimNext`, `heartbeat`, `complete`, `fail`, `releaseExpiredLeases`
- Produces: `createWorker({ repository, handlers, workerId, pollMs, leaseMs })`
- Consumes: Foundation `loadApplicationDataKey` and `createSettingsService` to bootstrap decrypted settings in Worker memory
- Produces: `createWorkerContext({ databasePath, machineKeyPath }): Promise<WorkerContext>`

- [ ] **Step 1: Write failing two-worker exclusion and lease-expiry tests**

```ts
// tests/integration/jobs/worker-lease.test.ts
it("allows only one worker to claim a job until the lease expires", async () => {
  const clock = fakeClock("2026-07-15T10:00:00Z");
  const { database, cleanup } = createTestDatabase();
  const repo = createJobRepository(database, clock.now);
  await repo.enqueue({ type: "run_stage", payload: { runId: "r1", stage: "topic" }, runAt: clock.now() });
  const first = await repo.claimNext("worker-a", 30_000);
  expect(first?.lockedBy).toBe("worker-a");
  expect(await repo.claimNext("worker-b", 30_000)).toBeNull();
  clock.advance(30_001);
  await repo.releaseExpiredLeases();
  expect((await repo.claimNext("worker-b", 30_000))?.id).toBe(first?.id);
  cleanup();
});
```

The same test file defines `fakeClock(start)` with `now()` and `advance(milliseconds)` methods; database setup always uses the shared `createTestDatabase` helper.

```ts
// tests/integration/jobs/worker-context.test.ts
it("unwraps the same settings DEK after a worker restart", async () => {
  const fixture = await createWorkerContextFixture();
  await fixture.first.settings.setSecret("ai.text", "apiKey", "sk-worker");
  await fixture.first.close();
  const restarted = await fixture.restart();
  await expect(restarted.settings.getSecret("ai.text", "apiKey")).resolves.toBe("sk-worker");
  await fixture.cleanup();
});
```

`createWorkerContextFixture` is defined in this test file. It creates a temporary database and machine-key path, bootstraps the administrator once, closes the first database handle, and reopens both paths to model a real process restart.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/integration/jobs/job-repository.test.ts tests/integration/jobs/worker-lease.test.ts tests/integration/jobs/worker-context.test.ts`

Expected: FAIL because job repository and worker do not exist.

- [ ] **Step 3: Implement atomic claim, heartbeat, and completion transactions**

```ts
// src/modules/jobs/repository.ts
export function createJobRepository(database: AppDatabase, now = () => new Date()) {
  return {
    enqueue(input: EnqueueJobInput) {
      const id = randomUUID();
      database.sqlite.prepare("insert into jobs(id,type,payload_json,status,run_at,attempts,created_at,updated_at) values(?,?,?,'queued',?,0,?,?)").run(id, input.type, JSON.stringify(input.payload), input.runAt.getTime(), now().getTime(), now().getTime());
      return id;
    },
    claimNext(workerId: string, leaseMs: number) {
      return database.sqlite.transaction(() => {
        const candidate = database.sqlite.prepare("select * from jobs where status='queued' and run_at <= ? and (locked_until is null or locked_until < ?) order by run_at,id limit 1").get(now().getTime(), now().getTime()) as JobRow | undefined;
        if (!candidate) return null;
        const result = database.sqlite.prepare("update jobs set status='running', locked_by=?, locked_until=?, attempts=attempts+1 where id=? and status='queued'").run(workerId, now().getTime() + leaseMs, candidate.id);
        return result.changes === 1 ? mapJob({ ...candidate, status: "running", locked_by: workerId, locked_until: now().getTime() + leaseMs }) : null;
      })();
    }
  };
}
```

`createWorker` must heartbeat during long handlers, stop heartbeats before completion, and convert uncaught handler errors into sanitized failed job records.

```ts
// src/worker/context.ts
export async function createWorkerContext(config: WorkerConfig) {
  const database = createDatabase(config.databasePath);
  migrateDatabase(database);
  const dataKey = await loadApplicationDataKey(database, config.machineKeyPath);
  const settings = createSettingsService(database, dataKey);
  return { database, settings, close: async () => database.sqlite.close() };
}
```

The Worker must never accept the administrator password, persist the unwrapped DEK, or log decrypted settings.

- [ ] **Step 4: Run job tests**

Run: `npm test -- tests/integration/jobs/job-repository.test.ts tests/integration/jobs/worker-lease.test.ts tests/integration/jobs/worker-context.test.ts`

Expected: only one worker owns a live lease; expired work is reclaimable.

- [ ] **Step 5: Commit**

```bash
git add src/modules/jobs src/worker tests/integration/jobs
git commit -m "feat: add durable background job worker"
```

### Task 3: Add cron scheduling and restart recovery

**Files:**
- Create: `src/modules/scheduler/service.ts`
- Create: `src/modules/scheduler/recovery.ts`
- Create: `src/modules/scheduler/tick.ts`
- Create: `src/modules/logging/logger.ts`
- Modify: `src/worker/index.ts`
- Modify: `scripts/dev.mjs`
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `tests/helpers/recovery.ts`
- Test: `tests/unit/workflows/scheduler.test.ts`
- Test: `tests/integration/jobs/recovery.test.ts`

**Interfaces:**
- Produces: `nextOccurrence(cron: string, timezone: string, after: Date): Date`
- Produces: `enqueueDueWorkflows(now: Date): Promise<number>`
- Produces: `recoverInterruptedJobs(now: Date): Promise<RecoverySummary>`

- [ ] **Step 1: Write failing timezone and missed-run tests**

```ts
// tests/unit/workflows/scheduler.test.ts
it("calculates the next Asia/Shanghai occurrence after the supplied instant", () => {
  expect(nextOccurrence("0 20 * * 1", "Asia/Shanghai", new Date("2026-07-13T11:00:00Z")).toISOString()).toBe("2026-07-13T12:00:00.000Z");
});
```

```ts
// tests/integration/jobs/recovery.test.ts
it("recovers content work but marks missed mass-send work for confirmation", async () => {
  const result = await recoverHarness([{ target: "draft", status: "running" }, { target: "mass_send", status: "scheduled", runAt: "2026-07-14T12:00:00Z" }], new Date("2026-07-15T00:00:00Z"));
  expect(result.resumed).toHaveLength(1);
  expect(result.awaitingConfirmation).toHaveLength(1);
});
```

`tests/helpers/recovery.ts` exports `recoverHarness(seed, now)`. It creates a migrated in-memory database, inserts the supplied workflow/job rows, invokes `recoverInterruptedJobs`, returns its summary, and closes the database in `finally`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/unit/workflows/scheduler.test.ts tests/integration/jobs/recovery.test.ts`

Expected: FAIL because scheduler and recovery modules do not exist.

- [ ] **Step 3: Install pinned worker dependencies and implement cron calculation, minute tick, and safe recovery policy**

Run: `npm install --save-exact cron-parser@5.6.2 pino@10.3.1 concurrently@10.0.3`

Expected: runtime dependencies and the lockfile contain the exact versions; `tsx@4.23.1` remains the pinned development dependency from Phase 1.

```ts
// src/modules/scheduler/service.ts
import { CronExpressionParser } from "cron-parser";
export function nextOccurrence(cron: string, timezone: string, after: Date) {
  return CronExpressionParser.parse(cron, { currentDate: after, tz: timezone }).next().toDate();
}
```

```ts
// src/modules/logging/logger.ts
import pino from "pino";
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: { paths: ["*.apiKey", "*.appSecret", "*.accessToken", "*.authorization", "req.headers.authorization"], censor: "[REDACTED]" }
});
```

Worker and scheduler logs must include `workflowId`, `runId`, `stage`, `jobId`, and sanitized error classification, but never prompts containing secrets, credentials, raw tokens, or unredacted provider responses.

`scripts/dev.mjs` must spawn `next dev -H 127.0.0.1` and `tsx watch src/worker/index.ts`, forward SIGINT/SIGTERM to both children, and exit nonzero if either child exits unexpectedly. Production scripts must expose separate `start:web` and `start:worker` commands plus a local `start` wrapper.

- [ ] **Step 4: Run scheduler/recovery tests and start-process smoke test**

Run: `npm test -- tests/unit/workflows/scheduler.test.ts tests/integration/jobs/recovery.test.ts && npm run dev`

Expected: tests pass; terminal shows both `web` and `worker` ready; Ctrl-C terminates both processes.

- [ ] **Step 5: Commit**

```bash
git add src/modules/scheduler src/modules/logging src/worker/index.ts scripts/dev.mjs package.json package-lock.json tests/helpers/recovery.ts tests/unit/workflows/scheduler.test.ts tests/integration/jobs/recovery.test.ts
git commit -m "feat: schedule and recover workflow jobs"
```

### Task 4: Execute content stages through the durable worker

**Files:**
- Create: `src/modules/jobs/handlers.ts`
- Create: `src/modules/workflows/run-service.ts`
- Create: `src/modules/workflows/stage-runner.ts`
- Modify: `src/worker/index.ts`
- Create: `tests/helpers/stage-runner.ts`
- Test: `tests/integration/workflows/stage-runner.test.ts`
- Test: `tests/integration/workflows/run-resume.test.ts`

**Interfaces:**
- Consumes: Phase 2 topic, article, image, asset, and renderer services
- Produces: `startWorkflowRun(workflowId, scheduledFor): Promise<WorkflowRun>`
- Produces: `runStage(runId, stage): Promise<StageResult>`
- Produces: deterministic next-stage enqueueing
- Produces: finite AI/image retry policy with persisted attempt count and exponential delays

- [ ] **Step 1: Write failing checkpoint and resume tests**

```ts
// tests/integration/workflows/stage-runner.test.ts
it("checkpoints each successful stage before enqueuing the next stage", async () => {
  const harness = createStageRunnerHarness();
  const run = await harness.start(reviewWorkflowFixture);
  await harness.handleNextJob();
  expect((await harness.runs.listStages(run.id))[0]).toMatchObject({ stage: "topic", status: "succeeded", outputSnapshot: expect.any(String) });
  expect(await harness.jobs.peek()).toMatchObject({ type: "run_stage", payload: { runId: run.id, stage: "title_outline" } });
});

it("uses bounded delays for transient AI failures and then stops", async () => {
  const harness = createStageRunnerHarness({ transientFailures: 4 });
  const run = await harness.start(unattendedWorkflowFixture);
  await harness.drainDueJobs();
  expect(await harness.jobs.retryDelaysFor(run.id, "topic")).toEqual([5_000, 30_000, 120_000]);
  expect((await harness.runs.get(run.id)).status).toBe("failed");
  expect((await harness.runs.listStages(run.id)).at(-1)).toMatchObject({ retryCount: 3, status: "failed" });
});
```

`tests/helpers/stage-runner.ts` defines `createStageRunnerHarness` and exports valid `reviewWorkflowFixture` and `unattendedWorkflowFixture` objects. The harness seeds workflow/article repositories, injects deterministic stage executors and a fake clock, and exposes `runs`, `jobs`, `start`, `handleNextJob`, and `drainDueJobs` used by stage-runner, retry, and resume tests.

- [ ] **Step 2: Run stage tests to verify they fail**

Run: `npm test -- tests/integration/workflows/stage-runner.test.ts tests/integration/workflows/run-resume.test.ts`

Expected: FAIL because the stage runner does not exist.

- [ ] **Step 3: Implement idempotent stage dispatch and review/unattended branching**

```ts
// src/modules/workflows/stage-runner.ts
const nextStage: Record<WorkflowStageName, WorkflowStageName | null> = { topic: "title_outline", title_outline: "draft", draft: "images", images: "render", render: "review", review: "publish", publish: null };
export async function runStage(context: StageContext, runId: string, stage: WorkflowStageName) {
  const existing = await context.runs.getSuccessfulStage(runId, stage);
  if (existing) return existing;
  const stageRun = await context.runs.startStage(runId, stage);
  try {
    const output = await context.executors[stage]({ runId, stageRun });
    await context.runs.completeStage(stageRun.id, output);
    const run = await context.runs.get(runId);
    if (stage === "review" && run.mode === "review") return context.runs.awaitReview(runId);
    const next = nextStage[stage];
    if (next) await context.jobs.enqueue({ type: "run_stage", payload: { runId, stage: next }, runAt: new Date() });
    else await context.runs.succeed(runId);
    return output;
  } catch (error) { await context.runs.failStage(stageRun.id, sanitizeStageError(error)); await context.runs.fail(runId, error); throw error; }
}
```

For `topic`, `title_outline`, `draft`, and `images`, retry only typed timeout/rate-limit/transient-provider failures up to three retries after the initial attempt (four total attempts), with retry delays of 5 seconds, 30 seconds, and 120 seconds; authentication, validation, and user-input errors stop immediately. Persist every failed attempt before enqueueing the retry. The Phase 3 publish executor must terminate with the explicit blocked result `publishing_not_configured` until Phase 4 registers a real publisher. Draft generation workflows can still complete through `awaiting_review` and approved content can be marked `approved` without external submission.

- [ ] **Step 4: Run stage and resume tests**

Run: `npm test -- tests/integration/workflows/stage-runner.test.ts tests/integration/workflows/run-resume.test.ts`

Expected: stages checkpoint in order; repeated delivery skips already-successful stages; failed runs resume only from the failed stage.

- [ ] **Step 5: Commit**

```bash
git add src/modules/jobs/handlers.ts src/modules/workflows/run-service.ts src/modules/workflows/stage-runner.ts src/worker/index.ts tests/helpers/stage-runner.ts tests/integration/workflows/stage-runner.test.ts tests/integration/workflows/run-resume.test.ts
git commit -m "feat: execute durable content workflow stages"
```

### Task 5: Build the sectioned workflow configuration UI

**Files:**
- Create: `src/app/workflows/page.tsx`
- Create: `src/app/workflows/new/page.tsx`
- Create: `src/app/workflows/[workflowId]/page.tsx`
- Create: `src/app/workflows/[workflowId]/workflow-editor.tsx`
- Create: `src/app/workflows/[workflowId]/stage-navigation.tsx`
- Create: `src/app/api/workflows/route.ts`
- Create: `src/app/api/workflows/[workflowId]/route.ts`
- Create: `src/app/api/workflows/[workflowId]/enable/route.ts`
- Create: `src/app/api/workflows/[workflowId]/run/route.ts`
- Test: `tests/e2e/workflow-editor.spec.ts`

**Interfaces:**
- Consumes: `workflowConfigSchema`, workflow service
- Consumes: Phase 1 `loginAsAdmin` from `tests/e2e/helpers/auth.ts`
- Produces: create/update/enable/manual-run endpoints
- Produces: eight-section editor matching the approved design

- [ ] **Step 1: Write the failing browser configuration test**

```ts
// tests/e2e/workflow-editor.spec.ts
test("creates a review workflow through the eight-section editor", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/workflows/new");
  await page.getByLabel("工作流名称").fill("每周产品观察");
  await page.getByRole("link", { name: "选题推荐" }).click();
  await page.getByLabel("核心关键词").fill("AI 产品, 内容自动化");
  await page.getByRole("link", { name: "发布设置" }).click();
  await page.getByLabel("仅保存草稿").check();
  await page.getByRole("button", { name: "保存工作流" }).click();
  await expect(page.getByText("每周产品观察")).toBeVisible();
  await expect(page.getByText("审核后发布")).toBeVisible();
});
```

- [ ] **Step 2: Run the browser test to verify it fails**

Run: `npm run test:e2e -- tests/e2e/workflow-editor.spec.ts`

Expected: FAIL because workflow pages do not exist.

- [ ] **Step 3: Implement list, fixed-stage editor, validation, and enable confirmation**

```tsx
// src/app/workflows/[workflowId]/stage-navigation.tsx
const stages = [["基本信息", "basic"], ["选题推荐", "topic"], ["标题与大纲", "title-outline"], ["正文写作", "draft"], ["封面与配图", "images"], ["公众号排版", "render"], ["审核规则", "review"], ["发布设置", "publish"]] as const;
export function StageNavigation({ workflowId, active }: { workflowId: string; active: string }) {
  return <nav aria-label="工作流阶段">{stages.map(([label, slug], index) => <Link key={slug} aria-current={active === slug ? "step" : undefined} href={`/workflows/${workflowId}?stage=${slug}`}><span>{index + 1}</span>{label}</Link>)}</nav>;
}
```

The right preview panel uses the latest linked article when available and otherwise shows a realistic empty preview. The UI must explain why `mass_send` cannot be enabled until Phase 4 account capability checks pass.

- [ ] **Step 4: Run browser, type, and build checks**

Run: `npm run test:e2e -- tests/e2e/workflow-editor.spec.ts && npm run typecheck && npm run build`

Expected: workflow can be saved and enabled; validation errors remain on the relevant stage.

- [ ] **Step 5: Commit**

```bash
git add src/app/workflows src/app/api/workflows tests/e2e/workflow-editor.spec.ts
git commit -m "feat: add sectioned workflow configuration"
```

### Task 6: Add review queue and safe approval actions

**Files:**
- Create: `src/modules/review/service.ts`
- Create: `src/app/reviews/page.tsx`
- Create: `src/app/reviews/[articleId]/page.tsx`
- Create: `src/app/api/reviews/[articleId]/approve/route.ts`
- Create: `src/app/api/reviews/[articleId]/reject/route.ts`
- Create: `src/app/api/reviews/[articleId]/schedule/route.ts`
- Create: `tests/helpers/review.ts`
- Test: `tests/integration/workflows/review-service.test.ts`
- Test: `tests/e2e/review-queue.spec.ts`

**Interfaces:**
- Produces: `approveArticle(articleId, action)`, `rejectArticle(articleId, reason)`, `rescheduleArticle(articleId, scheduledAt)`
- Produces: `ApprovalAction = { target: "draft" | "publish" | "mass_send"; scheduledAt?: Date }`

- [ ] **Step 1: Write failing approval transition tests**

```ts
// tests/integration/workflows/review-service.test.ts
it("approves draft work and schedules external publishing without submitting it", async () => {
  const harness = createReviewHarness();
  const article = await harness.awaitingReviewArticle();
  await harness.review.approveArticle(article.id, { target: "draft", scheduledAt: new Date("2026-07-16T12:00:00Z") });
  expect(await harness.content.getArticle(article.id)).toMatchObject({ status: "scheduled", publishTarget: "draft", scheduledAt: new Date("2026-07-16T12:00:00Z") });
  expect(await harness.jobs.peek()).toMatchObject({ type: "run_stage", payload: { stage: "publish" } });
});
```

`tests/helpers/review.ts` defines `createReviewHarness` with migrated content/workflow/job repositories and an `awaitingReviewArticle` fixture; the helper owns cleanup and exposes only the services asserted by the test.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/integration/workflows/review-service.test.ts && npm run test:e2e -- tests/e2e/review-queue.spec.ts`

Expected: FAIL because review service and pages do not exist.

- [ ] **Step 3: Implement approve, reject, edit, and reschedule actions**

```ts
// src/modules/review/service.ts
export function createReviewService(context: ReviewContext) {
  return {
    async approveArticle(articleId: string, action: ApprovalAction) { const article = await context.content.requireStatus(articleId, "awaiting_review"); const scheduledAt = action.scheduledAt ?? new Date(); await context.content.markApproved(articleId, action.target, scheduledAt); await context.jobs.enqueue({ type: "run_stage", payload: { runId: article.workflowRunId, stage: "publish" }, runAt: scheduledAt }); },
    async rejectArticle(articleId: string, reason: string) { await context.content.markEditing(articleId); await context.audit.record("article_rejected", { articleId, reason }); }
  };
}
```

The page must open the existing article editor in review context, show the current immutable preview, and require a reason when rejecting. Mass send remains disabled until Phase 4.

- [ ] **Step 4: Run review integration and browser tests**

Run: `npm test -- tests/integration/workflows/review-service.test.ts && npm run test:e2e -- tests/e2e/review-queue.spec.ts`

Expected: approve schedules the publish stage; reject returns the article to editing and preserves a rejection audit entry.

- [ ] **Step 5: Commit**

```bash
git add src/modules/review src/app/reviews src/app/api/reviews tests/helpers/review.ts tests/integration/workflows/review-service.test.ts tests/e2e/review-queue.spec.ts
git commit -m "feat: add article review queue"
```

### Task 7: Add notifications, dashboard metrics, and content calendar

**Files:**
- Create: `src/modules/notifications/service.ts`
- Create: `src/app/api/notifications/route.ts`
- Create: `src/app/api/notifications/[notificationId]/read/route.ts`
- Create: `src/components/notification-center.tsx`
- Create: `src/app/calendar/page.tsx`
- Create: `src/app/calendar/content-calendar.tsx`
- Create: `src/app/runs/[runId]/page.tsx`
- Create: `src/app/runs/[runId]/run-timeline.tsx`
- Create: `src/app/api/runs/[runId]/retry/route.ts`
- Create: `src/app/api/runs/[runId]/clone/route.ts`
- Modify: `src/app/page.tsx`
- Modify: `src/components/app-shell.tsx`
- Test: `tests/integration/workflows/notifications.test.ts`
- Test: `tests/e2e/automation.spec.ts`

**Interfaces:**
- Produces: `notify(type, title, message, entity): Promise<Notification>`
- Produces: notification types `awaiting_review`, `run_failed`, `login_expired`, `publish_succeeded`, `mass_send_succeeded`, `workflow_paused`, `missed_mass_send`
- Produces: calendar reschedule endpoint that re-applies critical-change safety rules
- Produces: run detail timeline with stage snapshots, model/adapter, usage, retry count, sanitized errors, and retry/clone actions

- [ ] **Step 1: Write failing persistent notification test**

```ts
// tests/integration/workflows/notifications.test.ts
it("persists notifications even when browser permission is unavailable", async () => {
  const { database, cleanup } = createTestDatabase();
  const service = createNotificationService(database);
  const notification = await service.notify("awaiting_review", "文章等待审核", "《自动化的边界》已生成", { type: "article", id: "a1" });
  expect(await service.listUnread()).toContainEqual(expect.objectContaining({ id: notification.id, type: "awaiting_review" }));
  cleanup();
});
```

- [ ] **Step 2: Run notification and automation browser tests to verify they fail**

Run: `npm test -- tests/integration/workflows/notifications.test.ts && npm run test:e2e -- tests/e2e/automation.spec.ts`

Expected: FAIL because notifications, metrics, and calendar do not exist.

- [ ] **Step 3: Implement persistent events, optional Notification API delivery, real dashboard metrics, and calendar rescheduling**

```tsx
// src/components/notification-center.tsx
export function NotificationCenter({ initial }: { initial: NotificationView[] }) {
  const [items, setItems] = useState(initial);
  async function enableBrowserNotifications() { if ("Notification" in window) await Notification.requestPermission(); }
  return <div><button type="button" aria-label="通知">通知 {items.filter((item) => !item.readAt).length}</button><button type="button" onClick={enableBrowserNotifications}>启用浏览器通知</button>{items.map((item) => <article key={item.id}><strong>{item.title}</strong><p>{item.message}</p></article>)}</div>;
}
```

Dashboard metrics must query actual article/run tables. Calendar drag rescheduling calls a server endpoint; if the target is mass send, it pauses the workflow and clears authorization instead of silently moving the send time. The run detail page renders every persisted StageRun in order, links to article versions and PublishAttempt receipts, allows retry only from the failed stage, and offers “复制文章创建新任务” without mutating historical snapshots.

- [ ] **Step 4: Run full automation verification**

Run: `npm test && npm run test:e2e -- tests/e2e/automation.spec.ts && npm run typecheck && npm run build`

Expected: a due review workflow runs with the browser page closed, creates an article, stops in review, appears on dashboard/calendar, persists an unread notification, and exposes a complete stage timeline with a safe failed-stage retry action.

- [ ] **Step 5: Commit**

```bash
git add src/modules/notifications src/app/api/notifications src/components/notification-center.tsx src/app/calendar src/app/runs src/app/api/runs src/app/page.tsx src/components/app-shell.tsx tests/integration/workflows/notifications.test.ts tests/e2e/automation.spec.ts
git commit -m "feat: surface workflow calendar and notifications"
```

## Phase 3 Completion Check

Run:

```bash
npm test
npm run typecheck
npm run build
npm run test:e2e
```

Expected:

- Web Server and Worker start and stop together locally;
- only one worker processes a leased job;
- workflow stages checkpoint and resume safely;
- review and unattended modes branch correctly;
- the workflow editor exposes eight fixed sections;
- review actions schedule a publish job without submitting externally;
- dashboard, calendar, run status, and notifications use real data;
- mass-send work remains blocked pending Phase 4 publishing safety.
