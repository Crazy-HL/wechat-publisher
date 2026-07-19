# Workflow Tree Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `/workflows` into a two-level workflow tree: seven-day outline tree first, then single-article workflow tree for title, content, cover, template, preview, and publish.

**Architecture:** Keep existing APIs and persistence intact. Refactor the client workspace into focused render helpers inside `src/app/workflows/workflows-workspace.tsx`, using state to switch between `outline` and `article` modes and between `cover` and `article` preview tabs. Reuse existing draft, cover, template rendering, confirm, and publish calls.

**Tech Stack:** Next.js App Router, React 19 client component, TypeScript, inline CSSProperties consistent with current codebase, Vitest + Testing Library.

## Global Constraints

- Do not change text/image provider settings behavior.
- Do not add new database tables in this iteration.
- Template switching must not call AI; it only rerenders current draft HTML.
- The default `/workflows` view must be the seven-day outline tree.
- Cover prompt and tags must not be displayed in the normal preview surface.
- Publishing controls must live at the end of the single-article workflow tree.
- Use existing API routes for topic plan generation, draft generation/regeneration, cover generation, confirm, transitions, and publish.

---

## File Structure

- Modify `src/app/workflows/workflows-workspace.tsx`: main UI refactor, new mode state, outline tree rendering, article workflow tree rendering, visual template cards, preview tabs, publish node.
- Modify `tests/unit/workflows-workspace.test.tsx`: behavioral tests for outline mode, entering article mode, template visual cards, preview tab switching, and publishing node placement.
- No schema/API changes are required for this UI-first redesign.

---

### Task 1: Test default seven-day outline tree mode

**Files:**
- Modify: `tests/unit/workflows-workspace.test.tsx`
- Modify: `src/app/workflows/workflows-workspace.tsx`

**Interfaces:**
- Consumes: `WorkflowsWorkspace` props: `initialBrand`, `initialTemplates`, `initialRuns`, `initialTopicPlan`.
- Produces: accessible outline UI with `aria-label="七天发布大纲树"` and Day buttons that call existing selection state.

- [ ] **Step 1: Write the failing test**

Add a test that renders a workspace with an initial topic plan and asserts:

```tsx
expect(screen.getByRole("heading", { name: "七天发布大纲树" })).toBeInTheDocument();
expect(screen.getByLabelText("七天发布大纲树")).toBeInTheDocument();
expect(screen.getByRole("button", { name: /进入 Day 1 单篇工作台/ })).toBeInTheDocument();
expect(screen.getByText(/主题逻辑/)).toBeInTheDocument();
expect(screen.queryByRole("heading", { name: "创建运行" })).not.toBeInTheDocument();
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npx vitest run tests/unit/workflows-workspace.test.tsx --pool=forks --maxWorkers=2
```

Expected: FAIL because the current page does not expose the new outline tree heading/labels.

- [ ] **Step 3: Implement minimal outline shell**

In `WorkflowsWorkspace`, add:

```ts
type WorkspaceMode = "outline" | "article";
const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("outline");
```

Replace the old top-level three-column body with an outline-first render branch. Keep existing functions and state. The outline branch must include:

```tsx
<section aria-label="七天发布大纲树">
  <h2>七天发布大纲树</h2>
  {topicPlanItems.map((item) => (
    <button type="button" onClick={() => { setSelectedTopicItemId(item.id || ""); setWorkspaceMode("article"); }}>
      进入 Day {item.dayIndex} 单篇工作台：{topicPlanItemTitle(item)}
    </button>
  ))}
</section>
```

- [ ] **Step 4: Run test to verify it passes**

Run the same Vitest command. Expected: PASS for the new test; fix any existing test expectations that are now intentionally obsolete.

---

### Task 2: Add article workflow mode navigation and nodes

**Files:**
- Modify: `tests/unit/workflows-workspace.test.tsx`
- Modify: `src/app/workflows/workflows-workspace.tsx`

**Interfaces:**
- Consumes: `workspaceMode`, `selectedTopicItem`, `draft`, `generateDraftFromTopicItem`, `generateCoverImage`, `confirmDraft`.
- Produces: article workflow tree with `aria-label="单篇文章工作流树"` and six nodes: title, content, cover, template, preview, publish.

- [ ] **Step 1: Write the failing test**

Add a test that clicks `进入 Day 1 单篇工作台` and asserts:

```tsx
expect(screen.getByRole("button", { name: /返回七天大纲树/ })).toBeInTheDocument();
expect(screen.getByLabelText("单篇文章工作流树")).toBeInTheDocument();
expect(screen.getByRole("heading", { name: "1. 题目" })).toBeInTheDocument();
expect(screen.getByRole("heading", { name: "2. 文章内容" })).toBeInTheDocument();
expect(screen.getByRole("heading", { name: "3. 封面生成" })).toBeInTheDocument();
expect(screen.getByRole("heading", { name: "4. 排版模板" })).toBeInTheDocument();
expect(screen.getByRole("heading", { name: "5. 整体预览" })).toBeInTheDocument();
expect(screen.getByRole("heading", { name: "6. 发布" })).toBeInTheDocument();
```

- [ ] **Step 2: Run test to verify it fails**

Run:

```bash
npx vitest run tests/unit/workflows-workspace.test.tsx --pool=forks --maxWorkers=2
```

Expected: FAIL because article mode workflow nodes do not exist yet.

- [ ] **Step 3: Implement article mode branch**

Add a render branch for `workspaceMode === "article"` with:

- back button `返回七天大纲树`;
- `section aria-label="单篇文章工作流树"`;
- six workflow node cards with headings exactly matching the test;
- existing generate draft, regenerate card, generate cover, template switch, preview, and confirm/publish buttons moved into these nodes.

- [ ] **Step 4: Run test to verify it passes**

Run the same Vitest command. Expected: PASS.

---

### Task 3: Add connected outline preview node with preview type switch

**Files:**
- Modify: `tests/unit/workflows-workspace.test.tsx`
- Modify: `src/app/workflows/workflows-workspace.tsx`

**Interfaces:**
- Consumes: `ClientTopicPlanItem.draftJson`, `articleHtml`, `coverUrl`, `coverPath`.
- Produces: outline connected preview panel with two tabs: `文章预览` and `封面预览`.

- [ ] **Step 1: Write failing test**

Render an initial topic plan item with `draftJson` containing an `ArticleDraft` and `coverUrl`. Assert:

```tsx
expect(screen.getByRole("heading", { name: "连接预览" })).toBeInTheDocument();
expect(screen.getByRole("button", { name: "文章预览" })).toBeInTheDocument();
expect(screen.getByRole("button", { name: "封面预览" })).toBeInTheDocument();
await user.click(screen.getByRole("button", { name: "封面预览" }));
expect(screen.getByAltText("大纲树封面预览")).toBeInTheDocument();
```

- [ ] **Step 2: Run test to verify it fails**

Run workspace test. Expected: FAIL.

- [ ] **Step 3: Implement outline connected preview**

Add:

```ts
type PreviewMode = "article" | "cover";
const [outlinePreviewMode, setOutlinePreviewMode] = useState<PreviewMode>("article");
```

Create `draftFromTopicItem(item)` parser reuse if already present. Show article summary/html in article mode and image/card in cover mode.

- [ ] **Step 4: Run test to verify it passes**

Run workspace test. Expected: PASS.

---

### Task 4: Replace template name list with visual template cards

**Files:**
- Modify: `tests/unit/workflows-workspace.test.tsx`
- Modify: `src/app/workflows/workflows-workspace.tsx`

**Interfaces:**
- Consumes: `gzhDesignThemes`, `switchDraftTheme(themeId)`.
- Produces: visual template cards with `data-testid="template-preview-card"`, title sample, quote sample, body sample, and selected state.

- [ ] **Step 1: Write failing test**

In article mode with a draft, assert:

```tsx
expect(screen.getAllByTestId("template-preview-card").length).toBeGreaterThan(1);
expect(screen.getByText("标题样式预览")).toBeInTheDocument();
expect(screen.getByText("重点提示块"));
expect(screen.getByText("正文段落展示模板的字号、行距和强调色。"));
```

Mock `fetch` and click another template card, then assert no `/api/workflows/drafts` request was made by template switching.

- [ ] **Step 2: Run test to verify it fails**

Run workspace test. Expected: FAIL.

- [ ] **Step 3: Implement visual template cards**

Render each `gzhDesignThemes` item as a button/card with inline miniature article preview:

- title sample `标题样式预览`;
- pill or quote `重点提示块`;
- paragraph `正文段落展示模板的字号、行距和强调色。`;
- selected outline when `selectedDesignThemeId === theme.id`.

Click calls `switchDraftTheme(theme.id)` only.

- [ ] **Step 4: Run test to verify it passes**

Run workspace test. Expected: PASS.

---

### Task 5: Move final preview and publish controls into workflow end state

**Files:**
- Modify: `tests/unit/workflows-workspace.test.tsx`
- Modify: `src/app/workflows/workflows-workspace.tsx`

**Interfaces:**
- Consumes: `draft`, `confirmDraft`, `publishRun`, `runs`.
- Produces: preview node with `封面效果` and `正文效果` tabs, plus publish node with `保存到公众号草稿箱`, `一键发布`, `定时发布` buttons.

- [ ] **Step 1: Write failing test**

In article mode with a draft, assert:

```tsx
expect(screen.getByRole("button", { name: "封面效果" })).toBeInTheDocument();
expect(screen.getByRole("button", { name: "正文效果" })).toBeInTheDocument();
expect(screen.getByRole("button", { name: "保存到公众号草稿箱" })).toBeInTheDocument();
expect(screen.getByRole("button", { name: "一键发布" })).toBeInTheDocument();
expect(screen.getByRole("button", { name: "定时发布" })).toBeInTheDocument();
```

- [ ] **Step 2: Run test to verify it fails**

Run workspace test. Expected: FAIL.

- [ ] **Step 3: Implement preview/publish end nodes**

Add:

```ts
const [articlePreviewMode, setArticlePreviewMode] = useState<PreviewMode>("cover");
```

Render final preview tabs inside node 5. Render publish buttons inside node 6:

- `保存到公众号草稿箱`: calls `confirmDraft()`;
- `一键发布`: if there is a ready run for current item, call `publishRun(run.id)`, otherwise call `confirmDraft()` first and explain the run is created;
- `定时发布`: show an inline disabled/coming-soon state or date input with explanatory text for phase one.

- [ ] **Step 4: Run test to verify it passes**

Run workspace test. Expected: PASS.

---

### Task 6: Full verification and manual smoke test

**Files:**
- Verify all modified files.

- [ ] **Step 1: Run focused tests**

```bash
npx vitest run tests/unit/workflows-workspace.test.tsx --pool=forks --maxWorkers=2
```

Expected: PASS.

- [ ] **Step 2: Run full verification**

```bash
npm run typecheck
npm run lint
git diff --check
npx vitest run --pool=forks --maxWorkers=2
npm run build
```

Expected: all commands exit 0.

- [ ] **Step 3: Confirm dev server**

```bash
lsof -nP -iTCP:3001 -sTCP:LISTEN
```

Expected: `127.0.0.1:3001` is listening.

- [ ] **Step 4: Manual smoke path**

Open `http://127.0.0.1:3001/workflows` and verify:

1. Page starts at seven-day outline tree;
2. Click Day 1 enters article workflow tree;
3. Generate article updates the selected Day node;
4. Generate cover displays cover image in cover preview;
5. Switch template changes article preview without AI request;
6. Publish node is last in the article workflow tree.
