# T-agent 系统架构

## 概述

T-agent 是一个全栈 AI 智能体管理平台，基于 Next.js 16 App Router 构建，提供多智能体对话、工作流编排、记忆治理、知识库、MCP 协议集成、Matrix 联邦群聊等核心能力。平台采用单体架构，前端通过 Zustand 实现 SPA 单页应用，后端通过 Hermes 运行时统一编排 LLM 调用，配合约束引擎（Constraint Engine）和 Hook 系统实现物理级行为约束。

系统内置 9 个默认智能体模板（Atlas、Scholar、Forge、Insight、Muse、Nexus、Hermes、Pi、AI捕手），支持自定义 LLM 服务商（OpenAI 兼容 API）、工具系统（读写文件/Shell/网页抓取/记忆检索 8 个内置工具）、MCP 模型上下文协议（预置 19 个服务器模板）、Matrix 去中心化群聊协议集成，以及子智能体委派、任务循环、Dream 梦境机制等高级功能。

**核心能力**:
- 多智能体协作：单聊、群聊、@提及链式触发、工作流拓扑编排
- 记忆治理：短期/长期/情景/语义/偏好五类记忆，Jaccard 去重与时间衰减
- 安全性：物理约束引擎（9 大检测器）+ ToolGuard 工具安全规则 + 19 种危险命令拦截
- 自我进化：Pi-Agent 人格进化引擎、对话评分、硬度自适应优化
- 联邦通信：Matrix 协议集成，支持跨平台智能体联邦式群聊

## 技术栈

**语言与运行时**
- TypeScript 5.x (strict 模式)
- Node.js 18+
- SQLite (via Prisma ORM)

**框架**
- Next.js 16.1.1 (App Router, standalone output, --webpack 构建)
- React 19.0.0
- Tailwind CSS 4.x
- shadcn/ui (Radix UI 无障碍组件库)

**数据存储**
- SQLite (Prisma 6.11.1 ORM, 27 个数据模型)
- 文件系统 (Agent 独立工作空间, 所有权与路径边界防护)

**基础设施**
- Docker (单容器部署)
- CI/CD: GitHub Actions
- 反向代理: Vite/Next.js 开发代理

**核心依赖**
- 状态管理: Zustand 5.x
- 数据查询: TanStack React Query 5.x
- 表单验证: Zod 4.x + React Hook Form 7.x
- 数据可视化: Recharts 2.x
- 编辑器: Monaco Editor + MDX Editor
- 拖拽: @dnd-kit 6.x
- 认证: next-auth 4.x + bcryptjs + OTP (TOTP)
- 国际化: next-intl 4.x
- 实时通信: SSE (Server-Sent Events)
- 外部协议: Matrix bot-sdk (mini-services/matrix-bridge)

**测试**
- Vitest 4.x (169 测试)
- Node 环境 (非 jsdom)
- 全量数据库 mock

## 项目结构

```
/
├── src/                          # 主应用源码
│   ├── app/                      # Next.js App Router 页面与 API
│   │   ├── api/                  # API 路由处理器 (108 个端点)
│   │   │   ├── agents/           # 智能体 CRUD / 统计 / 版本 / 记忆 / 梦境
│   │   │   ├── auth/             # 认证: 登录 / OTP / CSRF / 密码修改
│   │   │   ├── chat/             # 聊天工具 / 文件上传
│   │   │   ├── conversations/    # 对话 / 流式消息
│   │   │   ├── group-chat/       # 群聊 / 链式 @ 触发
│   │   │   ├── mcp/              # MCP 服务器 / 工具 / 连接
│   │   │   ├── workflows/        # 工作流 CRUD / 执行 / 历史
│   │   │   ├── tasks/            # 任务 / 调度 / 手动触发
│   │   │   ├── knowledge/        # 知识库 CRUD
│   │   │   ├── skills/           # 技能市场 / 初始化
│   │   │   ├── matrix/           # Matrix 协议集成
│   │   │   ├── settings/         # 系统设置 / 服务商 / 模型定价
│   │   │   ├── providers/        # 自定义 LLM 服务商
│   │   │   ├── tool-guard/       # 工具安全规则
│   │   │   ├── workspace/        # Agent 文件空间
│   │   │   ├── notifications/    # 通知 / SSE 流
│   │   │   ├── analytics/        # 数据分析 / 成本
│   │   │   ├── system/           # 系统更新 / 版本
│   │   │   └── ...
│   │   ├── login/                # 登录页面 (独立路由)
│   │   ├── platform/             # 平台管理面板
│   │   ├── workflows/            # 工作流编辑器 / 历史
│   │   ├── settings/             # 设置面板 (6 个子页面)
│   │   └── layout.tsx            # 根布局 (主题 / Chunk 错误处理 / Toast)
│   ├── components/               # React 组件
│   │   ├── ui/                   # shadcn/ui 基础组件 (32 个)
│   │   ├── app/                  # 应用壳层 (侧边栏/顶栏/页脚/命令面板/通知)
│   │   ├── chat/                 # 聊天引擎 (消息/输入/@提及/工具面板/Markdown 渲染)
│   │   ├── views/                # 功能视图 (18 个)
│   │   └── settings/             # 设置子组件
│   ├── lib/                      # 核心业务逻辑 (49 个文件)
│   │   ├── hermes.ts             # Hermes 运行时核心
│   │   ├── llm.ts                # LLM 统一调用层
│   │   ├── runtime.ts            # 运行时适配器 (7 种 CLI 运行时)
│   │   ├── local-runtime.ts      # 本地运行时 (记忆/梦境)
│   │   ├── constraint/           # 物理约束引擎
│   │   ├── tools.ts              # 内置工具系统
│   │   ├── knowledge.ts          # 知识库
│   │   ├── pi-evolution.ts       # 人格进化引擎
│   │   ├── scheduler.ts          # 定时任务调度器
│   │   ├── workflow-engine.ts    # 工作流引擎
│   │   ├── agent-config.ts       # 智能体配置管理
│   │   ├── security.ts           # 安全边界 (19 种危险命令拦截)
│   │   ├── tool-guard.ts         # 工具安全规则引擎
│   │   ├── agent-hooks.ts        # Hook 拦截器
│   │   ├── trace-context.ts      # W3C Trace Context 服务端上下文
│   │   ├── workspace.ts          # Agent 独立文件系统
│   │   └── ...
│   ├── hooks/                    # React Hooks
│   ├── proxy.ts                  # Next.js 中间件 (认证/CSRF/安全头)
│   └── store.ts                  # Zustand 全局状态
├── prisma/
│   └── schema.prisma             # 数据库模型定义 (27 个模型)
├── tests/                        # 测试 (16 个文件, Vitest)
├── scripts/                      # 工具脚本
├── mini-services/
│   └── matrix-bridge/            # Matrix 桥接微服务 (Express.js)
├── docs/                         # 外部文档 (MCP/SKILLS/WIZARD)
└── .monkeycode/                  # 平台元数据
    ├── docs/                     # 项目文档 (本文档)
    └── MEMORY.md                 # 开发者指令记忆
```

**入口点**
- `src/app/page.tsx` - 应用 SPA 入口，通过 Zustand view 状态切换 13 个视图
- `src/app/layout.tsx` - 根布局，应用 Chrome + 主题 + Chunk 错误处理
- `src/lib/hermes.ts:hermesChatStream()` - 核心流式对话入口
- `src/lib/llm.ts:streamChatCompletion()` - LLM 流式调用统一入口
- `src/lib/runtime.ts:executeWithRuntime()` - CLI 运行时适配器入口

## 系统架构图

```mermaid
flowchart TB
    subgraph Frontend["前端 (React 19 / Next.js 16)"]
        SPA["SPA 入口 (page.tsx)"]
        Views["13 个视图组件"]
        Chat["聊天引擎 (SSE 流式)"]
        Store["Zustand 状态管理"]
    end

    subgraph API["API 层 (108 个端点)"]
        Auth["认证 (Session / OTP / CSRF)"]
        Agent["智能体管理 CRUD"]
        Conv["对话 / 流式消息"]
        Group["群聊 / @链式触发"]
        WF["工作流编排"]
        Task["任务调度"]
        WS["工作空间文件系统"]
    end

    subgraph Core["核心引擎 (src/lib/)"]
        Hermes["Hermes 运行时"]
        LLM["LLM 统一调用层"]
        Constraint["约束引擎 (FSM + Hook + 9 检测器)"]
        Tools["内置工具系统 (8 工具)"]
        Memory["记忆治理 (5 类记忆)"]
        Knowledge["知识库 (RAG)"]
        Runtime["CLI 运行时适配器"]
    end

    subgraph Data["数据与外部"]
        DB["SQLite (Prisma ORM)"]
        FS["文件系统 (Agent 工作空间)"]
        Matrix["Matrix 协议桥接"]
        MCP["MCP 服务器"]
        ExtLLM["外部 LLM API"]
    end

    SPA --> Auth
    SPA --> Agent
    SPA --> Conv
    Auth --> Core
    Agent --> Core
    Conv --> Hermes
    Group --> Hermes
    Hermes --> LLM
    Hermes --> Constraint
    Hermes --> Tools
    Hermes --> Memory
    Hermes --> Knowledge
    Hermes --> Runtime
    LLM --> ExtLLM
    Tools --> FS
    Tools --> Constraint
    Memory --> DB
    Knowledge --> DB
    Runtime --> DB
    Matrix --> Group
    MCP --> Tools
```

## 子系统

### Hermes 运行时
**目的**: 底座 LLM 调用编排，统一管理所有对话的流式处理、工具调用、约束检查和后处理。
**位置**: `src/lib/hermes.ts`
**关键文件**: `hermes.ts`, `llm.ts`, `runtime.ts`, `memory-context.ts`
**依赖**: llm.ts, tools.ts, local-runtime.ts, workflow-engine.ts, knowledge.ts, constraint/index.ts, workspace.ts, skills.ts, agent-hooks.ts, pi-evolution.ts
**被依赖**: conversations API, group-chat API, tasks API, scheduler.ts, chat API

### 约束引擎 (Constraint Engine)
**目的**: 物理级行为约束，将 FSM 状态机、Hook 拦截器和 9 大行为检测器集成为统一的安全运行时，替代提示词自律。
**位置**: `src/lib/constraint/`
**关键文件**: `constraint/index.ts`, `constraint/fsm.ts`, `constraint/hooks.ts`, `constraint/detectors.ts`
**依赖**: db.ts
**被依赖**: hermes.ts

### 本地运行时 (Local Runtime)
**目的**: 记忆治理与梦境机制，管理智能体的短期/长期/情景/语义/偏好五类记忆，支持 Jaccard 去重、时间衰减、LLM 驱动记忆提取和 4 种梦境类型。
**位置**: `src/lib/local-runtime.ts`
**关键文件**: `local-runtime.ts`
**依赖**: db.ts, llm.ts, constants.ts
**被依赖**: hermes.ts

### LLM 统一调用层
**目的**: 屏蔽不同 LLM 厂商差异，统一提供流式/非流式调用接口，支持自定义 OpenAI 兼容服务商。
**位置**: `src/lib/llm.ts`
**关键文件**: `llm.ts`, `models.ts`
**依赖**: db.ts, crypto.ts, constants.ts
**被依赖**: hermes.ts, local-runtime.ts, pi-evolution.ts, agent-config.ts, workflow-engine.ts

### 工作流引擎
**目的**: 多智能体协作编排，通过拓扑排序执行链式节点调用，支持条件分支和数据传递。
**位置**: `src/lib/workflow-engine.ts`
**关键文件**: `workflow-engine.ts`
**依赖**: db.ts, llm.ts
**被依赖**: hermes.ts

### 人格进化引擎 (Pi Evolution)
**目的**: 智能体自我优化，通过对话评分和硬度分级（追加/更新/重构）自动改进人格文件和规则文件；进化记录使用评测候选、冻结评测集、受限候选配置、约束门禁和人工审批发布形成可审计闭环。
**位置**: `src/lib/pi-evolution.ts`
**关键文件**: `pi-evolution.ts`, `agent-config.ts`, `evolution/`
**依赖**: db.ts, llm.ts, agent-config.ts
**被依赖**: hermes.ts

### Harness 自进化引擎
**目的**: 多维度自进化平台，从执行轨迹中自动提炼 Skill、优化分层记忆和微调 Prompt，支持验证门禁、回归检测和元技能参数化。
**位置**: `src/lib/harness-evolution/`
**关键文件**: `trace-service.ts`, `skill-evolution.ts`, `memory-manager.ts`, `prompt-optimizer.ts`, `meta-skill.ts`, `types.ts`
**依赖**: db.ts, agent-config.ts, workspace.ts, constraint/
**被依赖**: hermes.ts, notifications API

### 协议栈与多模型路由
**目的**: 标准化协议栈（A2A Agent Card、MCP 升级）和多模型路由引擎，支持 BYOK 多厂商管理、按任务类型自动路由和成本追踪。
**位置**: `src/lib/protocol-stack/`
**关键文件**: `types.ts`, `provider-registry.ts`, `route-engine.ts`, `cost-tracker.ts`, `agent-card.ts`, `audit-log.ts`
**依赖**: db.ts, llm.ts
**被依赖**: hermes.ts, API 路由

### 安全边界
**目的**: 工具调用的安全防线，包括 Shell 命令安全检查（19 种危险模式）、SSRF 内网地址防护、文件类型校验。
**位置**: `src/lib/security.ts`, `src/lib/tool-guard.ts`, `src/lib/agent-hooks.ts`
**关键文件**: `security.ts`, `tool-guard.ts`, `agent-hooks.ts`, `crypto.ts`
**依赖**: db.ts
**被依赖**: tools.ts, hermes.ts

## 请求处理流程

```mermaid
sequenceDiagram
    participant Client as 浏览器
    participant Proxy as Next.js 中间件
    participant API as API 路由处理器
    participant Hermes as Hermes 运行时
    participant LLM as LLM 调用层
    participant Constraint as 约束引擎
    participant Tools as 工具系统
    participant DB as 数据库

    Client->>Proxy: POST /api/conversations/[id]/messages/stream
    Proxy->>Proxy: Session 校验 / CSRF 校验
    Proxy->>API: 通过认证
    API->>API: 速率限制检查 (20/min)
    API->>Hermes: hermesChatStream(options)
    Hermes->>Hermes: 构建记忆上下文
    Hermes->>Hermes: 解析 @工作流 引用
    Hermes->>Hermes: 构建系统提示词
    Hermes->>LLM: streamChatCompletion(messages, tools)
    LLM->>LLM: resolveModel() 模型解析
    LLM-->>Hermes: token / thinking / tool_call 事件
    Hermes-->>Client: SSE 流式推送
    loop 工具调用循环 (持续产生新进展)
        Hermes->>Constraint: ConstraintEngine.run(toolCall)
        Constraint->>Constraint: pre-tool Hook 检查
        Constraint->>Constraint: 9 大检测器运行
        Constraint->>Constraint: riskScore 计算
        Constraint-->>Hermes: 通过/拒绝
        Hermes->>Tools: executeTool(name, args)
        Tools->>Tools: 熔断器检查 / 安全检查
        Tools-->>Hermes: 工具结果
        Hermes->>LLM: 继续流式调用 (含工具结果)
        LLM-->>Hermes: 下一轮响应
        Hermes-->>Client: SSE 继续推送
    end
    Hermes->>Hermes: validateReply() 执行闭环
    Hermes->>Hermes: sedimentExperience() 经验沉淀
    Hermes-->>Client: done 事件 (含 token 用量)
    Hermes->>DB: 异步保存消息 / 更新统计
```

Hermes 在每轮工具执行后由 `tool-loop-progress.ts` 比较工具名、规范化参数、成功状态和结果。连续三次相同观测会产生停止原因；参数、结果或工具变化会继续循环。此规则覆盖内建流式路径与 Hermes SDK 适配器，并保持 token、thinking、tool_call 和 done 的 SSE 顺序。

`trace-context.ts` 在服务端使用 AsyncLocalStorage 保存 W3C `traceparent` 上下文。单聊和群聊 SSE 路由解析入站头或创建新上下文，并在 `X-Trace-Id`、响应 `traceparent` 和最终 `done` 事件中返回 trace ID；下游调用可注入当前追踪头。`otel-exporter.ts` 的 `TelemetryEvent` 统一表达 Span 的父子关系、生命周期、资源、语义属性和错误信息。Hermes 使用当前上下文创建 agent 根 Span，并为 LLM、RAG、工具调用记录子 Span、实际耗时和工具失败信息；遥测写入维持 token、thinking、tool_call 与 done 的实时顺序。敏感属性保存为长度与 SHA-256 摘要，再投影到 `ObservabilityTrace` 与关联的 `TelemetrySpan` 本地存储；Trace 记录根 Span、采样决策和策略版本。单元测试覆盖有效与无效追踪头、精确 512 字符边界、语义属性映射及敏感字段摘要。

`telemetry-exporter.ts` 在 Span 终态后异步写入 `TelemetryExportJob`，每批最多 100 条，采用 5 次退避和死信状态。OTLP HTTP JSON 与 Langfuse 从同一事件模型转换；队列满载时优先保留错误、超时、拒绝、审批暂停与高成本事件。`ObservabilityPolicy` 管理环境采样和保留策略，`TelemetryAggregateBucket` 保存过期 Trace 的每日聚合。`/api/analytics/traces` 与 `/api/analytics/slo` 按会话用户过滤记录，管理员可以跨用户聚合；Span 详情读取写入 `TelemetryAccessAudit`。

`token-optimization.ts` 将每次模型调用规划为系统、当前用户、历史、检索、技能和工具等上下文片段。系统提示和当前用户消息始终保留，其他片段按预算、优先级、相关性和新鲜度选择；CJK 字符采用保守估算。聊天调用会将当前请求分类为高风险、创意、确定性或常规任务，并选择保守、平衡或激进预算档位。缓存归因键只包含智能体、策略版本与稳定系统前缀的 SHA-256 摘要。`token-optimization-service.ts` 优先使用智能体策略，其次使用全局策略，最后使用内置默认值。运行记录仅保存片段 SHA-256 摘要、token 估算、估算节省、回退标记、质量状态、任务等级、压缩档位和缓存归因。Hermes、群聊、工作流、子智能体均应用相应作用域预算；主预算无法容纳必需上下文时使用策略定义的回退预算。Trace Span 写入优化前后估算和策略版本。

智能体设计工厂由 `agent-factory.ts` 和 `agent-factory-shared.ts` 组成。前者使用 `resolveModel()` 和统一 LLM 调用将用户想法转换为受类型、温度、规则及推荐技能白名单约束的人格设计；后者仅包含可在浏览器安全执行的建议数据和系统提示词组装函数。`/api/agent-factory` 需要会话认证，前端预览通过后复用现有智能体创建和技能关联接口完成落库。

## 数据模型关系

```mermaid
erDiagram
    User ||--o{ Session : has
    User ||--o{ Agent : creates
    Agent ||--o{ Conversation : has
    Conversation ||--o{ Message : contains
    Agent ||--o{ Task : owns
    Agent ||--o{ AgentRun : logs
    Agent ||--o{ AgentVersion : versions
    Agent ||--o{ Memory : stores
    Agent ||--o{ Dream : dreams
    Agent ||--o{ AgentSkill : associates
    Skill ||--o{ AgentSkill : used_by
    Workflow ||--o{ WorkflowNode : contains
    Workflow ||--o{ WorkflowEdge : connects
    Workflow ||--o{ WorkflowRun : executes
    GroupConversation ||--o{ GroupMessage : contains
    Agent ||--o{ KnowledgeBase : contributes
    Agent ||--o{ TokenOptimizationPolicy : configures
    Agent ||--o{ TokenOptimizationRun : records
    TokenOptimizationPolicy ||--o{ TokenOptimizationRun : governs
    TokenOptimizationRun ||--o{ TokenOptimizationFragment : summarizes
```

## 关键设计决策

1. **SPA 而非多页路由**: 主应用使用单一 page.tsx + Zustand view 状态切换 13 个视图，login 和子路由（platform/workflows/settings）为独立路由。SPA 模式避免了视图切换时的数据重新加载和闪烁。

2. **物理约束替代提示词自律**: 约束引擎通过 FSM 状态机 + Hook 拦截 + 9 大检测器在代码层面强制执行行为边界，比在 system prompt 中描述约束更可靠。

3. **统一 LLM 层**: 所有 LLM 调用通过 `resolveModel()` 解析模型配置，统一走 OpenAI 兼容接口。不硬编码厂商逻辑，支持通过 CustomProvider 动态扩展。

4. **SQLite 单文件数据库**: 简化部署（无需额外数据库服务），通过 WAL 模式支持并发读。迁移简单，备份即复制文件。

5. **SSE 流式通信**: 三个流式端点（对话/群聊/通知）使用 SSE 而非 WebSocket，减轻服务端状态管理负担，适配 HTTP 代理和负载均衡。

6. **租户与路径边界**: Agent 派生资源通过 Session 与 `createdBy` 执行所有权校验；工作空间通过 `path.relative` 校验将实际路径限制在 Agent 沙盒目录内。

7. **Dream 梦境机制**: 离线记忆整理（合并/洞察/排练/噩梦）通过后台调度器异步执行，不阻塞对话流。

8. **`--webpack` 构建**: Next.js 16 默认 Turbopack 在 Node 18 环境下存在 `generate is not a function` 兼容性问题，通过 `--webpack` CLI 标志强制使用 Webpack 构建。
