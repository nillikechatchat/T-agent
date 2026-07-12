# 项目优化 -- 技术设计

项目名称: project-optimization
更新: 2026-07-12

## 概述

基于第一性原理和编程之禅思想，对 T-agent v7.8.1 进行系统性优化。优化策略聚焦于"做减法"：移除死代码、精简接口、拆分组件、恢复门禁、补充测试。

### 编程之禅四项原则在本设计的体现

| 原则 | 体现 |
|------|------|
| 简洁为美 | 移除 15 家厂商的模型数据数组（370 行不准确数据），仅保留类型约束 |
| 显式优于隐式 | 恢复 ESLint 规则让代码意图明确；`reactStrictMode` 暴露隐式副作用 |
| 扁平优于嵌套 | 超大组件按页面级拆分为独立路由，降低嵌套深度 |
| 实用战胜纯粹 | 按 6 处实际引用决定 models.ts 保留什么；Prisma 仅优化高频查询字段 |

---

## 架构

### 优化前后对比

```
优化前                                    优化后
──────                                    ──────
src/lib/models.ts (371行)                src/lib/models.ts (~60行)
  ├─ ModelProvider (16种厂商)              ├─ ModelInfo (接口保留)
  ├─ 9组厂商模型数组 (GLM/Qwen/...)         ├─ calculateCost
  ├─ ALL_MODELS (合并数组)                  ├─ getModelPricing (仅DB路径)
  ├─ AVAILABLE_MODELS (过滤数组)            ├─ getAllModelPricings (仅DB+custom)
  ├─ PROVIDERS (厂商元数据)                  └─ 工具函数 (formatPricing/formatContextWindow)
  ├─ getModelInfo/getModelsByProvider
  └─ getModelPricing (DB+builtin回退)

prisma/schema.prisma                      prisma/schema.prisma
  Agent.tags: String (逗号分隔)             + AgentTag 关联表 (新增)
  Agent.capabilities: String 逗号分隔       索引复用 @@index([agentId])
                                            不再修改 capabilities (低频查询)

components/views/                         components/views/
  workflows-view.tsx (2678行)              workflows-view.tsx (~400行)
                                            仅列表/概览
  settings-view.tsx (2445行)               settings-view.tsx (~400行)
                                            仅 Tab 导航框架
  chat-view.tsx (1894行)                   chat-view.tsx (~400行)
                                            仅 SSE 流控制编排
                                          app/workflows/editor/page.tsx (新路由)
                                          app/workflows/history/page.tsx (新路由)
                                          app/settings/*/page.tsx (新路由组)
                                          components/chat/message-list.tsx
                                          components/chat/tool-call-panel.tsx
                                          components/chat/input-area.tsx
                                          components/settings/*/ (子面板组件)

eslint.config.mjs                         eslint.config.mjs
  25+ 规则关闭                              恢复 9 条核心规则为 "warn"
                                           保留 @typescript-eslint/no-explicit-any: off

next.config.mjs                           next.config.mjs
  typescript: { ignoreBuildErrors: true }   typescript: { ignoreBuildErrors: false }
  reactStrictMode: false                    reactStrictMode: true

tests/ (12 文件, ~1048 行)                 tests/ (16+ 文件)
  hermes.test.ts: 仅常量/类型检查             hermes.test.ts: +ReAct循环 +断点续跑
                                            agent-config.test.ts (新增)
                                            workspace.test.ts: +路径穿越边界用例
                                            tools.test.ts (新增)
```

---

## 组件与接口

### 1. models.ts 精简重构

**当前状态**: 371 行，6 处实际引用点。

**引用分析**:

| 导出 | 引用位置 | 引用次数 |
|------|----------|----------|
| `getModelPricing` | analytics/cost, conversations/messages, group-chat/messages, stream routes | 6 |
| `calculateCost` | 同上 | 6 |
| `AVAILABLE_MODELS` | sidebar.tsx, chat-view.tsx, model-pricing/initialize | 3 |
| `ALL_MODELS` | models.ts 内部 (getModelInfo, AVAILABLE_MODELS, getAllModelPricings) | 内部 |
| `formatPricing` | 无外部引用 | 0 |
| `formatContextWindow` | 无外部引用 | 0 |
| `BADGE_STYLES` | 无外部引用 | 0 |
| `getModelInfo` | models.ts 内部 (getModelPricing) | 内部 |
| `getModelsByProvider` | 无外部引用 | 0 |

**重构方案**:

- 保留: `ModelInfo` 接口、`calculateCost`、`getModelPricing`(改为仅DB)、`getAllModelPricings`(改为仅DB+custom)、`formatPricing`、`formatContextWindow`、`BADGE_STYLES`、`ModelPricingInfo`
- 移除: `ModelProvider` 类型, 9 组厂商模型数组, `ALL_MODELS`, `AVAILABLE_MODELS`, `PROVIDERS`, `getModelInfo`, `getModelsByProvider`
- 修改调用方:
  - `sidebar.tsx` 和 `chat-view.tsx` 中 `AVAILABLE_MODELS` 替换为从 CustomProvider + ModelPricing 表动态获取的模型列表
  - `model-pricing/initialize` 路由移除（不再需要从硬编码初始化）

```
┌─────────────────────────────────────────────────────────────────┐
│                     models.ts (精简后 ~60行)                     │
│                                                                  │
│  export interface ModelInfo { ... }          // 类型约束          │
│  export interface ModelPricingInfo { ... }   // 价格信息          │
│                                                                  │
│  export function calculateCost(...)          // 成本计算          │
│  export async function getModelPricing(key)  // DB查询价格        │
│  export async function getAllModelPricings() // 所有模型价格      │
│  export function formatPricing(...)          // 价格格式化        │
│  export function formatContextWindow(...)    // 上下文窗口格式化   │
│  export const BADGE_STYLES                   // badge 样式        │
└─────────────────────────────────────────────────────────────────┘
```

### 2. 组件拆分策略

采用页面级拆分：将独立功能块移入专用路由页面，主视图组件仅保留列表/概览和导航编排。

**workflows-view.tsx (2678行 → 3 个模块)**:

```
components/views/workflows-view.tsx      (~400行)
  └─ 工作流列表 + 创建/删除/搜索 + 路由导航

app/workflows/editor/page.tsx           (新路由)
  └─ 画布编辑器 (react-flow 节点编排)

app/workflows/history/page.tsx          (新路由)
  └─ 执行历史列表 + 详情面板
```

**settings-view.tsx (2445行 → N+1 个模块)**:

```
components/views/settings-view.tsx       (~400行)
  └─ Tab 导航框架 + 路由分发

app/settings/general/page.tsx           (通用设置)
app/settings/model/page.tsx             (默认模型/参数)
app/settings/providers/page.tsx         (自定义服务商)
app/settings/api-keys/page.tsx          (API Key 管理)
app/settings/plugins/page.tsx           (插件管理)
app/settings/appearance/page.tsx        (外观主题)
```

**chat-view.tsx (1894行 → 4 个模块)**:

```
components/views/chat-view.tsx           (~400行)
  └─ SSE 流控制编排 + 状态初始化

components/chat/message-list.tsx         (~300行)
  └─ 消息渲染 (Markdown + thinking + tool_call)

components/chat/input-area.tsx           (~300行)
  └─ 输入框 + 附件 + 快捷操作

components/chat/tool-call-panel.tsx      (~300行)
  └─ 工具调用结果展示
```

**agent-platform-view.tsx (1775行 → 3 个模块)**:

```
components/views/agent-platform-view.tsx (~400行)
  └─ 平台总览 + 路由导航

app/platform/config/page.tsx            (配置面板)
app/platform/stats/page.tsx             (统计面板)
app/platform/logs/page.tsx              (日志面板)
```

### 3. ESLint 规则恢复

渐进式引入，先 warn 再 error：

```javascript
// eslint.config.mjs 修改方案
{
  rules: {
    // === 恢复为 warn 的规则 ===

    // TypeScript
    "@typescript-eslint/no-unused-vars": "warn",     // 允许 _ 前缀
    "@typescript-eslint/prefer-as-const": "warn",

    // React
    "react-hooks/exhaustive-deps": "warn",

    // JavaScript
    "prefer-const": "warn",
    "no-debugger": "warn",
    "no-unused-vars": "warn",                       // 基本检查
    "no-empty": "warn",
    "no-irregular-whitespace": "warn",
    "no-case-declarations": "warn",
    "no-fallthrough": "warn",
    "no-mixed-spaces-and-tabs": "warn",
    "no-redeclare": "warn",
    "no-unreachable": "warn",
    "no-useless-escape": "warn",

    // === 保持关闭的规则 ===
    "@typescript-eslint/no-explicit-any": "off",    // 存量太多
    "@typescript-eslint/no-non-null-assertion": "off",
    "@typescript-eslint/ban-ts-comment": "off",
    "@typescript-eslint/no-unused-disable-directive": "off",
    "react-hooks/purity": "off",
    "react/no-unescaped-entities": "off",
    "react/display-name": "off",
    "react/prop-types": "off",
    "react-compiler/react-compiler": "off",
    "@next/next/no-img-element": "off",
    "@next/next/no-html-link-for-pages": "off",
    "no-console": "off",
  },
}
```

### 4. TypeScript 与 React 门禁恢复

**next.config.mjs 修改**:

```javascript
const nextConfig = {
  output: "standalone",
  typescript: { ignoreBuildErrors: false },  // 改为 false
  reactStrictMode: true,                      // 改为 true
  // ... 其余配置不变
}
```

**执行顺序**:

1. 先修复阻断 `npm run build` 的 TS 类型错误
2. 再开启 `reactStrictMode`，修复双重渲染副作用
3. 验证构建通过

**已知修复点**:
- `@ts-ignore` / `@ts-expect-error` 注释需补充说明或移除
- 第三方库类型缺失在 `src/types/` 创建 `.d.ts` 声明
- StrictMode 下检查 useEffect cleanup 和纯渲染

### 5. 测试补充

| 新增文件 | 覆盖模块 | 测试点 |
|----------|----------|--------|
| `tests/hermes.test.ts` (扩展) | hermes.ts | ReAct 循环状态转换、工具调用解析、错误重试、StreamCheckpoint 断点续跑 |
| `tests/agent-config.test.ts` (新增) | agent-config.ts | 配置文件解析、人格规则验证、智能体 CRUD 约束检查 |
| `tests/workspace.test.ts` (扩展) | workspace.ts | `assertPathWithinWorkspace` 边界用例 (`..`, 符号链接, 绝对路径注入) |
| `tests/tools.test.ts` (新增) | tools.ts | ToolGuard 拦截逻辑、工具注册表完整性 |

**测试策略**:

- 复用现有 `tests/setup.ts` 的 Mock Prisma 机制
- 新增 Mock：`vi.mock('@/lib/runtime')`, `vi.mock('@/lib/llm')`
- 测试不依赖真实 LLM 调用，全部使用 mock
- `vitest run` 在全量测试时 ≤ 30s

### 6. Prisma 数据模型优化

**Agent.tags 改为关联表**:

```prisma
// 新增
model AgentTag {
  id      String @id @default(cuid())
  agentId String
  tag     String
  agent   Agent  @relation(fields: [agentId], references: [id], onDelete: Cascade)

  @@unique([agentId, tag])
  @@index([agentId])
  @@index([tag])
}

// Agent 表移除 tags 字段
model Agent {
  // ... 其他字段不变
  // 移除: tags String @default("")
  tags AgentTag[]  // 关联
}
```

**数据迁移**: 编写 Prisma migration，将现有逗号分隔的 `tags` 值拆分为独立的 `AgentTag` 行。

**不优化的字段** (附原因):

| 字段 | 原因 |
|------|------|
| Agent.capabilities | 低频查询，仅智能体创建/编辑时使用 |
| Memory.tags, Memory.metadata | 已有 @@index([agentId, type]) 和 @@index([agentId, importance])，主要查询路径不依赖 tags |
| Dream.inputMemories, Dream.outputInsights | 仅离线做梦使用，无实时查询需求 |
| WorkflowRun.steps | 历史记录，仅查看详情时反序列化 |

**Setting 表优化**: 不对 key-value 模式做结构变更。当前 Setting 表查询模式为单 key 查找 (`SELECT value FROM Setting WHERE key = ?`)，PRIMARY KEY 索引已覆盖，不需要额外优化。

### 7. 日志与错误处理统一

**现状**: logger.ts 已提供 `createNamedLogger` + `logger.error()` 结构。问题在于部分模块使用不统一。

**方案**: 不引入新依赖，基于现有 logger.ts 规范化。

```
所有 API 路由的错误响应:
  throw new ApiError(404, 'AGENT_NOT_FOUND', '智能体不存在')
  // → middleware 捕获 → { error: { code, message }, statusCode }

所有 lib 层的错误记录:
  logger.error({ err, agentId, context }, '操作失败描述')
  // → 结构化 JSON → 可被 ELK/Loki 采集

前端组件错误:
  <ErrorBoundary fallback={<ErrorFallback />}>
    <Component />
  </ErrorBoundary>
  // → 已在 components/error-boundary.tsx 存在，确保所有页面包裹
```

**新增 `ApiError` 类**:

```typescript
// src/lib/errors.ts (新增)
export class ApiError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
  }
}
```

---

## 数据模型

### models.ts 精简后的类型

```typescript
export interface ModelInfo {
  id: string
  name: string
  providerLabel: string
  description: string
  contextWindow: number
  maxOutput: number
  capabilities: string[]
  temperatureRange: [number, number]
  pricing: { input: number; output: number }
  badge?: 'new' | 'hot' | 'fast' | 'reasoning' | 'vision'
  available: boolean
  notes?: string
}

export interface ModelPricingInfo {
  input: number
  output: number
  currency: string
  source: 'db' | 'builtin'
}

// 工具函数保留
export function calculateCost(...)
export async function getModelPricing(modelKey: string): Promise<ModelPricingInfo | null>
export async function getAllModelPricings(): Promise<Map<string, { input: number; output: number }>>
export function formatPricing(p: { input: number; output: number }): string
export function formatContextWindow(n: number): string

export const BADGE_STYLES: Record<string, { label: string; className: string }>
```

---

## 正确性属性

### 不变量

1. **组件拆分**: 拆分后的组件 Props 接口必须与原组件行为完全兼容，不引入新的 prop drilling 深度超过 2 层
2. **models.ts 重构**: `getModelPricing` 和 `calculateCost` 的返回值语义不变，调用方无需修改
3. **ESLint**: `warn` 级别的规则不阻塞构建，仅提示；`error` 规则仅对新代码生效
4. **测试**: 所有新增测试在 mock 环境下独立可运行，不依赖外部服务

### 约束

1. `models.ts` 重构后，`sidebar.tsx` 和 `chat-view.tsx` 的模型选择器需切换到从 API 获取动态模型列表
2. Prisma migration 必须可逆：提供 `--create-only` 生成的 migration SQL 供审查
3. `reactStrictMode: true` 后如果发现第三方库兼容问题，在该组件外层包裹隔离容器，添加注释说明，不回退全局设置

---

## 错误处理

| 场景 | 处理策略 |
|------|----------|
| models.ts 重构后调用方找不到 AVAILABLE_MODELS | 编译期类型错误，CI 捕获 |
| Prisma migration 失败 | 回滚到 migration SQL，手动修复后重试 |
| reactStrictMode 导致第三方组件报错 | 局部禁用 StrictMode（React.StrictMode 包裹绕过），添加 FIXME 注释 |
| 组件拆分导致路由 404 | 添加 redirect 从旧路由到新路由 |
| ESLint warn 过多 | 通过 `eslint --fix` 自动修复 + 手动处理剩余 |

---

## 测试策略

### 测试分层

```
Layer 1: 单元测试 (vitest)
  ├─ hermes.test.ts (扩展): ReAct 循环 + 断点续跑
  ├─ agent-config.test.ts (新增): 配置解析 + 约束验证
  ├─ workspace.test.ts (扩展): 路径穿越边界
  ├─ tools.test.ts (新增): ToolGuard + 注册表
  └─ models.test.ts (新增): pricing 计算 + DB 回退

Layer 2: 集成测试 (vitest)
  └─ constraint.test.ts (已有): ConstraintEngine 全链路

Layer 3: 构建验证
  └─ npm run build: TypeScript + ESLint 门禁
```

### 执行计划

```
1. 写测试 → npm run test (确认通过)
2. 重构代码 → npm run test (确认不回归)
3. 修复 lint → npm run lint
4. 修复 build → npm run build
```

---

## 实施顺序

按依赖关系和风险从低到高排列：

```
Phase 1: 低风险清理
  1.1 ESLint 规则恢复 (warn 级别)
  1.2 models.ts 精简重构
  1.3 ApiError 类创建 + ErrorBoundary 包裹检查

Phase 2: 测试补充
  2.1 hermes.test.ts 扩展 (ReAct + 断点续跑)
  2.2 agent-config.test.ts (新增)
  2.3 workspace.test.ts 扩展 (路径穿越)
  2.4 tools.test.ts (新增)

Phase 3: 组件拆分
  3.1 chat-view.tsx 拆分
  3.2 settings-view.tsx 拆分
  3.3 workflows-view.tsx 拆分
  3.4 agent-platform-view.tsx 拆分

Phase 4: 门禁恢复
  4.1 TypeScript ignoreBuildErrors → false
  4.2 reactStrictMode → true
  4.3 验证 npm run build && npm run test

Phase 5: Prisma 优化
  5.1 AgentTag 关联表 migration
  5.2 数据迁移脚本 + 验证
```

---

## 引用

[^1]: `/workspace/ARCHITECTURE.md` - 项目架构文档
[^2]: `/workspace/.agent-gates.json` - 开发门禁规则
[^3]: `/workspace/.monkeycode/MEMORY.md` - 用户指令记忆（模型自定义服务商架构）
[^4]: `/workspace/src/lib/models.ts` - 待重构的模型注册表
[^5]: `/workspace/eslint.config.mjs` - ESLint 配置
[^6]: `/workspace/next.config.mjs` - Next.js 配置
[^7]: `/workspace/prisma/schema.prisma` - Prisma 数据模型
