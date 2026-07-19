# gzh-design Renderer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a deterministic gzh-design-skill-inspired renderer so workflow preview and final article HTML use real theme components instead of simple color swapping.

**Architecture:** Add a focused renderer module under `src/modules/design-themes/`, call it from workflow draft normalization and the React theme switcher, and simplify preview to render the final HTML directly. Keep AI generation unchanged.

**Tech Stack:** TypeScript, React, Vitest, Next.js App Router.

## Global Constraints

- Do not change text/image model settings behavior.
- Do not loosen cover requirement before publish.
- Do not call AI when switching template themes.
- Use inline HTML styles compatible with WeChat editor paste behavior.

---

### Task 1: Renderer Module

**Files:**
- Create: `src/modules/design-themes/renderer.ts`
- Test: `tests/unit/gzh-design-renderer.test.ts`

**Interfaces:**
- Produces: `renderGzhDesignArticle(input: { title: string; subtitle?: string; summary?: string; markdown: string; themeId: string; author?: string; columnName?: string; tags?: string[] }): string`

- [ ] Write failing tests asserting rendered HTML contains `span leaf`, theme-specific wrappers, chapter numbering, and different theme output.
- [ ] Implement markdown block parsing for `#`, `##`, `###`, blockquote, paragraphs, bold, code, and unordered lists.
- [ ] Implement six theme variable presets and component functions.
- [ ] Run renderer tests.

### Task 2: Backend Integration

**Files:**
- Modify: `src/modules/workflows/drafts.ts`
- Test: `tests/unit/workflow-draft-service.test.ts`

**Interfaces:**
- Consumes: `renderGzhDesignArticle(...)`
- Produces: normalized `ArticleDraft.articleHtml` using the renderer.

- [ ] Write failing test that generated draft HTML contains `span leaf` and selected theme component markers.
- [ ] Replace simplified `renderArticleHtml()` internals with `renderGzhDesignArticle()`.
- [ ] Run workflow draft tests.

### Task 3: Frontend Theme Switching and Preview

**Files:**
- Modify: `src/app/workflows/workflows-workspace.tsx`
- Test: `tests/unit/workflows-workspace.test.tsx`

**Interfaces:**
- Consumes: `renderGzhDesignArticle(...)`
- Produces: theme switching updates `draft.articleHtml` locally without fetch.

- [ ] Write failing UI test that switching theme changes preview HTML from one theme marker to another.
- [ ] Update `applyDesignThemeToDraft()` to regenerate `articleHtml` with renderer.
- [ ] Remove simplified `articleBodyStyle()` wrapper from article HTML preview.
- [ ] Run workspace tests.

### Task 4: Verification

**Files:**
- No new files.

- [ ] Run `npm run typecheck`.
- [ ] Run `npm run lint`.
- [ ] Run `git diff --check`.
- [ ] Run `npx vitest run --pool=forks --maxWorkers=2`.
- [ ] Run `npm run build`.
- [ ] Restart dev server on `http://127.0.0.1:3001`.
