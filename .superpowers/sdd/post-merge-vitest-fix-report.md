# Post-Merge Vitest Discovery Fix Report

Date: 2026-07-16
Worktree: `/Users/hl/Documents/gzh-skill/.worktrees/wechat-publisher-implementation`
Branch: `codex/wechat-publisher-implementation`
Base HEAD: `b5e8c539ae3524921745e9243ac65fda0f2f39fa`

## Scope and preserved boundaries

Changed only Vitest discovery configuration and one focused unit regression:

- `vitest.config.ts`
- `tests/unit/vitest-config.test.ts`
- this report

No product, authentication, provider, build, package dependency, or E2E lifecycle behavior was changed.

## Root cause

`vitest.config.ts` supplied its own `test.exclude` array:

```text
["tests/e2e/**", "node_modules/**"]
```

That replacement discarded Vitest's default recursive exclusions. The remaining root-relative patterns excluded the repository's root `tests/e2e` and `node_modules` trees, but did not exclude repository-local `.worktrees`, nested `node_modules`, or nested `tests/e2e` trees. When the main checkout was the Vitest root and the implementation checkout existed below `.worktrees/wechat-publisher-implementation`, Vitest traversed that nested checkout and its dependencies, producing duplicate React instances, accidental E2E/dependency test execution, and inflated discovery.

The minimal fix composes with `configDefaults.exclude` and adds recursive project-specific exclusions:

```ts
exclude: [
  ...configDefaults.exclude,
  "**/tests/e2e/**",
  "**/.worktrees/**",
]
```

This restores Vitest's recursive `node_modules`/`.git` defaults, excludes E2E trees at any repository depth, and excludes local linked worktrees as a whole.

## Strict TDD evidence

### Baseline

Before adding the regression:

```text
npm test
Test Files  32 passed (32)
Tests       250 passed (250)
```

### RED

The regression creates a temporary repository topology and calls Vitest's programmatic `globTestSpecifications()` API with the imported repository config. The fixture contains:

- intended root unit and integration tests;
- a root E2E test;
- unit, E2E, and dependency tests below `.worktrees/local`;
- a nested package `node_modules` test;
- a nested package E2E test.

Before the config fix:

```text
npm test -- tests/unit/vitest-config.test.ts
Test Files  1 failed (1)
Tests       1 failed (1)
```

The expected two root files were discovered, but five unsafe files were also returned:

```text
.worktrees/local/node_modules/example/dependency.test.ts
.worktrees/local/tests/e2e/worktree-e2e.spec.ts
.worktrees/local/tests/unit/worktree-unit.test.ts
packages/example/node_modules/example/dependency.test.ts
packages/example/tests/e2e/nested-e2e.spec.ts
```

This was the intended failure reason: the old exclusion contract admitted local-worktree, nested dependency, and nested E2E tests.

### GREEN

After the minimal config change:

```text
npm test -- tests/unit/vitest-config.test.ts
Test Files  1 passed (1)
Tests       1 passed (1)
```

The discovery result is exactly:

```text
tests/integration/root-integration.test.ts
tests/unit/root-unit.test.ts
```

## Verification evidence

### Feature worktree

```text
npm test
Test Files  33 passed (33)
Tests       251 passed (251)

npm run typecheck
PASS - tsc --noEmit, exit 0

npm run lint
PASS - eslint ., exit 0

git diff --check
PASS - no output
```

### Original main-plus-nested-worktree topology

The main checkout remained unchanged at `b5e8c539ae3524921745e9243ac65fda0f2f39fa`. A temporary config wrapper imported the feature worktree's fixed config, set Vitest's root to the main checkout, and rebased only the `@` alias to the main checkout so test execution could not mix React instances across checkouts.

```text
./node_modules/.bin/vitest run --config <temporary-wrapper>
RUN v4.1.10 /Users/hl/Documents/gzh-skill
Test Files  32 passed (32)
Tests       250 passed (250)
```

This proves the fixed discovery contract ignores the nested implementation worktree while preserving the main checkout's intended 32-file suite. A direct external-config attempt also selected 32 files, but its original feature-worktree `@` alias mixed source and renderer dependencies across checkouts and reproduced the duplicate-React execution symptom; the temporary wrapper corrected only that verification artifact.

The exact post-commit topology command is:

```bash
temporary_config=$(mktemp /tmp/post-merge-vitest.XXXXXX.mts)
trap 'rm -f "$temporary_config"' EXIT
cat > "$temporary_config" <<'CONFIG'
import path from "node:path";
import featureConfig from "/Users/hl/Documents/gzh-skill/.worktrees/wechat-publisher-implementation/vitest.config.ts";

const mainRoot = "/Users/hl/Documents/gzh-skill";

export default {
  ...featureConfig,
  root: mainRoot,
  resolve: {
    ...featureConfig.resolve,
    alias: { "@": path.join(mainRoot, "src") },
  },
};
CONFIG
./node_modules/.bin/vitest run --config "$temporary_config"
```

## Cleanup

The generated ignored `tsconfig.tsbuildinfo` file was removed. The temporary discovery directories and temporary topology config are deleted by test/script cleanup. No main-worktree files were changed.
