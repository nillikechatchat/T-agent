# 需求实施计划：平台体验优化

基于需求文档 `requirements.md` 和技术设计 `design.md`，按 Phase 1（核心体验提升）优先级生成实施计划。

---

- [x] 1. 数据模型与 Store 扩展
  - [x] 1.1 在 `prisma/schema.prisma` 新增 `UserPreference`、`ExecutionTrace`、`MarketTemplate`、`CollabModeConfig` 四个模型，定义级联删除和复合索引。对应设计文档 §4.1
  - [x] 1.2 在 `src/lib/store.ts` 扩展 Zustand store，新增 `onboardingCompleted`、`onboardingStep`、`collabMode`、`pendingConfirmations`、`activeTraceId` 状态字段。对应设计文档 §4.2
  - [x] 1.3 运行 `npx prisma generate` 和 `npx prisma db push`，验证 schema 编译和数据库迁移
  - [x]* 1.4 为新增数据模型编写类型契约测试，验证 Prisma Client 生成的类型正确性

- [x] 2. 检查点 - 确保数据层就绪，测试通过后继续

- [x] 3. 协作模式引擎 (`src/lib/collab-mode.ts`)
  - [x] 3.1 创建 `src/lib/collab-mode.ts`，定义 `CollabMode` 类型（`confirm_each` | `on_exception` | `post_audit`）和 `AgentAction` 接口。对应需求 §3.3 AC1
  - [x] 3.2 实现 `getCollabMode(agentId)` 和 `setCollabMode(agentId, mode)`，通过 `CollabModeConfig` 模型持久化。对应需求 §3.3 AC1/AC4
  - [x] 3.3 实现 `shouldConfirm(agentId, action)` 逻辑：`confirm_each` 模式下所有非只读操作需确认，`on_exception` 模式下仅风险操作需确认，`post_audit` 模式下无需确认。对应需求 §3.3 AC2/AC3
  - [x] 3.4 实现确认超时机制：`confirmAction(actionId)` / `rejectAction(actionId)` + 5 分钟超时自动取消 + 审计日志记录。对应需求 §3.3 AC5
  - [x] 3.5 在 `src/app/api/agents/[id]/collab-mode/route.ts` 创建 GET/PUT API 端点，用于读取和修改协作模式
  - [x]* 3.6 编写协作模式引擎单元测试，覆盖模式切换、确认触发、超时处理

- [x] 4. 执行可视化组件 (`src/components/chat/execution-timeline.tsx`)
  - [x] 4.1 创建 `src/components/chat/execution-timeline.tsx`，定义 `ExecutionStep` 接口（id/type/status/content/toolName/toolArgs/toolResult/duration/tokenCount）。对应设计文档 §3.2
  - [x] 4.2 实现 `ThinkingStep` 子组件：紫色折叠面板，显示推理过程，支持展开/收起。对应需求 §3.2 AC3
  - [x] 4.3 实现 `ToolCallStep` 子组件：蓝色卡片，显示工具名+图标、输入参数（JSON 折叠）、执行状态、输出结果、重试按钮。对应需求 §3.2 AC2/AC5
  - [x] 4.4 实现 `StepProgress` 子组件：多步骤进度指示器（Step 1 ✓ → Step 2 ● → Step 3 ○）。对应需求 §3.2 AC4
  - [x] 4.5 实现阶段指示器组件：实时展示当前执行阶段（思考/工具调用/生成），对应需求 §3.2 AC1
  - [x] 4.6 将 `ExecutionTimeline` 集成到 `src/components/chat/message-content.tsx`，在消息渲染中展示执行步骤
  - [x]* 4.7 编写执行可视化组件的渲染测试，覆盖各步骤类型的正确展示

- [x] 5. 人机协作确认弹窗 (`src/components/chat/collab-confirm-dialog.tsx`)
  - [x] 5.1 创建 `src/components/chat/collab-confirm-dialog.tsx`，实现确认弹窗 UI：显示操作描述、风险等级、允许/拒绝/允许全部同类操作按钮。对应需求 §3.3 AC2/AC3 和设计文档 §2.3
  - [x] 5.2 在 `src/lib/store.ts` 中实现 `addConfirmation` 和 `resolveConfirmation` 状态管理
  - [x] 5.3 在 SSE 消息处理流程中集成协作模式检查：Agent 发起工具调用时，先调用 `shouldConfirm()`，需要确认则暂停并发送确认请求到前端。对应需求 §3.3 AC2
  - [x] 5.4 实现超时自动取消逻辑：确认请求发出后 5 分钟未响应，自动拒绝并 toast 通知用户。对应需求 §3.3 AC5

- [x] 6. 检查点 - 确保协作模式和执行可视化功能正常，测试通过后继续

- [x] 7. 引导式首次使用向导 (`src/components/app/onboarding-wizard.tsx`)
  - [x] 7.1 创建 `src/components/app/onboarding-wizard.tsx`，实现 4 步向导容器组件（步骤指示器 + 前进/后退/跳过）。对应需求 §3.1 AC1
  - [x] 7.2 实现步骤 1「欢迎」：平台核心功能介绍卡片（智能体管理、流式对话、工作流编排、技能市场）。对应需求 §3.1 AC1
  - [x] 7.3 实现步骤 2「选择模板」：展示 3 个推荐智能体模板（通用助手、代码助手、研究助手），支持一键选择。对应需求 §3.1 AC2
  - [x] 7.4 实现步骤 3「配置模型」：检测已有 API Key 状态，引导用户配置自定义服务商。对应需求 §3.1 AC2
  - [x] 7.5 实现步骤 4「完成」：创建智能体 + 自动跳转到对话页面发起首次对话。对应需求 §3.1 AC3
  - [x] 7.6 在 `src/app/page.tsx` 中集成向导：检查 `onboardingCompleted` 状态，未完成时展示向导覆盖层。对应需求 §3.1 AC4
- [x] 7.7 在 `src/components/views/dashboard-view.tsx` 添加「快速开始」入口，供跳过向导的用户重新触发。对应需求 §3.1 AC4

- [x] 8. 仪表盘信息架构升级 (`src/components/views/dashboard-view.tsx`)
  - [x] 8.3 实现异常指标警告标识：错误率 > 10% 时在卡片上显示红色警告图标。对应需求 §3.4 AC3
  - [x] 8.4 在 `UserPreference` 模型中持久化仪表盘布局偏好。对应需求 §3.4 AC4

- [x] 9. 全链路可观测引擎 (`src/lib/observability.ts`)
  - [x] 9.1 创建 `src/lib/observability.ts`，定义 `TraceSpan` 和 `TraceFilter` 接口。对应设计文档 §3.5
  - [x] 9.2 实现 `startTrace(agentId, input)` / `addSpan(traceId, span)` / `endTrace(traceId, output)` 核心方法，写入 `ObservabilityTrace` 模型。对应需求 §3.8 AC1
  - [x] 9.3 实现 `queryTraces(filter)` 查询方法，支持按智能体/用户/时间过滤和分页。对应需求 §3.8 AC3
  - [x] 9.4 实现 `getAggregatedMetrics(filter)` 聚合方法，计算 Token 总量、平均耗时、成本汇总。对应需求 §3.8 AC3
  - [x] 9.6 在 `src/app/api/analytics/traces/route.ts` 创建追踪查询 API 端点
  - [x] 9.7 在 `src/components/views/analytics-view.tsx` 中添加「执行链路」Tab，展示 Trace 列表和详情（Token 消耗、耗时）。对应需求 §3.8 AC2/AC4

- [x] 10. 检查点 - 确保向导、仪表盘、可观测引擎功能正常，测试通过后继续

- [x] 11. 对话体验增强
  - [x] 11.1 在 `src/components/chat/message-content.tsx` 的代码块组件中添加「运行」按钮（调用沙箱执行）和「保存到工作空间」按钮。对应需求 §3.5 AC2
  - [x] 11.2 实现消息上下文菜单（右键/长按）：复制、重发、编辑、删除操作。对应需求 §3.5 AC3
  - [x] 11.3 在 `src/components/chat/input-area.tsx` 中添加「终止」按钮，流式进行中时显示，调用 AbortController 中断 SSE。对应需求 §3.5 AC4
  - [x] 11.4 在文件上传组件中增强预览能力：图片缩略图、PDF 内容预览、代码语法高亮。对应需求 §3.5 AC5

- [x] 12. 快捷键与命令面板增强 (`src/components/app/command-palette.tsx`)
  - [x] 12.1 扩展命令面板数据源，新增智能体搜索、对话历史搜索、设置项搜索。对应需求 §3.10 AC2
  - [x] 12.2 实现 `Cmd/Ctrl + /` 快捷键，显示当前页面的快捷键列表浮层。对应需求 §3.10 AC3
  - [x] 12.3 确保对话页面中 `Enter` 发送、`Shift + Enter` 换行的行为正确。对应需求 §3.10 AC4

- [x] 13. 响应式布局优化
  - [x] 13.1 创建 `src/components/app/mobile-nav.tsx`，实现底部导航栏组件（首页、对话、任务、智能体、更多）。对应需求 §3.9 AC1
  - [x] 13.2 在 `src/app/page.tsx` 中根据屏幕宽度（< 768px）切换底部导航栏和侧边栏布局。对应需求 §3.9 AC2
  - [x] 13.3 优化移动端对话页面：全屏输入模式、消息气泡宽度适配。对应需求 §3.9 AC3
  - [x] 13.4 创建移动端任务卡片组件 `src/components/tasks/task-card.tsx`，替换表格布局。对应需求 §3.9 AC4

- [x] 14. 最终检查点 - 运行全量测试 (`npm run test`) 和 lint (`npm run lint`)，确保所有改动不破坏现有功能
  - [x] 14.1 运行 `npm run test`，确保 24 个测试文件全部通过
  - [x] 14.2 运行 `npm run lint`，确保无新增 error 级别问题
  - [x] 14.4 更新 `CHANGELOG.md` 记录本次优化的新增功能
