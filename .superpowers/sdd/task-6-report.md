# Task 6: Full Regression Verification Report

- **Date:** 2026-07-16 (Asia/Shanghai)
- **Worktree:** `/Users/hl/Documents/gzh-skill/.worktrees/ai-provider-test-feedback`
- **Branch:** `codex/ai-provider-test-feedback`
- **HEAD:** `d2358177bf9567e00fc7abab58eb48793f44013d`
- **Node:** `v24.18.0` (`node --version`, exit 0)
- **npm:** `11.16.0` (`npm --version`, exit 0)
- **Overall status:** **PASS**, with one non-fatal lint warning and one non-fatal Next.js workspace-root warning documented below.
- **Task 6 commit:** None created, as required.

## 1. Focused feature suite

Command (run exactly as specified):

```bash
npx vitest run \
  tests/unit/provider-test-contract.test.ts \
  tests/unit/provider-test.test.ts \
  tests/unit/provider-test-result.test.tsx \
  tests/unit/settings-feedback.test.tsx \
  tests/integration/settings-service.test.ts
```

- **Exit code:** 0
- **Result:** PASS
- **Clean result:** 5/5 test files passed; 136/136 tests passed.
- **Duration reported by Vitest:** 632ms.

## 2. Complete unit and integration suite

Command:

```bash
npm test
```

- **Exit code:** 0
- **Result:** PASS
- **Clean result:** 35/35 test files passed; 305/305 tests passed.
- **Duration reported by Vitest:** 9.13s.

## 3. Static quality gates

### Typecheck

Command:

```bash
npm run typecheck
```

- **Exit code:** 0
- **Result:** PASS
- **Output:** `tsc --noEmit` completed without diagnostics.

### Lint

Command:

```bash
npm run lint
```

- **Exit code:** 0
- **Result:** PASS with warning
- **Output:** ESLint reported 0 errors and 1 warning:
  - `src/modules/settings/provider-test-contract.ts:118:14`
  - `'_codePoint' is assigned a value but never used`
  - Rule: `@typescript-eslint/no-unused-vars`
- This warning does not fail the repository lint command, but it is retained as a concern rather than silently corrected because Task 6 is verification-only.

## 4. Production build

Command:

```bash
npm run build
```

- **Exit code:** 0
- **Result:** PASS
- **Relevant output:**
  - Prebuild confirmed: `Next.js 16.2.10 TypeScript metadata is canonical.`
  - Next.js 16.2.10 production build compiled successfully.
  - TypeScript phase finished successfully.
  - 12/12 static pages generated.
  - Route manifest included `/api/settings/providers/test` and `/settings`.
- **Non-fatal warning:** Next.js inferred `/Users/hl/Documents/gzh-skill/package-lock.json` as the workspace root because it detected the worktree lockfile as an additional lockfile. No lockfile was modified.

## 5. Required final diff commands

### Working-tree whitespace check

Command:

```bash
git diff --check
```

- **Exit code:** 0
- **Output:** none
- **Result:** PASS

### Branch whitespace check

Command:

```bash
git diff --check main...HEAD
```

- **Exit code:** 0
- **Output:** none
- **Result:** PASS

### Required short status

Command:

```bash
git status --short
```

- **Exit code:** 0
- **Output:** none
- **Result at the time of the prescribed check:** clean working tree.

### Required focused production diff

Command:

```bash
git diff main...HEAD -- src/modules/settings/provider-test.ts src/app/api/settings/providers/test/route.ts src/app/settings/provider-settings-form.tsx src/app/settings/provider-test-result.tsx
```

- **Exit code:** 0
- **Result:** The command produced the expected provider-test feature diff. Targeted security and persistence inspections of these files are recorded below.

## 6. Branch/base status and changed-file audit

Additional branch status evidence:

```text
## codex/ai-provider-test-feedback
```

The branch had no staged, unstaged, or untracked entries at the prescribed status check.

Base comparison:

- `main`: `fd462f034359559eb0eda4951c84d4d04d27615d`
- `git merge-base main HEAD`: `fd462f034359559eb0eda4951c84d4d04d27615d`
- Required fixed starting point: `fd462f034359559eb0eda4951c84d4d04d27615d`
- Therefore `main...HEAD` uses exactly the stated branch starting point; there is no unrelated movement on local `main` to account for.
- The name-status lists for `main...HEAD` and `fd462f034359559eb0eda4951c84d4d04d27615d...HEAD` were byte-for-byte identical (`cmp` exit 0).

Changed files relative to both comparison bases:

```text
M  src/app/api/settings/providers/test/route.ts
M  src/app/settings/provider-settings-form.tsx
A  src/app/settings/provider-test-result.tsx
A  src/modules/settings/provider-test-contract.ts
M  src/modules/settings/provider-test.ts
M  tests/integration/settings-service.test.ts
A  tests/unit/provider-test-contract.test.ts
A  tests/unit/provider-test-result.test.tsx
M  tests/unit/provider-test.test.ts
M  tests/unit/settings-feedback.test.tsx
```

Scope assessment:

- These 10 files exactly match the files declared by Task 1 through Task 5 briefs.
- Explicit set comparison found no unexpected changed files and no missing planned files.
- Diff summary: 10 files changed, 2,345 insertions, 281 deletions.
- `package-lock.json` and nested `package-lock.json` path checks produced no changed paths.
- No forbidden unrelated file appears in the branch diff.

Commits already present from Tasks 1-5:

```text
d235817 feat: show provider test feedback in settings
7c77f97 feat: render provider test result cards
0a292a4 feat: expose structured provider test results
b13575f fix: harden provider probe result safety
1e5d938 feat: return provider test previews and diagnostics
df9d090 fix: harden provider test result validation
50ce9ad feat: define provider test result contract
```

Task 6 created no commit and did not amend or revert these commits.

## 7. Secret/logging inspection

Explicit searches were run across all files changed by `main...HEAD` and across added diff lines for logging identifiers (`console`, `logger`, `logging`, or `log`).

- **Logging identifier matches:** none.
- A broader call-pattern search matched only `fireEvent.error(image)` in `tests/unit/provider-test-result.test.tsx:57`; this is a Testing Library event simulation, not application logging.
- Added-line searches for `apiKey`, `authorization`, `b64_json`, and `preview.src` showed functional settings, request-header, validation, image-preview, and regression-test usage only.
- Because no logging statement exists in the changed files or added diff lines, no logging statement contains `apiKey`, `authorization`, `b64_json`, or `preview.src`.
- **Result:** PASS; no secret/preview logging regression found.

## 8. Provider-test API persistence inspection

Inspected file:

```text
src/app/api/settings/providers/test/route.ts
```

Service-method call search found only:

```text
line 65: service.getSecret(namespace, apiKey)
```

A targeted search for settings write patterns (`set`, `save`, `update`, `write`, `upsert`, `delete`, `create`, `put`, `patch`, `setSecret`, `saveProvider`, `updateProvider`, and `writeSettings`) produced no matches in the route.

- The route reads an existing secret only when the submitted draft omits an API key.
- It invokes `testTextProvider` or `testImageProvider` and returns the result.
- It does not call a settings write method.
- **Result:** PASS; no persistence regression found.

## 9. Final assessment and concerns

### Gate summary

- Focused feature suite: **PASS** (5 files, 136 tests, exit 0)
- Full suite: **PASS** (35 files, 305 tests, exit 0)
- Typecheck: **PASS** (exit 0)
- Lint: **PASS with 1 warning** (exit 0)
- Production build: **PASS with workspace-root warning** (exit 0)
- `git diff --check`: **PASS** (exit 0, no output)
- `git diff --check main...HEAD`: **PASS** (exit 0, no output)
- Changed-file scope: **PASS** (exactly 10 planned files; no package-lock change)
- Sensitive logging inspection: **PASS**
- Provider-test route persistence inspection: **PASS**

### Concerns retained for the controller

1. ESLint emits the non-fatal unused-variable warning at `src/modules/settings/provider-test-contract.ts:118:14` for `_codePoint`.
2. Next.js emits a non-fatal multiple-lockfile/workspace-root inference warning during build.

No gate failed, no source/test correction was attempted, and no verification commit was created.

## Task 1 Lint Correction

Task 6 verification's Task 1-owned ESLint warning was corrected in `5947f4b` (`fix: clear provider contract lint warning`). RED: focused ESLint reported one `@typescript-eslint/no-unused-vars` warning at `provider-test-contract.ts:118:14`. GREEN: focused contract tests passed 17/17, focused ESLint completed with no findings, and `npm run typecheck` passed. The correction preserves Unicode code-point iteration and the 200-code-point early exit.

---

# Final Re-verification at `5947f4b` — Supersedes Earlier Gate Summary

> **Superseding status:** This section records the complete fresh Task 6 re-verification requested after the Task 1 lint correction. Its results supersede the earlier gate summary and earlier lint concern in this report.

- **Date:** 2026-07-16 (Asia/Shanghai)
- **Worktree:** `/Users/hl/Documents/gzh-skill/.worktrees/ai-provider-test-feedback`
- **Branch:** `codex/ai-provider-test-feedback`
- **Verified HEAD:** `5947f4b84017bc7d806131836f6026746e287619`
- **HEAD subject:** `fix: clear provider contract lint warning`
- **Node:** `v24.18.0`
- **npm:** `11.16.0`
- **Overall final status:** **PASS**
- **Task 6 re-verification commit:** None created.

## Final focused feature suite

Command rerun exactly from the brief:

```bash
npx vitest run \
  tests/unit/provider-test-contract.test.ts \
  tests/unit/provider-test.test.ts \
  tests/unit/provider-test-result.test.tsx \
  tests/unit/settings-feedback.test.tsx \
  tests/integration/settings-service.test.ts
```

- **Exit code:** 0
- **Result:** PASS
- **Evidence:** 5/5 test files passed; 136/136 tests passed.
- **Vitest duration:** 587ms.

## Final complete test suite

Command:

```bash
npm test
```

- **Exit code:** 0
- **Result:** PASS
- **Evidence:** 35/35 test files passed; 305/305 tests passed.
- **Vitest duration:** 9.47s.

## Final static quality gates

### Typecheck

Command:

```bash
npm run typecheck
```

- **Exit code:** 0
- **Result:** PASS
- **Evidence:** `tsc --noEmit` completed without diagnostics.

### Full lint

Command:

```bash
npm run lint
```

- **Exit code:** 0
- **Result:** **PASS, warning-free**
- **Evidence:** Output contained only the npm script header and `eslint .`; ESLint printed no errors and no warnings.
- The earlier `_codePoint` warning is no longer present at HEAD `5947f4b84017bc7d806131836f6026746e287619`.

## Final production build

Command:

```bash
npm run build
```

- **Exit code:** 0
- **Result:** PASS
- **Evidence:**
  - Prebuild confirmed canonical Next.js 16.2.10 TypeScript metadata.
  - Production compilation completed successfully.
  - TypeScript completed successfully.
  - 12/12 static pages generated.
  - Final route manifest included `/api/settings/providers/test` and `/settings`.

### Known build warning classification

The Next.js multiple-lockfile/workspace-root warning remains. It reports that Next.js selected `/Users/hl/Documents/gzh-skill/package-lock.json` as the inferred root while also detecting `/Users/hl/Documents/gzh-skill/.worktrees/ai-provider-test-feedback/package-lock.json`.

- Both lockfiles exist because this verification runs in a Git worktree nested under the parent repository path.
- Neither the branch diff nor the working-tree diff contains a `package-lock.json` change.
- The warning concerns workspace-root inference from the local nested-worktree layout; it is **environmental and non-feature-related**.
- It is non-fatal and did not prevent the production build from completing with exit code 0.

## Final required diff/status commands

### `git diff --check`

- **Exit code:** 0
- **Output:** none
- **Result:** PASS

### `git diff --check main...HEAD`

- **Exit code:** 0
- **Output:** none
- **Result:** PASS

### `git status --short`

- **Exit code:** 0
- **Output:** none
- **Result at prescribed check:** clean working tree.

### Focused production diff

Command rerun exactly:

```bash
git diff main...HEAD -- src/modules/settings/provider-test.ts src/app/api/settings/providers/test/route.ts src/app/settings/provider-settings-form.tsx src/app/settings/provider-test-result.tsx
```

- **Exit code:** 0
- **Result:** Produced the expected provider-test feature diff for fresh inspection.

## Final branch/base and changed-file scope audit

- `main`: `fd462f034359559eb0eda4951c84d4d04d27615d`
- `git merge-base main HEAD`: `fd462f034359559eb0eda4951c84d4d04d27615d`
- Stated branch starting point: `fd462f034359559eb0eda4951c84d4d04d27615d`
- `main...HEAD` and `fd462f034359559eb0eda4951c84d4d04d27615d...HEAD` produced identical changed-file lists, so there is no unrelated local-main movement in this comparison.

Changed files:

```text
M  src/app/api/settings/providers/test/route.ts
M  src/app/settings/provider-settings-form.tsx
A  src/app/settings/provider-test-result.tsx
A  src/modules/settings/provider-test-contract.ts
M  src/modules/settings/provider-test.ts
M  tests/integration/settings-service.test.ts
A  tests/unit/provider-test-contract.test.ts
A  tests/unit/provider-test-result.test.tsx
M  tests/unit/provider-test.test.ts
M  tests/unit/settings-feedback.test.tsx
```

- Explicit expected-vs-actual set comparison found no unexpected files and no missing planned files.
- Scope remains exactly the 10 files owned by Tasks 1-5.
- Updated branch diff summary: 10 files changed, 2,346 insertions, 281 deletions.
- Commit `5947f4b` changes only `src/modules/settings/provider-test-contract.ts` (2 insertions, 1 deletion) to clear the lint warning.
- No branch or working-tree `package-lock.json` change exists.

## Final sensitive-logging inspection

Fresh searches across all changed files and added diff lines found no logging identifiers or statements (`console`, `logger`, `logging`, or `log`). Separate inspection located the expected functional occurrences of `apiKey`, `authorization`, `b64_json`, and `preview.src` in provider settings, authorization headers, credential-reflection validation, image preview construction/rendering, and tests.

- No logging statement contains `apiKey`.
- No logging statement contains `authorization`.
- No logging statement contains `b64_json`.
- No logging statement contains `preview.src`.
- **Result:** PASS; no sensitive-logging regression found.

## Final provider-test route non-persistence inspection

Fresh inspection of `src/app/api/settings/providers/test/route.ts` found only this settings-service method call:

```text
line 65: service.getSecret(namespace, apiKey)
```

A targeted search for settings write methods/patterns (`set`, `save`, `update`, `write`, `upsert`, `delete`, `create`, `put`, `patch`, `setSecret`, `saveProvider`, `updateProvider`, and `writeSettings`) produced no route matches.

- The route may read an existing secret when the submitted draft omits one.
- It calls the text or image provider tester and returns the result.
- It does not call a settings write method.
- **Result:** PASS; no persistence regression found.

## Superseding final gate summary

- Focused feature suite: **PASS** — 5/5 files, 136/136 tests, exit 0.
- Full test suite: **PASS** — 35/35 files, 305/305 tests, exit 0.
- Typecheck: **PASS** — no diagnostics, exit 0.
- Full lint: **PASS, warning-free** — no errors or warnings, exit 0.
- Production build: **PASS** — exit 0.
- Diff checks: **PASS** — both exit 0 with no output.
- Status and changed-file scope: **PASS** — clean; exactly 10 planned files; no lockfile change.
- Sensitive-logging inspection: **PASS**.
- Route non-persistence inspection: **PASS**.
- Task 6 re-verification commit: **none**.

### Final concerns

- The only remaining observation is the non-fatal Next.js multiple-lockfile/workspace-root warning. Evidence above classifies it as environmental to the nested Git worktree layout and unrelated to the provider-test feature.
- No quality gate failed and no feature-related concern remains from this re-verification.

---

# Final-review fix pass — 2026-07-16

## Root causes and data flow

1. Provider-returned model/content/URL/Base64 strings flowed through `reflectsCredential`, which only performed literal substring checks. Percent-encoded and canonical Base64 credential reflections therefore survived, while image bytes were never inspected after Base64 decoding.
2. Base64 images were accepted from magic prefixes alone. The image success path then parsed `settings.size` and presented the configured request dimensions as output dimensions; URL previews received the same asserted dimensions without fetching/verifying bytes.
3. `ProviderSettingsForm` built local malformed-response/network failures by directly spreading `draft.model` into an asserted `ProviderTestFailure`, bypassing the shared runtime schema and allowing overlong or credential-bearing drafts into held/rendered results.
4. Result-card behavior already rendered image model/latency and disabled/renamed retry while retrying, but those contracts lacked direct assertions. Remote thumbnails also lacked a no-referrer policy.

## Exact RED evidence

### Credential recovery, structural image verification, and truthful dimensions

Command:

```bash
npx vitest run tests/unit/provider-test.test.ts
```

Expected RED result: exit 1; **1 file failed, 19 tests failed, 81 passed (100 total)**. The failures proved that percent-encoded and canonical Base64 text/URL credentials were accepted, malformed-percent bounded scanning missed the reflected credential, URL previews echoed `256 × 256`, Base64 images echoed configured dimensions instead of actual dimensions, PNG/JPEG/WebP/GIF header-only stubs were accepted, and decoded PNG metadata containing the API key was returned.

Additional bounded-input RED command:

```bash
npx vitest run tests/unit/provider-test.test.ts -t "large-ish bounded image"
```

Expected RED result: exit 1; **1 failed, 100 skipped**. The first bounded detector implementation conservatively rejected a safe ~300 KiB PNG, exposing an over-broad text-size guard on Base64 image payloads.

### Local fallback runtime contract

Command:

```bash
npx vitest run tests/unit/settings-feedback.test.tsx -t "credential-bearing draft model"
```

Expected RED result: exit 1; **2 failed, 13 skipped**. Both malformed-response and network fallback alerts rendered `模型：model-sk-local-...` followed by the overlong draft, proving secret/model leakage from the local asserted failure object.

### Result-card defense in depth

Command:

```bash
npx vitest run tests/unit/provider-test-result.test.tsx
```

Expected RED result: exit 1; **1 failed, 4 passed**. The new model, latency, and retrying assertions passed immediately; the remote-thumbnail assertion failed because `referrerpolicy="no-referrer"` was absent.

## GREEN evidence

### Focused provider suite

```bash
npx vitest run tests/unit/provider-test.test.ts
```

Exit 0: **1 file passed, 101/101 tests passed**.

### Focused settings fallback suite

```bash
npx vitest run tests/unit/settings-feedback.test.tsx
```

Exit 0: **1 file passed, 15/15 tests passed**.

### Focused result-card suite

```bash
npx vitest run tests/unit/provider-test-result.test.tsx
```

Exit 0: **1 file passed, 5/5 tests passed**.

### Combined touched suites after refactor

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/settings-feedback.test.tsx tests/unit/provider-test-result.test.tsx
```

Exit 0: **3 files passed, 121/121 tests passed**.

## Implementation summary

- Centralized bounded credential reflection detection covers literal API key/Bearer text, safe percent decoding with malformed escapes tolerated, canonical Base64 key/Bearer forms, and decoded image byte scanning.
- Kept Base64 work bounded by the existing 16 MiB response metadata cap and avoided arbitrary Base64-substring decoding.
- Replaced magic-prefix-only image acceptance with bounded PNG/JPEG/WebP/GIF structural parsers that require complete image structures and extract verified byte dimensions.
- Base64 previews now report actual dimensions; HTTP(S) URL previews omit dimensions and are not fetched.
- Local malformed/network failures omit draft models and satisfy the shared failure contract without exposing posted credentials.
- Added image model/latency and retrying accessible-name/disabled assertions.
- Added `referrerPolicy="no-referrer"` to image thumbnails.

## Final verification

- Focused touched suites: `npx vitest run tests/unit/provider-test.test.ts tests/unit/settings-feedback.test.tsx tests/unit/provider-test-result.test.tsx` — exit 0, **3/3 files, 121/121 tests**.
- Full suite: `npm test` — exit 0, **35/35 files, 325/325 tests**.
- Typecheck: `npm run typecheck` — exit 0, no diagnostics.
- Lint: `npm run lint` — exit 0, no errors or warnings.
- Production build: `npm run build` — exit 0; compile, TypeScript, page generation, and final optimization completed. The existing nested-worktree multiple-lockfile root warning remained non-fatal and no lockfile changed.
- `git diff --check` — exit 0, no output.
- Dependency/lockfile audit — no dependency or lockfile changes.
- Sensitive logging/persistence audit — no logging additions and no settings write/persistence path added.

## Exact changed-file list

```text
.superpowers/sdd/progress.md
.superpowers/sdd/task-6-report.md
src/app/settings/provider-settings-form.tsx
src/app/settings/provider-test-result.tsx
src/modules/settings/provider-test.ts
tests/unit/provider-test-result.test.tsx
tests/unit/provider-test.test.ts
tests/unit/settings-feedback.test.tsx
```

## Independent final verification after handoff — 2026-07-16

After receiving the implementation handoff, the final-review implementer independently inspected the data flows and reran every required gate from `/Users/hl/Documents/gzh-skill/.worktrees/ai-provider-test-feedback`:

- `npx vitest run tests/unit/provider-test.test.ts tests/unit/settings-feedback.test.tsx tests/unit/provider-test-result.test.tsx` — exit 0; **3/3 files, 121/121 tests passed**.
- `npm test` — exit 0; **35/35 files, 325/325 tests passed**.
- `npm run typecheck` — exit 0; `tsc --noEmit` emitted no diagnostics.
- `npm run lint` — exit 0; ESLint emitted no warnings or errors.
- `npm run build` — exit 0; compilation, TypeScript, page-data collection, **12/12 static pages**, and final optimization completed. The existing nested-worktree multiple-lockfile workspace-root warning remained non-fatal.
- `git diff --check` — exit 0 with no output.
- Dependency/lockfile diff — empty.
- Added-line logging/persistence scan — no console/logger/persistence additions; the provider-test route still only reads a stored secret with `service.getSecret` and adds no settings write path.

The RED evidence and changed-file list recorded in the preceding final-review section remain exact and unchanged.

---

# Senior re-review second fix cycle — 2026-07-16

## Re-verified root causes and data flow

1. `testImageProvider` decoded `b64_json`, but `bytesReflectCredential` searched decoded bytes only for literal UTF-8 API-key and `Bearer <key>` bytes. Canonical Base64 representations and percent-encoded/mixed percent-encoded representations embedded in decoded PNG metadata therefore reached the browser in a Data URL.
2. The producer and shared runtime contract had separate image checks. The producer used loose per-format dimension parsers, while `provider-test-contract.ts` only canonical-decoded Base64 and checked magic signatures. This let the client contract accept truncated/header-only images, omitted or false Data-URL dimensions, MIME/byte disagreement, and unpaired URL dimensions.
3. The producer parsers accepted minimally wrapped containers without validating critical internal structure: PNG critical CRC/IHDR/zlib invariants, JPEG SOF/SOS component structure and scan entropy, WebP image payload beyond frame headers, and meaningful GIF LZW codes.

## Exact RED evidence (tests added before production changes)

### Encoded credentials in decoded image metadata

```bash
npx vitest run tests/unit/provider-test.test.ts -t "embedded in decoded image metadata"
```

Exit 1: **1 file failed; 5 failed, 1 passed, 107 skipped (113 total)**. All five new canonical-Base64/fully-percent-encoded/mixed-percent-encoded credential cases returned `ok: true` instead of generic image `INVALID_RESPONSE`.

### Shared runtime image contract

```bash
npx vitest run tests/unit/provider-test-contract.test.ts
```

Exit 1: **1 file failed; 10 failed, 17 passed (27 total)**. The contract accepted URL width-only/height-only results, Data URLs with width-only/height-only/no dimensions, mismatched byte dimensions, header-only JPEG/WebP/GIF, and a signature/chunk-truncated PNG.

### Minimally wrapped non-decodable producer payloads

```bash
npx vitest run tests/unit/provider-test.test.ts -t "minimally wrapped non-decodable"
```

Exit 1: **1 file failed; 7 failed, 106 skipped (113 total)**. Every adversarial PNG/JPEG/WebP/GIF container returned `ok: true` instead of generic image `INVALID_RESPONSE`.

## Implementation and boundedness

- Added `src/modules/settings/image-data-verifier.ts`, a browser-compatible shared verifier with no `Buffer`, Node builtin, recursive decoding, or URL fetch.
- Added a canonical standard-Base64 decoder capped at the existing **16 MiB encoded field limit**, decoding directly to a bounded `Uint8Array` with canonical padding-bit checks.
- Shared structural verification now extracts byte-derived MIME/dimensions and validates:
  - PNG signature, IHDR fields, critical chunk ordering/CRCs, contiguous nonempty IDAT, and conservative zlib/deflate header structure;
  - JPEG SOF/SOS lengths and component relationships plus nonempty entropy before terminal EOI;
  - exact WebP RIFF/chunk sizing, VP8/VP8L invariants, and payload beyond the 10-byte/5-byte headers;
  - GIF descriptors/subblocks and a bounded LZW code walk requiring clear, data, dictionary progression, and end codes.
- Producer credential scanning remains server-only. It scans decoded bytes for literal API key/Bearer and canonical Base64 key/Bearer bytes, then performs one bounded same-or-smaller percent-decoding pass and scans for literal API key/Bearer. It does not route image bytes through the 256 KiB text guard and does not recursively decode arbitrary Base64 substrings.
- Data-URL contract results now require both dimensions, verified MIME equality, and exact byte-derived dimensions. URL results permit no dimensions or a complete width/height pair and never fetch the URL.
- During the first GREEN attempt, the retained 1x1 PNG fixture was correctly rejected because its critical IDAT CRC was invalid (`69769cad`; computed `16151476`). The test fixture was corrected to the same PNG bytes with the valid CRC; production CRC validation was not weakened.

## Exact GREEN evidence

### Encoded metadata focus

```bash
npx vitest run tests/unit/provider-test.test.ts -t "embedded in decoded image metadata"
```

Exit 0: **1 file passed; 6 passed, 107 skipped (113 total)**.

### Minimally wrapped container focus

```bash
npx vitest run tests/unit/provider-test.test.ts -t "minimally wrapped non-decodable"
```

Exit 0: **1 file passed; 7 passed, 106 skipped (113 total)**.

### Shared contract suite

```bash
npx vitest run tests/unit/provider-test-contract.test.ts
```

Exit 0: **1 file passed; 27/27 tests passed**.

### Complete provider suite

```bash
npx vitest run tests/unit/provider-test.test.ts
```

Exit 0: **1 file passed; 113/113 tests passed**.

### Combined touched suites

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/provider-test-contract.test.ts
```

Exit 0: **2 files passed; 140/140 tests passed**.

## Full verification and audits

- `npm test` — exit 0: **35/35 files, 347/347 tests passed**.
- `npm run typecheck` — exit 0; `tsc --noEmit` emitted no diagnostics.
- `npm run lint` — exit 0; ESLint emitted no errors or warnings.
- `npm run build` — exit 0; optimized production build compiled, TypeScript completed, and **12/12 static pages** generated. The pre-existing nested-worktree multiple-lockfile workspace-root warning remained non-fatal.
- `git diff --check` — exit 0, no output.
- Dependency/lockfile diff — empty; no dependency or lockfile changes.
- Shared browser-path audit — no `Buffer`, `require`, `process`, or `node:` usage in `image-data-verifier.ts` or `provider-test-contract.ts`.
- Added-line logging/persistence audit — no console/logger or settings-write/persistence additions; rejected secrets, encoded credentials, upstream Base64, and Data URLs are asserted absent from structured failures.

## Exact changed-file list for this second fix cycle

```text
.superpowers/sdd/progress.md
.superpowers/sdd/task-6-report.md
src/modules/settings/image-data-verifier.ts
src/modules/settings/provider-test-contract.ts
src/modules/settings/provider-test.ts
tests/unit/provider-test-contract.test.ts
tests/unit/provider-test.test.ts
```

---

## Senior re-review third fix cycle — 2026-07-16

### Technically verified root causes and data flows

1. **Percent-encoded canonical-Base64 credentials in decoded image metadata:** `verifyImage` decoded provider `b64_json` into bytes and delegated reflection checks to `bytesReflectCredential`. The direct-byte branch scanned the complete `credentialCandidates(apiKey)` set (literal key, literal Bearer, canonical Base64 key, canonical Base64 Bearer), but the single percent-decoded branch scanned only literal key/Bearer. Therefore fully or partially percent-encoded canonical-Base64 credential metadata survived the decoded-image guard and reached structural verification.
2. **Minimally wrapped non-decodable streams:** the shared producer/contract verifier still accepted a final stored PNG DEFLATE block without a complete zlib trailer, baseline JPEG scans without referenced DQT/DHT tables, VP8/VP8L header-plus-one-byte wrappers, and GIF image streams with no color table or too few decoded pixels. Both producer success parsing and browser-side runtime-contract parsing reused this verifier, so the same weak acceptance propagated through both paths.
3. **GIF fragmented-subblock amplification:** GIF extension and image-data parsing represented each size-prefixed subblock as a separate `{start,end}` object. A response within the existing 16 MiB cap could therefore cause disproportionate heap/object overhead before validation completed.

### Exact RED evidence (tests added before production changes)

#### Percent-encoded canonical-Base64 credentials

```bash
npx vitest run tests/unit/provider-test.test.ts -t "fully percent-encoded canonical"
```

Exit 1: **2 failed, 124 skipped**. Both fully percent-encoded canonical-Base64 key/Bearer metadata cases returned image success instead of generic `INVALID_RESPONSE`.

```bash
npx vitest run tests/unit/provider-test.test.ts -t "mixed-percent-encoded canonical"
```

Exit 1: **2 failed, 124 skipped**. Both mixed-percent-encoded canonical-Base64 key/Bearer metadata cases returned image success instead of generic `INVALID_RESPONSE`.

#### Producer codec bypasses

```bash
npx vitest run tests/unit/provider-test.test.ts -t "minimally wrapped non-decodable"
```

Exit 1: **6 failed, 7 passed, 113 skipped**. The new PNG, JPEG, VP8, VP8L, and GIF adversarial fixtures were accepted as successes instead of generic image `INVALID_RESPONSE` failures.

#### Shared contract codec and GIF budget bypasses

```bash
npx vitest run tests/unit/provider-test-contract.test.ts -t "minimally wrapped|work budget"
```

Exit 1: **7 failed, 27 skipped**. The shared runtime contract parsed the non-decodable image successes and over-budget fragmented GIF instead of rejecting them.

#### Producer GIF work budget

```bash
npx vitest run tests/unit/provider-test.test.ts -t "subblock work budget|large fragmented extension|image LZW bytes split"
```

Exit 1: **1 failed, 2 passed, 123 skipped**. The budget-exceeding fragmented GIF returned success instead of generic `INVALID_RESPONSE`; the below-budget fragmented extension and one-byte image subblocks were already accepted.

### Minimal implementation

- `bytesReflectCredential` now computes `credentialCandidates(apiKey)` once and scans the complete bounded set both before and after the existing single percent-decoding pass. It does not recursively decode metadata or search arbitrary Base64 substrings.
- The shared synchronous browser-compatible verifier now conservatively validates PNG zlib/DEFLATE termination, exact Adler-32, inflated scanline size, and filter bytes; requires JPEG baseline scan components to reference parsed DQT/DHT tables; rejects non-credible tiny VP8/VP8L payloads; and requires GIF color tables plus an LZW stream yielding exactly the image pixel count.
- GIF extension blocks skip directly, while image LZW reads bytes/bits across size-prefixed subblocks using a streaming cursor. Work is bounded by 8,192 GIF block/subblock items and 1,000,000 LZW codes; no per-subblock range/object arrays or test-only production APIs were added.
- The retained 1x1 PNG fixture was replaced with a structurally valid PNG whose zlib Adler-32 matches its decompressed scanline. Existing valid PNG/JPEG/WebP/GIF and large safe metadata behavior remains covered.

### Exact GREEN evidence

```bash
npx vitest run tests/unit/provider-test.test.ts -t "fully percent-encoded canonical|mixed-percent-encoded canonical"
```

Exit 0: **4 passed, 122 skipped**.

```bash
npx vitest run tests/unit/provider-test.test.ts -t "minimally wrapped non-decodable"
```

Exit 0: **13 passed, 113 skipped**.

```bash
npx vitest run tests/unit/provider-test-contract.test.ts -t "minimally wrapped|work budget"
```

Exit 0: **7 passed, 27 skipped**.

```bash
npx vitest run tests/unit/provider-test.test.ts -t "GIF without a color table|GIF with a color table but too few|subblock work budget|large fragmented extension|image LZW bytes split|structurally valid 'image/gif'"
```

Exit 0: **6 passed, 120 skipped**.

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/provider-test-contract.test.ts
```

Exit 0 after the final fragmented-GIF contract assertion: **2/2 files, 161/161 tests passed**.

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/provider-test-contract.test.ts tests/unit/settings-feedback.test.tsx tests/unit/provider-test-result.test.tsx
```

Fresh final run exit 0: **4/4 files, 181/181 tests passed**.

### Full verification and audits

- First fresh `npm test` attempt was terminated by the host with exit 137 before Vitest produced any file/test result. Process inspection found no surviving Vitest workers; an immediate rerun of the exact command completed normally.
- `npm test` rerun — exit 0; **35/35 files, 368/368 tests passed**.
- `npm run typecheck` — exit 0; `tsc --noEmit` emitted no diagnostics.
- `npm run lint` — exit 0; ESLint emitted no warnings or errors.
- `npm run build` — exit 0; prebuild metadata check, optimized compilation, TypeScript, page-data collection, **12/12 static pages**, and final optimization completed. Only the pre-existing non-fatal nested-worktree multiple-lockfile workspace-root warning appeared.
- `git diff --check` — exit 0, no output.
- Dependency/lockfile diff — empty; no dependency or lockfile changes.
- Shared browser-path audit — no `Buffer`, `require`, `process`, or `node:` usage in `image-data-verifier.ts` or `provider-test-contract.ts`.
- Added-line logging/persistence audit — no console/logger, storage, file-write, secret-write, or settings-persistence additions.
- Leak audit — producer failures remain generic structured `INVALID_RESPONSE`; adversarial tests assert serialized results exclude the raw key, Bearer credential, canonical Base64 candidate, percent-encoded candidate, rejected `b64_json`, and Data URL.

### Exact changed-file list for this third fix cycle

```text
.superpowers/sdd/progress.md
.superpowers/sdd/task-6-report.md
src/modules/settings/image-data-verifier.ts
src/modules/settings/provider-test.ts
tests/unit/provider-test-contract.test.ts
tests/unit/provider-test.test.ts
```

---

## Senior re-review fourth fix cycle — 2026-07-16

### Technically verified root cause and data flow

`verifyPng` bounded the provider image byte size but did not bound the number of synchronous PNG chunk work items. It parsed and CRC-checked every chunk and retained one `{start,end}` object for every `IDAT`. A near-cap payload could therefore contain hundreds of thousands of tiny `IDAT` chunks, causing disproportionate object allocation, GC pressure, and event-loop work in both the producer path and the browser-imported shared contract verifier.

### Exact RED evidence (tests added before production changes)

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/provider-test-contract.test.ts -t "reasonably fragmented|bounded IDAT chunk work budget|malformed over-budget PNG"
```

Exit 1:

- `tests/unit/provider-test-contract.test.ts`: **1 failed, 35 skipped**.
- `tests/unit/provider-test.test.ts`: **1 failed, 126 skipped**.
- Combined selected tests: **2 failed, 3 passed, 161 skipped**.
- The producer and shared contract both accepted the otherwise-valid PNG containing **4,097 one-byte IDAT chunks** instead of rejecting it. The reasonably fragmented valid PNG and malformed-over-budget no-throw case already passed.

### Minimal implementation

- Added a deterministic conservative PNG budget of **4,096 IDAT chunks** and **4,098 total chunk work items** (IHDR + IDAT budget + IEND).
- The total work budget is checked before reading or processing each chunk.
- The IDAT budget rejects the 4,097th IDAT before CRC calculation or range retention.
- Replaced per-IDAT `{start,end}` objects with compact numeric start/end pairs.
- Preserved valid fragmentation: a valid PNG split across 64 IDAT chunks remains accepted with byte-derived dimensions in both producer and shared-contract paths.

### Exact GREEN evidence

#### Required regression focus

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/provider-test-contract.test.ts -t "reasonably fragmented|bounded IDAT chunk work budget|malformed over-budget PNG"
```

Exit 0: **2/2 files passed; 5 passed, 161 skipped**.

#### Complete provider and contract suites

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/provider-test-contract.test.ts
```

Exit 0: **2/2 files passed; 166/166 tests passed**.

#### Focused four touched/affected suites

```bash
npx vitest run tests/unit/provider-test.test.ts tests/unit/provider-test-contract.test.ts tests/unit/settings-feedback.test.tsx tests/unit/provider-test-result.test.tsx
```

Exit 0: **4/4 files passed; 186/186 tests passed**.

### Full verification and audits

- `npm test` — exit 0: **35/35 files, 373/373 tests passed**.
- `npm run typecheck` — exit 0; `tsc --noEmit` emitted no diagnostics.
- `npm run lint` — exit 0; ESLint emitted no errors or warnings.
- `npm run build` — exit 0; optimized production build compiled, TypeScript completed, and **12/12 static pages** generated. The pre-existing nested-worktree multiple-lockfile workspace-root warning remained non-fatal.
- `git diff --check` — exit 0, no output.
- Dependency/lockfile diff — empty; no dependency or lockfile changes.
- Shared browser-path audit — no `Buffer`, `process`, `require`, or `node:` usage in `image-data-verifier.ts` or `provider-test-contract.ts`.
- Added-line logging/persistence audit — no console/logger, storage, secret-write, persistence, or file-write additions.
- Failure assertions confirm generic `INVALID_RESPONSE`; serialized results exclude API keys, rejected Base64, and Data URLs.

### Exact changed-file list for this fourth fix cycle

```text
.superpowers/sdd/progress.md
.superpowers/sdd/task-6-report.md
src/modules/settings/image-data-verifier.ts
tests/unit/provider-test-contract.test.ts
tests/unit/provider-test.test.ts
```
