# 工作流编排 MVP 设计

日期：2026-07-16
项目：WeChat Publisher / 文流
范围：`/workflows` 工作流模板、运行实例、人工状态看板与 SQLite 持久化

## 1. 背景

当前项目已经具备本地管理员认证、品牌档案、文本模型设置、图片模型设置和基础应用框架。导航中已有 `/workflows` 入口，但尚未实现页面和业务能力。

用户最终希望成品是一个能自动发布微信公众号的工作流网站：系统可按配置完成选题、写作、配图、审核和发布草稿。本阶段先实现可操作的状态看板，并为后续半自动、全自动执行预留数据结构和接口边界。

参考能力：`baoyu-post-to-wechat` skill 支持通过 `api`、`browser`、`remote-api` 将 Markdown/HTML/plain text 文章发布到微信公众号草稿箱。本阶段只保存发布方式偏好，不实际调用发布脚本。

## 2. 目标

本阶段实现一个真实可用的 `/workflows` 工作流中心：

- 能创建、编辑、启用和停用工作流模板。
- 能从模板创建工作流运行实例。
- 能在看板中查看每个实例当前进度。
- 能人工开始、完成、阻塞、恢复、取消运行实例。
- 所有数据保存到本地 SQLite。
- 暂不调用 AI 或公众号发布脚本，但保留后续自动执行字段。

## 3. 非目标

本阶段不实现：

- AI 选题、写作或图片生成。
- 实际调用 `baoyu-post-to-wechat` 发布到微信公众号。
- 后台定时任务或 worker。
- 拖拽式流程编辑器。
- 多公众号账号配置。
- 完整 `/reviews` 和 `/publishing` 页面。

## 4. 推荐方案

采用“轻量模板 + 实例状态机”的 MVP 方案，并吸收可配置步骤引擎的扩展字段。

本阶段固定内置一套公众号文章发布流程，避免过早实现复杂步骤编辑器；但数据模型中保留 `automationMode`、`executorType`、`publishMethod`、`outputJson`、`scheduledPublishAt` 等字段，以便后续升级到半自动或全自动。

## 5. 默认工作流步骤

模板默认包含 5 个步骤：

1. 选题
   - 目标：确定文章主题、栏目和关键词。
   - 未来执行器：文本模型生成选题。
2. 写作
   - 目标：生成或完善正文。
   - 未来执行器：文本模型写作。
3. 配图
   - 目标：准备封面图和正文配图。
   - 未来执行器：图片模型生成封面和配图。
4. 审核
   - 目标：人工确认标题、摘要、正文、封面和敏感词。
   - 未来执行器：人工审核节点。
5. 发布草稿
   - 目标：保存到微信公众号草稿箱。
   - 未来执行器：`baoyu-post-to-wechat` 的 `api` / `browser` / `remote-api`。

## 6. 数据模型

### 6.1 `workflow_templates`

保存流程模板。

字段：

```ts
{
  id: string;
  name: string;
  description: string;
  status: "active" | "paused";
  automationMode: "manual" | "assisted" | "automatic";
  publishMethod: "api" | "browser" | "remote-api";
  defaultAuthor: string;
  defaultTheme: string;
  defaultColor: string;
  stepsJson: string;
  createdAt: Date;
  updatedAt: Date;
}
```

说明：

- `automationMode` 本轮默认为 `manual`，后续支持半自动和全自动。
- `publishMethod` 与 `baoyu-post-to-wechat` 对齐。
- `stepsJson` 保存模板步骤定义。本轮不拆步骤模板表，降低 MVP 复杂度。

### 6.2 `workflow_runs`

保存一次文章任务的运行实例。

字段：

```ts
{
  id: string;
  templateId: string;
  title: string;
  topic: string;
  columnName: string;
  status:
    | "draft"
    | "running"
    | "blocked"
    | "reviewing"
    | "ready_to_publish"
    | "published"
    | "failed"
    | "cancelled";
  currentStepKey: string;
  scheduledPublishAt: Date | null;
  sourceUrl: string;
  articlePath: string;
  coverPath: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}
```

说明：

- `title` 是文章任务标题。
- `topic` 保存选题说明。
- `articlePath` 和 `coverPath` 预留给后续文件型文章与封面。
- `scheduledPublishAt` 为未来定时发布保留。

### 6.3 `workflow_run_steps`

保存每个运行实例的步骤快照和状态。

字段：

```ts
{
  id: string;
  runId: string;
  stepKey: string;
  name: string;
  type: "topic" | "writing" | "image" | "review" | "publish";
  executorType: "manual" | "ai_text" | "ai_image" | "wechat_publish";
  status: "pending" | "running" | "blocked" | "completed" | "failed" | "skipped";
  orderIndex: number;
  startedAt: Date | null;
  completedAt: Date | null;
  errorMessage: string;
  notes: string;
  outputJson: string;
  createdAt: Date;
  updatedAt: Date;
}
```

说明：

- 本轮所有步骤都由用户人工推进。
- `executorType` 预留给未来自动执行器。
- `outputJson` 预留保存生成内容、图片路径、公众号 `media_id` 或发布结果。

## 7. 页面设计

### 7.1 页面入口

实现 `/workflows`，继续使用现有 `AppShell`，高亮导航中的“工作流”。

页面文案：

> 工作流中心
>
> 先把公众号文章流程标准化，再逐步接入自动选题、写作、配图和发布草稿。

### 7.2 顶部概览

展示统计卡片：

- 活跃模板数量。
- 运行中实例数量。
- 阻塞实例数量。
- 待审核实例数量。
- 今日计划发布数量。

### 7.3 模板区

模板卡片展示：

- 模板名称。
- 描述。
- 自动化模式。
- 发布方式。
- 步骤数。
- 状态。
- 操作：编辑模板、创建文章任务。

MVP 表单字段：

- 模板名称。
- 描述。
- 自动化模式，默认 `manual`。
- 发布方式，默认 `api`。
- 默认作者。
- 默认主题。
- 默认颜色。
- 状态。

步骤暂不允许自由增删，统一使用默认 5 步公众号流程。

### 7.4 实例看板区

实例按状态分组展示：

- 草稿。
- 进行中。
- 已阻塞。
- 待审核。
- 准备发布。
- 已发布 / 已完成。

实例卡片展示：

- 标题。
- 选题。
- 所属栏目。
- 来源模板。
- 当前步骤。
- 计划发布时间。
- 最近更新时间。
- 操作按钮：开始/继续、完成当前步骤、标记阻塞、恢复、取消。

步骤进度展示示例：

```text
✓ 选题
→ 写作
○ 配图
○ 审核
○ 发布草稿
```

每个步骤可展示状态、备注、错误信息和完成时间。

## 8. 交互流程

### 8.1 创建模板

1. 用户点击“新建工作流模板”。
2. 填写模板名称、描述、发布方式等。
3. 保存后系统写入默认 5 个步骤。
4. 模板出现在模板区。

### 8.2 创建运行实例

1. 用户在模板卡片点击“创建文章任务”。
2. 填写标题、选题、栏目、计划发布时间和备注。
3. 系统复制模板步骤快照到 `workflow_run_steps`。
4. 实例进入“草稿”状态。

### 8.3 推进实例

- `start`
  - 当前 pending 步骤变为 running。
  - 实例状态变为 running。
- `complete_current_step`
  - 当前 running 步骤变为 completed。
  - 指针移动到下一个 pending 步骤。
  - 下一个是审核步骤时，实例状态变为 reviewing。
  - 下一个是发布草稿步骤时，实例状态变为 ready_to_publish。
  - 没有下一个步骤时，实例状态变为 published。
- `block`
  - 当前步骤变为 blocked。
  - 实例状态变为 blocked。
- `resume`
  - blocked 步骤恢复为 running。
  - 实例状态恢复为 running、reviewing 或 ready_to_publish，取决于当前步骤类型。
- `cancel`
  - 实例状态变为 cancelled。

## 9. API 设计

### 9.1 `GET /api/workflows`

返回：

```ts
{
  templates: WorkflowTemplate[];
  runs: WorkflowRunWithSteps[];
}
```

### 9.2 `POST /api/workflows/templates`

创建模板。

请求：

```ts
{
  name: string;
  description?: string;
  automationMode?: "manual" | "assisted" | "automatic";
  publishMethod?: "api" | "browser" | "remote-api";
  defaultAuthor?: string;
  defaultTheme?: string;
  defaultColor?: string;
  status?: "active" | "paused";
}
```

### 9.3 `PUT /api/workflows/templates/[id]`

更新模板基础信息。

本轮模板更新不反向修改已经创建的实例步骤快照。

### 9.4 `POST /api/workflows/runs`

从模板创建实例。

请求：

```ts
{
  templateId: string;
  title: string;
  topic?: string;
  columnName?: string;
  scheduledPublishAt?: number | null;
  sourceUrl?: string;
  notes?: string;
}
```

### 9.5 `POST /api/workflows/runs/[id]/transition`

推进实例状态。

请求：

```ts
{
  action: "start" | "complete_current_step" | "block" | "resume" | "cancel";
  notes?: string;
}
```

## 10. 服务层设计

新增模块：

```text
src/modules/workflows/schema.ts
src/modules/workflows/repository.ts
src/modules/workflows/service.ts
```

### 10.1 `schema.ts`

职责：

- 定义 Zod 输入校验。
- 定义状态枚举。
- 定义默认步骤。
- 导出 TypeScript 类型。

### 10.2 `repository.ts`

职责：

- SQLite CRUD。
- JSON 字段解析和序列化。
- 查询模板、实例和步骤。
- 确保实例步骤是模板步骤的快照。

### 10.3 `service.ts`

职责：

- 创建模板。
- 更新模板。
- 创建运行实例。
- 推进状态机。
- 拒绝非法状态跳转。

## 11. 状态机规则

允许的实例状态变化：

```text
draft -> running
running -> blocked
running -> reviewing
running -> ready_to_publish
running -> published
blocked -> running
reviewing -> running
reviewing -> blocked
ready_to_publish -> running
ready_to_publish -> published
any active state -> cancelled
```

约束：

- 已取消的实例不能继续推进。
- 已发布的实例不能继续推进。
- 没有步骤的实例不能启动。
- 当前步骤处于 failed 或 blocked 时不能直接完成，必须先恢复或重试。
- 创建实例时必须复制模板步骤快照，模板修改不得影响历史运行。

## 12. 后续全自动扩展点

本轮保留以下扩展点：

1. `automationMode`
   - 当前：`manual`。
   - 未来：`assisted` / `automatic`。
2. `executorType`
   - 当前人工推进。
   - 未来映射到 `ai_text`、`ai_image`、`wechat_publish`。
3. `outputJson`
   - 当前可为空。
   - 未来保存生成标题、文章 Markdown 路径、图片路径、公众号 `media_id` 和发布接口结果。
4. `scheduledPublishAt`
   - 当前只展示。
   - 未来由后台 worker 扫描执行。
5. `publishMethod`
   - 当前只保存偏好。
   - 未来调用 `baoyu-post-to-wechat` 的 `api`、`browser` 或 `remote-api`。

## 13. 测试计划

### 13.1 单元测试

新增：

```text
tests/unit/workflow-service.test.ts
```

覆盖：

- 创建模板会生成默认步骤。
- 创建实例会复制模板步骤快照。
- `start` 会启动第一个步骤。
- `complete_current_step` 会推进到下一步。
- 审核步骤会让实例进入 `reviewing`。
- 发布步骤会让实例进入 `ready_to_publish`。
- `block` / `resume` 状态正确。
- `cancelled` / `published` 不能继续推进。
- 非法 transition 返回错误。

### 13.2 集成测试

新增：

```text
tests/integration/workflow-route.test.ts
```

覆盖：

- `GET /api/workflows`。
- 创建模板。
- 创建实例。
- 推进实例。
- 无效请求被拒绝。
- mutation request guard 生效。

### 13.3 UI 测试

按实现拆分选择新增：

```text
tests/unit/workflows-page.test.tsx
```

或针对拆出的 client component 测试。

覆盖：

- 空状态展示。
- 模板卡片展示。
- 实例步骤进度展示。
- 状态按钮文案正确。

## 14. 安全和本地优先约束

- 所有 mutation API 继续使用 `guardMutationRequest`。
- 不记录 API Key、公众号凭证或正文全文到日志。
- 本轮不保存公众号 AppSecret 等发布凭证。
- 后续发布配置应继续走现有加密设置服务。
- 数据只保存在本地 SQLite。
- 不新增外部服务依赖。

## 15. 与现有项目对齐

实现时遵循当前项目模式：

- Next.js App Router。
- API 路由放在 `src/app/api/...`。
- 数据库迁移放在 `src/modules/db/migrate.ts`。
- Drizzle schema 放在 `src/modules/db/schema.ts`。
- 业务模块放在 `src/modules/workflows`。
- UI 使用当前暖色视觉系统和 `AppShell`。
- 导航中已有 `/workflows`，本轮补齐页面。

## 16. 当前工作区注意事项

开始实现前需注意，当前工作区已有未提交改动：

```text
next-env.d.ts
src/modules/auth/application-lock.ts
tests/unit/application-lock.test.ts
```

实现时不得覆盖或回退这些改动。提交 spec 或后续实现时应只 stage 本任务相关文件。
