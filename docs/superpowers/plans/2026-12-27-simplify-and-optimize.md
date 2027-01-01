# vue-lite-layer 简化与优化落地计划

> For agentic workers: execute this plan task-by-task with TDD and verification.

**Goal:** 按 2026-12-27 的代码分析建议落地低/中风险重构，修复发现的关闭状态机与过渡清理隐患，保持公共 API 与既有行为稳定。

**Architecture:** 把 LiteLayer 的停靠几何/拖拽与最小化/恢复过渡抽到独立 composable；以统一写入助手收敛 reactive windowStyle 与 DOM 样式；共享主题环境监听；Nuxt 模块选项改为表驱动校验；其余做小范围清理。

**Tech Stack:** Vue 3 `<script setup>`、TypeScript、Vitest + jsdom、SCSS、Nuxt kit。

**Spec:** 用户消息“按建议落地”所批准的 2026-12-27 简化优化分析（记忆条目 project/todo 0my5f600i-ac16355c2ad347da951c2bc61b）。

## Global Constraints
- 不改变公共导出 API 与实例方法签名。
- 保持 Vue 3.3/3.4 兼容（不使用 useTemplateRef 等 3.5+ 专用 API）。
- 保持既有 16 个测试文件 98 个用例全绿，并新增回归测试。
- 不引入新依赖。
- 尊重 prefers-reduced-motion 与卸载中断清理。
- 动画时长继续复用 transitionDuration = 200ms。

## Review Focus
1. beforeClose 挂起期间的多次关闭请求：排队 Promise 必须等后续请求真正处理完；首个请求被拒时最新 context 生效。
2. 最小化/恢复过渡中断、卸载或 reduced-motion：清理监听/定时器，不重复收尾、不复活已卸载层。
3. 最大化/恢复/重复更新后 windowStyle 与真实 DOM 同步，拖拽期间无关重渲染不覆盖位置。
4. 非 auto 主题不创建全局监听；多个 auto 层共享同一 matchMedia/MutationObserver，全部卸载后释放。
5. Nuxt 选项校验与 pick 行为完全一致：非法值丢弃并告警，css 等仅构建期选项不进入 runtimeConfig。

## Tasks
### Task 1: 关闭状态机与过渡清理修复
- [ ] 新增 use-layer-close 单测：首请求挂起且被拒时，排队请求的 Promise 要等第二次 beforeClose 完成。
- [ ] 修复 use-layer-close finally 顺序；更新并发注释。
- [ ] use-layer-size 过渡清理完成后自动从集合移除；减少重复 parseFloat / 探针创建。
- [ ] 运行新增测试与全量单测。

### Task 2: 共享主题环境监听
- [ ] 新增主题监听测试：多个 auto 层共享监听，非 auto 不订阅，卸载后清理。
- [ ] 重写 use-layer-theme 模块级环境订阅；主题模式变化时惰性订阅/退订。
- [ ] 抽出共享主题常量供 module-options 与 use-layer-theme 使用。

### Task 3: Nuxt module-options 表驱动
- [ ] 先运行现有 nuxt-module-options 测试确认基线。
- [ ] 用统一 optionRules 表驱动布尔/字符串选项的 pick 与 warn；主题校验保持原有告警路径和文案。
- [ ] 运行 nuxt-module / nuxt-module-options 测试。

### Task 4: 抽出 use-layer-dock
- [ ] 新增/保持停靠布局、换行、拖拽相关测试通过。
- [ ] 将停靠几何、dockLayout、dockItemRect、dock 拖拽、bounds 监听逻辑移到 lib/composables/use-layer-dock.ts，并通过接口注入 readonly props 与 layerRef。
- [ ] LiteLayer 只调用 useLayerDock 返回的状态/方法。

### Task 5: 抽出 use-layer-minimize-restore
- [ ] 先跑现有最小化/恢复/最大化动画测试作为基线（810+ 行 LiteLayer 测试）。
- [ ] 将 handleRestore / handleMinimize / restoreStartStyle / 过渡清理抽到 composable；去掉 LiteLayer 内重复的 minimizeFallbackTimer，改用 withTransition 内置兜底。
- [ ] 补充拖拽/过渡中卸载或 reduced-motion 必要的回归测试。
- [ ] 运行 tests/components/lite-layer.test.ts。

### Task 6: 统一窗口样式写入模型
- [ ] 在 use-layer-size 内部整理单一写入入口（同步 reactive windowStyle 与 DOM），让 clamp/position/drag/resize 都经它；LiteLayer 最小化/恢复用统一 rect→style helper。
- [ ] 确保拖拽中 windowStyle 与 inline style 同步，增加“拖拽期间 props 更新不重置位置”测试。
- [ ] 运行全量单元、类型检查。

### Task 7: 收尾验证
- [ ] pnpm test:unit
- [ ] pnpm test:types
- [ ] pnpm lib:build（或分步 type-check/build）
- [ ] git diff 自审，确认无无关文件改动。