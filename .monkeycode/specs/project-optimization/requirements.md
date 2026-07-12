# 需求文档: 项目优化

## 概述

基于第一性原理和编程之禅思想，对 T-agent 项目进行系统性优化。聚焦于移除死代码、简化组件结构、恢复代码质量门禁、补充测试覆盖、优化数据模型。优化遵循"简洁、直接、自然、实用"四项原则。

## 术语表

- **死代码**: 在当前架构下不再被引用或执行的代码模块
- **超大组件**: 单文件超过 1000 行的 React 组件
- **JSON 字符串字段**: Prisma Schema 中将结构化数据存储为 JSON 字符串而非关联表/枚举的字段
- **编程之禅**: 代码简洁、职责单一、可读性至上、实用优于纯粹

## 需求

### 需求 1: 移除死代码与架构不一致的模块

**用户故事**: AS 开发者, I want 移除项目中不再使用的代码模块, so that 代码库精简、维护成本降低、新人理解成本减少。

#### 验收标准

1. WHEN 执行全局引用检查, THE 系统 SHALL 确认 `src/lib/models.ts` 中 15 家厂商的 `ModelInfo[]` 注册表和 `ModelProvider` 联合类型不再被运行时逻辑依赖。
2. WHEN `models.ts` 被标记为死代码, THE 系统 SHALL 保留 `ModelInfo` 接口定义（作为自定义服务商 models JSON 的类型约束），移除具体模型数据数组和 `ModelProvider` 类型。
3. WHEN 检查 `llm.ts` 中的 `getProviderByModel()` 函数, THE 系统 SHALL 确认该函数对任意模型输入均返回 `'custom'`，与 MEMORY.md 记录的"统一走自定义服务商"一致。
4. WHEN 检查 `src/lib/` 目录, THE 系统 SHALL 识别并移除其他未被 import 或仅被自身测试引用的模块。
5. IF 某个模块仅被已移除的死代码引用, THE 系统 SHALL 一并移除或归档该模块。

---

### 需求 2: 拆分超大视图组件

**用户故事**: AS 开发者, I want 将超过 1000 行的视图组件拆分为独立子模块, so that 每个文件职责单一、易于测试和维护。

#### 验收标准

1. WHEN 重构 `workflows-view.tsx` (2678行), THE 系统 SHALL 将工作流编辑器、执行历史面板、节点配置面板拆分为独立文件，主文件不超过 500 行。
2. WHEN 重构 `settings-view.tsx` (2445行), THE 系统 SHALL 将通用设置、模型配置、服务商管理、API Key 管理、插件管理等区域拆分为独立子组件。
3. WHEN 重构 `chat-view.tsx` (1894行), THE 系统 SHALL 将消息列表渲染、输入区域、工具调用面板、流式状态管理拆分为独立模块。
4. WHEN 重构 `agent-platform-view.tsx` (1775行), THE 系统 SHALL 将配置面板、统计面板、日志面板拆分为独立子组件。
5. WHEN 任意视图组件超过 800 行, THE 系统 SHALL 触发拆分审查。
6. WHILE 拆分组件, THE 系统 SHALL 保持现有功能不变，所有 Props 接口明确导出。

---

### 需求 3: 恢复 ESLint 代码质量门禁

**用户故事**: AS 开发者, I want ESLint 重新启用基本的代码质量规则, so that 常见错误在开发阶段被自动捕获。

#### 验收标准

1. WHEN 配置 ESLint, THE 系统 SHALL 启用 `no-unused-vars`（允许 `_` 前缀忽略）、`prefer-const`、`no-debugger` 规则。
2. WHEN 配置 ESLint, THE 系统 SHALL 启用 `react-hooks/exhaustive-deps` 规则。
3. WHEN 运行 `npm run lint`, THE 系统 SHALL 对现有代码仅报告 warning（非 error），通过 `.eslintrc` 的 `warn` 级别渐进式引入。
4. WHEN 提交新代码, THE 系统 SHALL 对新引入的 lint 违规报告 error。
5. IF 现有代码中存在大量 `@typescript-eslint/no-explicit-any`, THE 系统 SHALL 保持该规则关闭，通过后续需求逐步消除 `any` 类型。

---

### 需求 4: 补充核心模块单元测试

**用户故事**: AS 开发者, I want 核心引擎模块有充分的单元测试覆盖, so that 重构和功能迭代时能及时发现回归问题。

#### 验收标准

1. WHEN 编写 `hermes.ts` 测试, THE 系统 SHALL 覆盖 ReAct 循环状态转换、工具调用解析、错误重试、StreamCheckpoint 断点续跑场景。
2. WHEN 编写 `agent-config.ts` 测试, THE 系统 SHALL 覆盖配置文件解析、人格规则验证、智能体创建/更新/删除的约束检查。
3. WHEN 编写 `workspace.ts` 测试, THE 系统 SHALL 覆盖路径穿越防护 `assertPathWithinWorkspace` 的边界用例（`..`、符号链接、绝对路径注入）。
4. WHEN 编写 `tools.ts` 测试, THE 系统 SHALL 覆盖 ToolGuard 拦截逻辑和工具注册表完整性。
5. WHEN 运行 `npm run test`, THE 系统 SHALL 保持 100% 测试通过率（121→121+ 新增测试）。
6. WHILE 测试执行, THE 系统 SHALL 在 30 秒内完成全部测试。

---

### 需求 5: 优化 Prisma 数据模型

**用户故事**: AS 开发者, I want 将 Prisma 中的 JSON 字符串字段优化为结构化存储, so that 数据库查询可以利用索引、提升查询效率。

#### 验收标准

1. WHEN 分析 Agent 表的 `tags` 字段（逗号分隔字符串）, THE 系统 SHALL 评估改为独立 `AgentTag` 关联表的可行性，并实现迁移。
2. WHEN 分析 Setting 表的 `key-value` 模式, THE 系统 SHALL 识别高频查询字段（如 `defaultModel`、`presencePenalty`），添加对应的索引列。
3. WHEN 分析 Memory 和 Dream 表的 JSON 字段, THE 系统 SHALL 评估是否需要将 `tags`、`metadata` 等字段结构化。
4. IF 字段已有 JSON 索引或查询场景不需要索引, THE 系统 SHALL 保持现状并添加注释说明原因。
5. WHILE 执行数据迁移, THE 系统 SHALL 确保所有现有数据无损转换为新结构。

---

### 需求 6: 修复 TypeScript 构建时类型检查

**用户故事**: AS 开发者, I want TypeScript 构建时类型检查被启用, so that 类型错误在 CI/CD 阶段被自动发现。

#### 验收标准

1. WHEN `next.config.mjs` 中 `typescript.ignoreBuildErrors` 当前值为 `true`, THE 系统 SHALL 改为 `false`。
2. WHEN 运行 `npm run build`, THE 系统 SHALL 修复所有阻塞构建的 TypeScript 类型错误。
3. WHEN 修改类型定义, THE 系统 SHALL 确保所有 `@ts-ignore`、`@ts-expect-error` 注释有明确的解释说明。
4. IF 第三方库类型定义缺失, THE 系统 SHALL 在 `src/types/` 下创建 `.d.ts` 声明文件补充。

---

### 需求 7: 启用 React StrictMode

**用户故事**: AS 开发者, I want React StrictMode 被启用, so that 在开发阶段发现副作用、不纯渲染等潜在问题。

#### 验收标准

1. WHEN `next.config.mjs` 中 `reactStrictMode` 当前值为 `false`, THE 系统 SHALL 改为 `true`。
2. WHEN 开启 StrictMode 后, THE 系统 SHALL 修复所有因双重渲染导致的副作用问题（如重复 API 调用、状态不一致）。
3. WHEN 开发环境中组件挂载, THE 系统 SHALL 在控制台不产生因 StrictMode 导致的红色错误。
4. IF 第三方组件库（如 @mdxeditor/editor）在 StrictMode 下有兼容问题, THE 系统 SHALL 在该组件外层包裹隔离容器并添加注释说明。

---

### 需求 8: 统一日志与错误处理模式

**用户故事**: AS 开发者, I want 项目中错误处理和日志记录使用统一模式, so that 排查问题时能快速定位根因。

#### 验收标准

1. WHEN 检查 `src/lib/` 中的错误处理, THE 系统 SHALL 确保所有 try-catch 块使用 `logger.error()` 记录结构化日志（含 `error.message`、`stack`、上下文）。
2. WHEN API 路由返回错误, THE 系统 SHALL 使用统一的 `ApiError` 类，包含 `statusCode`、`code`、`message` 字段。
3. WHEN 前端组件捕获错误, THE 系统 SHALL 使用统一的 `ErrorBoundary` 组件包裹，提供降级 UI。
4. WHILE 日志记录, THE 系统 SHALL 不对日志消息使用模板字符串拼接变量（使用结构化字段代替）。
