# WeChat Publisher

WeChat Publisher 是一个本地优先的微信公众号 AI 工作流网站，用来把品牌档案、七天选题计划、单篇文章生成、封面生成、模板排版预览和发布动作串成一个可视化工作台。

## 当前能力

- **品牌驱动生成**：在设置页维护品牌档案后，AI 可以直接读取品牌定位、受众、语气、栏目和关键词生成选题与文章，不强制用户先手写主题。
- **七天大纲树**：先生成 7 天连续发布主题计划，每天主题带逻辑关系、栏目、角度和读者价值；支持整体重生成，也支持进入单日工作台继续细化。
- **单篇文章工作流**：围绕标题、正文、封面、模板选择和最终预览组织成卡片式流程，用户可以对任一卡片补充提示词并重新生成。
- **公众号样式预览**：内置 `gzh-design-skill` 模板风格，模板选择会实时影响公众号正文预览；支持封面预览与正文预览切换。
- **封面生成流程**：接入独立图片模型配置，生成后的封面会保存到本地数据目录并参与文章预览与发布。
- **发布到公众号**：集成 `baoyu-post-to-wechat`，支持浏览器发布、API 发布和远程 API 发布。默认浏览器发布不需要 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`，首次使用需要登录公众号后台；API/远程 API 适合已配置公众号开发者凭证和 IP 白名单的账号。
- **本地持久化**：使用本地 SQLite 保存七天计划、单篇文章草稿、封面路径、工作流运行状态和加密后的模型/发布配置。

## Supported local platform

- **Node.js:** Node.js 24.x (`.node-version` pins the validated 24.18.0 toolchain).
- **Package manager:** npm 11.16.0, recorded in `package.json`.
- **Operating systems:** macOS and Linux. The local MVP is intentionally limited to these POSIX platforms.
- **POSIX dependencies:** administrator reset uses an interactive terminal and `stty`; the E2E lifecycle harness also relies on POSIX process and signal behavior. Native Windows is not supported for the Phase 1 local reset/E2E toolchain.

## Quick start

```bash
npm ci
npm run dev
```

开发服务默认只监听本机。首次进入应用后，先完成本地管理员初始化，然后在设置页配置：

1. 品牌档案
2. 文本模型供应商
3. 图片模型供应商
4. 公众号发布方式（默认浏览器发布，无需 AppID/AppSecret）

常用检查命令：

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e -- --workers=2
```

## Local administrator reset

Run `npm run admin:reset` only from an interactive terminal on supported macOS or Linux hosts. The command refuses unsupported operating systems before opening application data, refuses to run while the application lock is active, prints the database path and irreversible-access warning, and requires the exact phrase `RESET LOCAL ADMIN` before reading the new password without terminal echo.
