# gzh-design-skill Renderer Design

## Goal
让工作流右侧预览和最终 `articleHtml` 不再只是换主题色，而是按 `isjiamu/gzh-design-skill` 的公众号排版组件风格输出接近 GitHub 展示的内联 HTML。

## Scope
本阶段做确定性内置 renderer，不调用 AI、不新增复杂模板编辑器。覆盖 6 个已登记主题：摸鱼绿、红白色系、石墨极简、留白禅意、摸鱼票据、橄榄手记。

## Approach
1. 在项目内新增 gzh-design renderer 模块，负责把 `ArticleDraft.articleMarkdown + themeId + brand` 转换为公众号兼容内联 HTML。
2. renderer 输出必须包含 gzh-design-skill 的关键视觉结构：`span leaf=""`、主题外框/标题组件、目录/导语卡、章节编号、段落内联样式、关键词下划线或强调色。
3. `normalizeDraft()` 和前端切换模板时都走同一 renderer，保证“生成、预览、切换、发布”使用同一份 HTML。
4. 预览区移除额外的简化正文壳样式，直接展示最终公众号 HTML；外层保留手机预览容器和图文消息卡。

## Non-goals
- 不完整复刻 gzh-design-skill 45~75 个区块库。
- 不做自定义主题生成器。
- 不在本阶段导出粘贴到微信后台的独立 HTML 文件。

## Success Criteria
- 切换主题后，`articleHtml` 内容发生结构性变化，不只是主题名/颜色变化。
- 生成的 HTML 包含公众号兼容内联样式和 `span leaf=""`。
- 预览区直接显示 renderer 输出，不再套简化 `articleBodyStyle()`。
- 测试覆盖 renderer、后端 normalize、前端切换预览。
