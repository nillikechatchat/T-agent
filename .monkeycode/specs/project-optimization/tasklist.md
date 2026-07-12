# 需求实施计划: 项目优化

- [x] 1. 低风险清理
  - [x] 1.1 恢复 ESLint 核心规则为 warn 级别
    - 修改 `eslint.config.mjs`，将 `no-unused-vars`、`prefer-const`、`no-debugger`、`react-hooks/exhaustive-deps`、`no-empty`、`no-irregular-whitespace`、`no-case-declarations`、`no-fallthrough`、`no-mixed-spaces-and-tabs`、`no-redeclare`、`no-unreachable`、`no-useless-escape` 改为 `"warn"`
    - 保持 `@typescript-eslint/no-explicit-any`、`@typescript-eslint/no-non-null-assertion`、`@typescript-eslint/ban-ts-comment` 为 `"off"`
    - 保持 `no-console`、`react/no-unescaped-entities`、`react/display-name`、`react-compiler/react-compiler` 为 `"off"`

  - [x] 1.2 精简 models.ts：移除厂商模型数据数组，保留接口与工具函数
    - 保留 `ModelInfo` 接口、`ModelPricingInfo` 接口
    - 保留 `calculateCost`、`getModelPricing`(改为仅查DB)、`getAllModelPricings`(改为仅DB+custom provider)、`formatPricing`、`formatContextWindow`、`BADGE_STYLES`
    - 移除 `ModelProvider` 类型、9 组厂商模型数组(`GLM_MODELS`..`OVERSEAS_MODELS`)、`ALL_MODELS`、`AVAILABLE_MODELS`、`PROVIDERS`、`getModelInfo`、`getModelsByProvider`、USD_TO_CNY 常量
    - 修改 `getModelPricing` 移除 builtin 回退路径，改为仅从 DB 和 custom provider 查询
    - 修改 `getAllModelPricings` 移除 `ALL_MODELS` 遍历，改为仅从 DB ModelPricing + CustomProvider.models 收集
    - 参考 design.md 第 76-116 行的接口和调用方分析

  - [x] 1.3 修改 models.ts 调用方：sidebar.tsx 和 chat-view.tsx
    - `sidebar.tsx` 中将 `AVAILABLE_MODELS` 替换为从 API 获取的动态模型列表（调用 `/api/settings/model-pricing` 或从 CustomProvider 获取）
    - `chat-view.tsx` 中将 `AVAILABLE_MODELS` 替换为从 API 获取的动态模型列表
    - 移除 `model-pricing/initialize` 路由（`src/app/api/settings/model-pricing/initialize/route.ts`），不再需要从硬编码初始化
    - 检查 `analytics/cost/route.ts`、`conversations/messages/route.ts`、`stream/route.ts` 等 6 处 `getModelPricing`/`calculateCost` 调用方，确认接口兼容

  - [x] 1.4 为 models.ts 变更编写单元测试
    - 新增 `tests/models.test.ts`：测试 `calculateCost` 计算正确性（边界值：0 token、大数值）
    - 测试 `formatPricing` 免费模型显示"免费"
    - 测试 `formatContextWindow` 格式化（<1000、>1000、>1000000）
    - 测试 `getModelPricing` DB 回退逻辑（mock db 返回 null/正常值）

  - [x] 1.5 创建 ApiError 类
    - 新增 `src/lib/errors.ts`，导出 `ApiError` 类（statusCode + code + message + details）
    - 与 design.md 第 323-338 行保持一致

  - [x] 1.6 检查 ErrorBoundary 包裹所有页面路由
    - 检查 `src/app/` 下所有 `page.tsx` 和 `layout.tsx`，确保有 `ErrorBoundary` 包裹
    - 已有 `components/error-boundary.tsx`，补充缺失的包裹

- [x] 2. 检查点 -- 确保 Phase 1 所有更改通过 lint 和测试，如有疑问请询问用户

- [x] 3. 测试补充

  - [ ] 3.1 扩展 hermes.test.ts：ReAct 循环与断点续跑
    - Mock `@/lib/llm` 和 `@/lib/runtime` 模块
    - 测试 Hermes 执行主流程 `runHermesAgent` 的状态转换（idle → thinking → acting → observing → responding → done）
    - 测试工具调用解析（`parseToolCall`）正确提取工具名和参数
    - 测试错误重试逻辑（LLM 调用失败后自动重试）
    - 测试 `StreamCheckpoint` 断点续跑（给定 snapshot 恢复上下文）
    - 参考 requirements.md 需求 4.1 和 design.md 第 251 行

  - [ ] 3.2 新增 agent-config.test.ts：配置解析与约束检查
    - Mock `@/lib/db`
    - 测试 `initAgentConfigFiles` 读取和解析配置文件
    - 测试人格规则验证（pi-agent 检测 `isPiAgent`）
    - 测试智能体创建时的配置约束（名称/模型/参数范围校验）
    - 测试智能体更新时配置版本快照 `AgentVersion` 创建
    - 参考 requirements.md 需求 4.2 和 design.md 第 252 行

  - [ ] 3.3 扩展 workspace.test.ts：路径穿越边界用例
    - 测试 `assertPathWithinWorkspace` 对 `..` 路径的拦截
    - 测试 `assertPathWithinWorkspace` 对绝对路径（`/etc/passwd`）的拦截
    - 测试 `assertPathWithinWorkspace` 对符号链接绕过工作区的拦截
    - 测试合法路径（工作区内的相对路径）正常通过
    - 参考 requirements.md 需求 4.3 和 design.md 第 253 行

  - [ ] 3.4 新增 tools.test.ts：ToolGuard 与工具注册表
    - 测试 `executeTool` 对已知工具的正确分发
    - 测试 `ToolGuard` 拦截危险命令模式（如 `rm -rf`）
    - 测试 `ToolGuard` 对 allow 规则的放行
    - 测试 `listBuiltinTools` 返回的工具注册表完整性
    - 参考 requirements.md 需求 4.4 和 design.md 第 254 行

- [x] 4. 检查点 -- 确保全部测试通过（vitest run），如有疑问请询问用户

- [x] 5. 组件拆分

  - [x] 5.1 拆分 chat-view.tsx
    - 从 `chat-view.tsx` 中提取消息列表渲染逻辑到 `components/chat/message-list.tsx`
    - 从 `chat-view.tsx` 中提取输入区域逻辑到 `components/chat/input-area.tsx`
    - 从 `chat-view.tsx` 中提取工具调用面板到 `components/chat/tool-call-panel.tsx`
    - 主组件 `chat-view.tsx` 缩减为 SSE 流控制编排 + 状态初始化
    - 所有子组件 Props 接口明确导出，不引入超过 2 层的 prop drilling
    - 参考 design.md 第 149-163 行

  - [x] 5.2 拆分 settings-view.tsx
    - 创建 `app/settings/layout.tsx` 设置页共享布局
    - 创建 `app/settings/general/page.tsx` 通用设置页
    - 创建 `app/settings/model/page.tsx` 默认模型/参数页
    - 创建 `app/settings/providers/page.tsx` 自定义服务商页
    - 创建 `app/settings/api-keys/page.tsx` API Key 管理页
    - 创建 `app/settings/plugins/page.tsx` 插件管理页
    - 创建 `app/settings/appearance/page.tsx` 外观主题页
    - 主组件 `settings-view.tsx` 缩减为 Tab 导航框架 + 路由分发
    - 参考 design.md 第 135-147 行

  - [x] 5.3 拆分 workflows-view.tsx
    - 创建 `app/workflows/editor/page.tsx` 画布编辑器独立路由
    - 创建 `app/workflows/history/page.tsx` 执行历史独立路由
    - 主组件 `workflows-view.tsx` 缩减为工作流列表 + 创建/删除/搜索 + 路由导航
    - 参考 design.md 第 122-133 行

  - [x] 5.4 拆分 agent-platform-view.tsx
    - 创建 `app/platform/config/page.tsx` 配置面板独立路由
    - 创建 `app/platform/stats/page.tsx` 统计面板独立路由
    - 创建 `app/platform/logs/page.tsx` 日志面板独立路由
    - 主组件 `agent-platform-view.tsx` 缩减为平台总览 + 路由导航
    - 参考 design.md 第 165-174 行

- [x] 6. 检查点 -- 确保组件拆分后功能正常、构建通过，如有疑问请询问用户

- [x] 7. 门禁恢复

  - [x] 7.1 关闭 TypeScript 构建错误忽略
    - 修改 `next.config.mjs` 中 `typescript.ignoreBuildErrors` 为 `false`
    - 运行 `npm run build`，修复所有阻塞构建的 TS 类型错误
    - 在 `src/types/` 下为缺失类型的第三方库创建 `.d.ts` 声明文件
    - 参考 requirements.md 需求 6 和 design.md 第 223-245 行

  - [x] 7.2 开启 React StrictMode
    - 修改 `next.config.mjs` 中 `reactStrictMode` 为 `true`
    - 运行 `npm run dev` 检查控制台，修复因双重渲染导致的副作用问题
    - 如果第三方组件（如 @mdxeditor/editor）在 StrictMode 下有兼容问题，在该组件外层包裹隔离容器并添加注释
    - 参考 requirements.md 需求 7 和 design.md 第 247-245 行

  - [x] 7.3 验证完整的构建 + 测试流水线
    - 运行 `npm run build` 确认构建通过
    - 运行 `npm run test` 确认全部测试通过
    - 运行 `npm run lint` 确认无 error 级别违规

- [x] 8. Prisma 数据模型优化

  - [x] 8.1 新增 AgentTag 关联表并迁移数据
    - 在 `prisma/schema.prisma` 中新增 `AgentTag` model（id, agentId, tag, agent 关系, @@unique([agentId, tag]), @@index([agentId]), @@index([tag])）
    - 从 `Agent` model 中移除 `tags` 字段，添加 `tags AgentTag[]` 关联
    - 生成 migration：`npx prisma migrate dev --name add_agent_tag --create-only`
    - 编写自定义 migration SQL 将现有逗号分隔的 `tags` 值迁移到 `AgentTag` 行
    - 运行 `npx prisma migrate dev` 完成迁移
    - 参考 requirements.md 需求 5 和 design.md 第 263-287 行
