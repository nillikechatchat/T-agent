# T-agent 平台体验优化技术设计

Feature Name: platform-ux-optimization
Updated: 2026-07-24

---

## 1. 描述

本文档定义 T-agent 平台体验优化的技术架构、组件设计和实施方案。优化涵盖四个核心方向：

1. **信息架构重构** — 仪表盘升级、导航优化、响应式布局
2. **对话体验增强** — 执行可视化、人机协作、多模态支持
3. **编排能力升级** — 图状态机工作流、条件分支、并行执行
4. **生态能力建设** — 智能体市场、模板系统、全链路可观测

---

## 2. 架构

### 2.1 整体架构演进

```
┌─────────────────────────────────────────────────────────────────┐
│                        客户端层                                  │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │
│  │ 向导引导  │  │ 增强对话  │  │ 可视化画布│  │ 响应式布局│        │
│  └─────┬────┘  └─────┬────┘  └─────┬────┘  └─────┬────┘        │
│        └─────────────┴─────────────┴─────────────┘              │
│                          │ AG-UI Protocol                       │
└──────────────────────────┼──────────────────────────────────────┘
                           │
┌──────────────────────────┼──────────────────────────────────────┐
│                     Next.js API Routes                           │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐  │
│  │/onboard │ │/collab  │ │/workflows│ │/market │ │/observ  │  │
│  │ ing     │ │ -mode   │ │ /canvas  │ │        │ │ ability │  │
│  └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘  │
│       └───────────┴───────────┴───────────┴───────────┘         │
│                          │                                       │
│  ┌───────────────────────┴───────────────────────────────────┐  │
│  │                    核心库层增强                              │  │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐       │  │
│  │  │ 协作模式引擎 │  │ 图状态机引擎 │  │ 可观测引擎   │       │  │
│  │  │ collab-mode │  │ graph-engine│  │ observ-     │       │  │
│  │  │             │  │             │  │ ability     │       │  │
│  │  └─────────────┘  └─────────────┘  └─────────────┘       │  │
│  └────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 信息架构重构

当前导航结构（13 个一级菜单）存在信息过载问题。优化为 5 个核心区域：

```
优化前（13 个一级菜单）:
┌─────────────────────────────┐
│ 仪表盘 | 智能体 | 对话 | 任务 │
│ 工作流 | 技能市场 | 知识库    │
│ 工作空间 | 记忆 | 数据中心    │
│ 最新动态 | 设置 | 用户管理    │
└─────────────────────────────┘

优化后（5 个功能区 + 上下文面板）:
┌─────────────────────────────────────────────┐
│  🏠 首要区: 仪表盘                           │
│  💬 交互区: 对话 | 任务 | 工作流              │
│  🤖 管理区: 智能体 | 技能市场 | 知识库        │
│  🔬 分析区: 数据中心 | 记忆 | 工作空间        │
│  ⚙️ 系统区: 设置 | 用户管理                   │
│                                              │
│  📌 上下文面板: 智能体详情 / 快捷操作         │
└─────────────────────────────────────────────┘
```

### 2.3 对话执行可视化架构

```
┌─────────────────────────────────────────────┐
│                消息流 (SSE)                   │
├─────────────────────────────────────────────┤
│                                              │
│  ┌─────────────────────────────────────┐    │
│  │ 阶段指示器: 思考 → 工具调用 → 生成   │    │
│  └─────────────────────────────────────┘    │
│                      │                       │
│  ┌───────────────────┼───────────────────┐  │
│  │                   ▼                   │  │
│  │  ┌─────────────────────────────────┐ │  │
│  │  │      思考链面板 (可折叠)         │ │  │
│  │  │  · 推理过程                     │ │  │
│  │  │  · 决策依据                     │ │  │
│  │  └─────────────────────────────────┘ │  │
│  │                   │                   │  │
│  │  ┌─────────────────────────────────┐ │  │
│  │  │      工具调用面板                │ │  │
│  │  │  · 工具名称 + 图标              │ │  │
│  │  │  · 输入参数 (JSON 折叠)         │ │  │
│  │  │  · 执行状态 (进行中/成功/失败)  │ │  │
│  │  │  · 输出结果                     │ │  │
│  │  │  · [重试] [查看详情]            │ │  │
│  │  └─────────────────────────────────┘ │  │
│  │                   │                   │  │
│  │  ┌─────────────────────────────────┐ │  │
│  │  │      进度条 (多步骤任务)         │ │  │
│  │  │  Step 1 ✓ → Step 2 ● → Step 3 ○│ │  │
│  │  └─────────────────────────────────┘ │  │
│  └───────────────────────────────────────┘  │
│                      │                       │
│  ┌───────────────────────────────────────┐  │
│  │          人机协作确认弹窗              │  │
│  │  "Agent 请求执行: rm -rf /tmp/cache"  │  │
│  │  [允许] [拒绝] [允许全部同类操作]      │  │
│  └───────────────────────────────────────┘  │
└─────────────────────────────────────────────┘
```

---

## 3. 组件与接口

### 3.1 引导组件 (`OnboardingWizard`)

**位置**: `src/components/app/onboarding-wizard.tsx`

```
接口:
- 步骤 1: 欢迎 + 平台概览
- 步骤 2: 选择智能体模板（预设 3 个推荐）
- 步骤 3: 配置模型（检测已有 API Key 或引导配置）
- 步骤 4: 完成 + 自动发起首次对话

状态管理:
- 使用 localStorage 记录 onboarding 完成状态
- 通过 Zustand store 管理向导步骤
```

### 3.2 执行可视化组件 (`ExecutionTimeline`)

**位置**: `src/components/chat/execution-timeline.tsx`

```
接口:
- props: { steps: ExecutionStep[], onRetry: (stepId) => void }
- ExecutionStep: {
    id: string
    type: 'thinking' | 'tool_call' | 'response' | 'error'
    status: 'pending' | 'running' | 'completed' | 'failed'
    content: string
    toolName?: string
    toolArgs?: Record<string, unknown>
    toolResult?: unknown
    duration?: number
    tokenCount?: number
  }

渲染逻辑:
- thinking: 紫色折叠面板，显示推理过程
- tool_call: 蓝色卡片，显示工具名/参数/结果
- response: 标准消息气泡
- error: 红色警告卡片，含重试按钮
```

### 3.3 协作模式引擎 (`CollabModeEngine`)

**位置**: `src/lib/collab-mode.ts`

```
类型定义:
type CollabMode = 'confirm_each' | 'on_exception' | 'post_audit'

接口:
- getCollabMode(agentId): CollabMode
- setCollabMode(agentId, mode): void
- shouldConfirm(agentId, action: AgentAction): boolean
- confirmAction(actionId): void
- rejectAction(actionId): void

工作流:
1. Agent 发起工具调用
2. shouldConfirm() 检查当前模式和操作风险
3. 如果需要确认 → 暂停执行，发送确认请求到前端
4. 用户确认/拒绝 → 继续/取消操作
5. 超时未响应 → 自动取消 + 通知
```

### 3.4 图状态机引擎 (`GraphEngine`)

**位置**: `src/lib/graph-engine.ts`

```
类型定义:
interface WorkflowNode {
  id: string
  type: 'agent' | 'condition' | 'parallel' | 'merge' | 'human_approval'
  config: Record<string, unknown>
  position: { x: number; y: number }
}

interface WorkflowEdge {
  id: string
  source: string
  target: string
  condition?: string  // 条件表达式
}

接口:
- executeWorkflow(graph: WorkflowGraph): AsyncGenerator<ExecutionEvent>
- pauseWorkflow(workflowId): void
- resumeWorkflow(workflowId, decisions: Decision[]): void
- retryFromNode(workflowId, nodeId): void

执行模型:
- 拓扑排序确定执行顺序
- 条件节点: eval(condition) 决定分支
- 并行节点: Promise.all 并发执行
- 人工审批节点: 暂停等待用户决策
```

### 3.5 可观测引擎 (`ObservabilityEngine`)

**位置**: `src/lib/observability.ts`

```
数据模型:
interface TraceSpan {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  startTime: number
  endTime?: number
  attributes: {
    'agent.id': string
    'agent.name': string
    'llm.model': string
    'llm.tokens.input': number
    'llm.tokens.output': number
    'tool.name'?: string
    'tool.duration'?: number
    'error.message'?: string
  }
}

接口:
- startTrace(agentId, input): TraceSpan
- addSpan(traceId, span): void
- endTrace(traceId, output): void
- queryTraces(filter: TraceFilter): PaginatedResult<Trace>
- getAggregatedMetrics(filter: MetricFilter): Metrics
```

---

## 4. 数据模型

### 4.1 新增 Prisma 模型

```prisma
// 用户偏好设置
model UserPreference {
  id        String   @id @default(cuid())
  userId    String
  key       String   // e.g., 'dashboard.layout', 'collab.defaultMode'
  value     String   // JSON string
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@unique([userId, key])
  @@index([userId])
}

// 执行追踪
model ExecutionTrace {
  id          String   @id @default(cuid())
  traceId     String   @unique
  agentId     String
  userId      String   @default("")
  input       String   // 用户输入
  output      String   @default("") // 最终输出
  totalTokens Int      @default(0)
  totalCost   Float    @default(0)
  duration    Int      @default(0) // ms
  status      String   @default("running") // running, completed, failed
  spans       String   @default("[]") // JSON: TraceSpan[]
  createdAt   DateTime @default(now())
  agent       Agent    @relation(fields: [agentId], references: [id], onDelete: Cascade)
  @@index([agentId, createdAt])
  @@index([userId, createdAt])
  @@index([traceId])
}

// 智能体市场模板
model MarketTemplate {
  id          String   @id @default(cuid())
  name        String
  description String
  category    String   // productivity, coding, research, creative, business
  author      String
  version     String   @default("1.0.0")
  icon        String   @default("")
  config      String   // JSON: Agent 配置模板
  skills      String   @default("[]") // JSON: 依赖的技能列表
  tools       String   @default("[]") // JSON: 依赖的工具列表
  downloads   Int      @default(0)
  rating      Float    @default(0)
  ratingCount Int      @default(0)
  featured    Boolean  @default(false)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  @@index([category])
  @@index([featured, downloads])
}

// 协作模式配置
model CollabModeConfig {
  id        String   @id @default(cuid())
  agentId   String   @unique
  mode      String   @default("on_exception") // confirm_each, on_exception, post_audit
  rules     String   @default("[]") // JSON: 风险规则列表
  timeout   Int      @default(300) // 确认超时秒数
  agent     Agent    @relation(fields: [agentId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
```

### 4.2 新增 Store 状态

```typescript
// 扩展 Zustand store
interface ExtendedAppState {
  // 向导状态
  onboardingCompleted: boolean
  setOnboardingCompleted: (v: boolean) => void
  onboardingStep: number
  setOnboardingStep: (s: number) => void

  // 协作模式
  collabMode: CollabMode
  setCollabMode: (m: CollabMode) => void
  pendingConfirmations: PendingConfirmation[]
  addConfirmation: (c: PendingConfirmation) => void
  resolveConfirmation: (id: string, approved: boolean) => void

  // 可观测
  activeTraceId: string | null
  setActiveTraceId: (id: string | null) => void
}
```

---

## 5. 正确性属性

### 5.1 协作模式不变量

- WHEN 协作模式为 `confirm_each`，所有非只读工具调用 SHALL 经过用户确认
- WHEN 确认超时，系统 SHALL 自动拒绝操作并记录审计日志
- IF Agent 在确认等待期间被终止，所有待确认操作 SHALL 标记为取消

### 5.2 工作流执行不变量

- 工作流执行 SHALL 按拓扑序进行，无环检测保证终止性
- 并行分支 SHALL 独立执行，合并节点等待所有分支完成
- 工作流失败 SHALL 支持从任意成功节点恢复，不重复已完成步骤

### 5.3 可观测数据不变量

- 每次 Agent 交互 SHALL 生成唯一 traceId
- Token 消耗 SHALL 在每个 span 中累加，与总消耗一致
- 成本计算 SHALL 基于实际 Token 数量，误差 < 1%

---

## 6. 错误处理

| 场景 | 处理策略 |
|------|---------|
| 向导加载失败 | 显示跳过按钮，允许直接进入平台 |
| 工具调用确认超时 | 自动拒绝 + toast 通知 + 审计日志 |
| 工作流执行失败 | 显示失败节点 + 错误详情 + 重试按钮 |
| 追踪数据写入失败 | 异步重试 (3 次)，不影响主流程 |
| 模板安装失败 | 回滚已安装的技能 + 显示错误原因 |
| SSE 连接断开 | 自动重连 (指数退避) + 离线提示 |

---

## 7. 测试策略

### 7.1 单元测试

- 协作模式引擎: 模式切换、确认触发、超时处理
- 图状态机引擎: 拓扑排序、条件评估、并行执行
- 可观测引擎: Span 创建、聚合计算、查询过滤

### 7.2 集成测试

- 引导向导完整流程
- 对话执行可视化完整链路
- 工作流画布创建 → 执行 → 重试

### 7.3 E2E 测试

- 新用户从注册到首次对话的完整旅程
- 多 Agent 工作流编排与执行
- 协作模式下的工具调用确认流程

---

## 8. 实施优先级

### Phase 1: 核心体验提升 (2-3 周)

| 任务 | 复杂度 | 价值 |
|------|--------|------|
| 引导式首次使用 | 低 | 高 |
| 执行过程可视化 | 中 | 高 |
| 人机协作模式 | 中 | 高 |
| 仪表盘信息架构升级 | 中 | 中 |

### Phase 2: 编排与生态 (3-4 周)

| 任务 | 复杂度 | 价值 |
|------|--------|------|
| 图状态机工作流 | 高 | 高 |
| 智能体市场 | 中 | 中 |
| 全链路可观测 | 高 | 高 |

### Phase 3: 体验打磨 (2 周)

| 任务 | 复杂度 | 价值 |
|------|--------|------|
| 响应式布局优化 | 中 | 中 |
| 快捷键增强 | 低 | 中 |
| 可访问性改进 | 中 | 中 |

---

## 9. 参考资料

[^1]: (Website) - [AI Agent Adoption Report 2026](https://segmentfault.com/a/1190000047916363)
[^2]: (Website) - [MCP 协议规范 2026](https://modelcontextprotocol.io/)
[^3]: (Website) - [A2A 协议规范](https://github.com/google/A2A)
[^4]: (Website) - [AG-UI Protocol](https://ag-ui.com/)
[^5]: (Website) - [LangGraph 文档](https://langchain-ai.github.io/langgraph/)
[^6]: (Website) - [Dify 开源 LLMOps](https://dify.ai/)
[^7]: (ARCHITECTURE.md) - T-agent 系统架构文档
[^8]: (analysis.md#L1-L250) - T-agent 技术改造方案
