# T-agent 技术演进设计文档（P0+P1 阶段）

Feature Name: agent-platform-tech-evolution
Updated: 2026-07-25

## 描述

本文档定义 T-agent 2026H2 技术演进的 P0+P1 阶段技术设计，覆盖 6 个子系统：MCP 协议深度集成、E2B 代码执行沙箱、Agentic RAG 升级、Langfuse/OTel 全链路可观测性、HITL 审批流增强、A2A 协议集成。

## 架构总览

```mermaid
graph TD
    subgraph "T-agent Platform (v9.x)"
        FE["Frontend (React 19 / Next.js 16)"]
        API["API Layer (108 endpoints)"]
        HM["Hermes Engine (hermes.ts)"]
    end

    subgraph "P0: Foundation"
        MCP["MCP v2 Client\n(Streamable HTTP + Registry)"]
        SB["E2B Sandbox Adapter\n(code-sandbox.ts)"]
    end

    subgraph "P1: Intelligence"
        AR["Agentic RAG Engine\n(agentic-rag.ts)"]
        OB["Langfuse Exporter\n(otel-exporter.ts)"]
        HL["HITL Approval Flow\n(hitl-manager.ts)"]
        A2A["A2A Protocol Layer\n(a2a-client.ts / a2a-server.ts)"]
    end

    subgraph "External"
        E2B["E2B Cloud / Self-hosted"]
        LF["Langfuse Cloud / Self-hosted"]
        EXT["External Agent Systems"]
        REG["MCP Registry / GitHub"]
    end

    FE --> API
    API --> HM
    HM --> MCP
    HM --> SB
    HM --> AR
    HM --> OB
    HM --> HL
    HM --> A2A
    MCP --> REG
    SB --> E2B
    OB --> LF
    A2A --> EXT
```

## 组件和接口

### 1. MCP 协议深度集成（`src/lib/mcp-v2/`）

#### 1.1 现状与目标

现有 `mcp-client.ts` 已实现基本客户端（stdio/http/sse），但工具未融入内置工具系统，且不支持 Streamable HTTP 和 MCP Registry 发现。

**目标**：MCP 工具成为一等公民，与内置工具统一调度，支持 Streamable HTTP 流式传输和 MCP Registry 一键发现。

#### 1.2 新组件

```
src/lib/mcp-v2/
├── client.ts          # 升级版 MCP Client（Streamable HTTP + 流式结果）
├── registry.ts        # MCP Registry 发现与安装
├── tool-adapter.ts    # MCP Tool -> BuiltinTool 适配器
└── types.ts           # MCP v2 类型定义
```

**`McpV2Client` 类：**

```typescript
interface McpV2ClientOptions {
  transport: 'stdio' | 'streamable-http' | 'sse'
  url?: string           // Streamable HTTP endpoint
  command?: string       // stdio command
  args?: string[]
  env?: Record<string, string>
  connectTimeout?: number
  requestTimeout?: number
}

class McpV2Client {
  // Streamable HTTP: 支持 POST /message 端点，响应为 SSE 流式
  async connect(): Promise<ServerCapabilities>
  async listTools(): Promise<McpTool[]>
  async callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): AsyncGenerator<McpToolResult>
  async listResources(): Promise<McpResource[]>
  async readResource(uri: string): Promise<McpResourceContent>
  disconnect(): Promise<void>

  // 流式结果：对大型工具调用结果逐块 yield
  // 通过 SSE text/event-stream 解析 progress 通知
}
```

**`McpRegistryClient` 类：**

```typescript
class McpRegistryClient {
  // 从 MCP Registry API 拉取可安装的服务器列表
  async search(query: string): Promise<RegistryEntry[]>
  async getServerDetail(id: string): Promise<RegistryServerDetail>
  async install(entry: RegistryEntry): Promise<McpServerRecord>
  async checkUpdates(serverId: string): Promise<UpdateInfo>
}
```

**`McpToolAdapter`：将 MCP 工具适配为 `BuiltinTool` 接口：**

```typescript
function adaptMcpTool(mcpTool: McpTool, client: McpV2Client): BuiltinTool {
  return {
    name: mcpTool.name,
    description: mcpTool.description,
    parameters: convertJsonSchema(mcpTool.inputSchema),
    execute: async (agentId: string, args: Record<string, unknown>) => {
      const results: McpToolResult[] = []
      for await (const chunk of client.callTool(mcpTool.name, args)) {
        results.push(chunk)
      }
      return results.map(r => r.content).join('\n')
    }
  }
}
```

#### 1.3 集成方式

修改 `tools.ts` 的 `getToolsForAgent()` 函数：

```typescript
async function getToolsForAgent(agentId: string): Promise<BuiltinTool[]> {
  const builtin = getBuiltinTools()
  const mcpTools = await loadMcpToolsForAgent(agentId)  // 新增
  return [...builtin, ...mcpTools]
}
```

修改 `hermes.ts` 流式路径，MCP 工具调用结果支持流式 yield：

```typescript
// 原来: const result = await executeTool(toolName, args)
// 改为:
const tool = getToolByName(toolName)
if (tool.source === 'mcp') {
  for await (const chunk of mcpClient.callToolStream(tool.serverId, toolName, args)) {
    yield { type: 'tool_progress', toolName, chunk }
    fullResult += chunk
  }
  yield { type: 'tool_result', toolName, result: fullResult }
} else {
  const result = await tool.execute(agentId, args)
  yield { type: 'tool_result', toolName, result }
}
```

#### 1.4 数据模型变更

`McpServer` 表新增字段：

```prisma
model McpServer {
  // 新增
  registryId    String?          // MCP Registry 中的 ID
  registryUrl   String?          // Registry 来源 URL
  version       String?          // 安装版本
  autoUpdate    Boolean @default(false)
  streamEnabled Boolean @default(true)  // 是否启用流式传输
  healthStatus  String  @default("unknown")  // healthy/degraded/unhealthy
  lastHealthCheck DateTime?
}
```

### 2. E2B 代码执行沙箱（`src/lib/code-sandbox.ts`）

#### 2.1 设计

将现有 `shell` 工具的底层实现从 `child_process.execFile` 替换为 E2B 沙箱适配器，同时保留本地回退能力。

```
src/lib/
├── code-sandbox.ts          # E2B 沙箱适配器
├── sandbox-provider.ts      # 沙箱提供者接口（E2B / Docker / Local）
└── sandbox-fallback.ts      # 本地降级策略
```

**`SandboxProvider` 接口：**

```typescript
interface SandboxProvider {
  readonly type: 'e2b' | 'docker' | 'local'
  createSandbox(options: SandboxOptions): Promise<Sandbox>
  healthCheck(): Promise<boolean>
}

interface Sandbox {
  readonly id: string
  execute(command: string, options: ExecuteOptions): Promise<ExecuteResult>
  writeFile(path: string, content: string): Promise<void>
  readFile(path: string): Promise<string>
  listFiles(path: string): Promise<FileEntry[]>
  destroy(): Promise<void>
}

interface ExecuteOptions {
  cwd?: string
  env?: Record<string, string>
  timeout?: number          // 默认 30s
  maxOutput?: number        // 默认 1MB
  allowNetwork?: boolean    // 默认 false
  allowFileSystem?: boolean // 默认 true (沙箱内)
}

interface ExecuteResult {
  stdout: string
  stderr: string
  exitCode: number
  duration: number
  truncated: boolean
}
```

**`E2bSandboxProvider` 实现：**

```typescript
import { Sandbox as E2bSandbox } from 'e2b'

class E2bSandboxProvider implements SandboxProvider {
  readonly type = 'e2b'
  private apiKey: string
  private template: string = 'base'

  async createSandbox(options: SandboxOptions): Promise<Sandbox> {
    const sb = await E2bSandbox.create({
      apiKey: this.apiKey,
      template: this.template,
      timeoutMs: options.timeout || 300_000,  // 5 min idle timeout
    })
    return new E2bSandboxWrapper(sb)
  }
}

class E2bSandboxWrapper implements Sandbox {
  constructor(private sb: E2bSandbox) {}

  async execute(command: string, options: ExecuteOptions): Promise<ExecuteResult> {
    const start = Date.now()
    const proc = await this.sb.process.start({
      cmd: command,
      cwd: options.cwd || '/home/user',
      envVars: options.env,
      timeout: options.timeout || 30_000,
    })
    const result = await proc.wait()
    return {
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      duration: Date.now() - start,
      truncated: false,
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    await this.sb.filesystem.write(path, content)
  }

  // ... readFile, listFiles, destroy
}
```

#### 2.2 与工具系统集成

修改 `shell` 工具 `execute()` 函数：

```typescript
// tools.ts 中 shell 工具执行
async execute(agentId: string, args: { command: string; cwd?: string }) {
  // 安全检查（不变）
  const safetyCheck = checkCommandSafety(args.command)
  const guardResult = await toolGuard.check('shell', { command: args.command })

  // 选择沙箱提供者
  const provider = await getSandboxProvider(agentId)  // 优先 E2B，不可用时降级

  const sb = await provider.createSandbox({
    agentId,
    timeout: TIMEOUT.SHELL,
  })

  try {
    // 同步工作空间文件到沙箱
    await syncWorkspaceToSandbox(agentId, sb)

    const result = await sb.execute(args.command, {
      timeout: TIMEOUT.SHELL,
      maxOutput: 1_048_576,  // 1MB
    })

    // 同步沙箱产物回工作空间
    await syncSandboxToWorkspace(agentId, sb)

    return result.stdout || result.stderr || `Exit code: ${result.exitCode}`
  } finally {
    await sb.destroy()
  }
}
```

#### 2.3 降级策略

```typescript
const SANDBOX_PROVIDERS: SandboxProvider[] = [
  new E2bSandboxProvider(),    // 优先
  new DockerSandboxProvider(), // 降级 1
  new LocalSandboxProvider(),  // 降级 2（本地受限执行）
]

async function getSandboxProvider(agentId: string): Promise<SandboxProvider> {
  for (const provider of SANDBOX_PROVIDERS) {
    if (await provider.healthCheck()) {
      return provider
    }
  }
  throw new Error('No sandbox provider available')
}
```

#### 2.4 数据模型

```prisma
model SandboxConfig {
  id          String   @id @default(cuid())
  agentId     String   @unique
  provider    String   @default("auto")   // auto, e2b, docker, local
  e2bApiKey   String?                     // 加密存储
  e2bTemplate String   @default("base")   // base, python, node
  maxTimeout  Int      @default(300000)   // 5 min
  allowNetwork Boolean @default(false)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}
```

### 3. Agentic RAG 检索升级（`src/lib/agentic-rag.ts`）

#### 3.1 现状与目标

当前 RAG 为被动式：每次对话前固定检索知识库 + 记忆，使用 Prisma `contains` 关键词匹配。目标升级为 Agent 自主规划检索策略的闭环系统。

#### 3.2 检索流水线

```
用户查询
  → 复杂度分析 (ComplexityAnalyzer)
  → 策略规划 (RetrievalPlanner)
  → 多源检索 (MultiSourceRetriever)
  → 置信度评估 (ConfidenceScorer)
  → { 达标 → 返回 | 未达标 → 改写查询 → 重新检索 (最多 3 轮) }
  → 来源标注 + 交叉验证
  → 上下文拼接
```

#### 3.3 新组件

```typescript
// src/lib/agentic-rag.ts

interface RetrievalPlan {
  sources: Array<{
    type: 'knowledge_base' | 'memory' | 'web_search' | 'database' | 'codebase'
    query: string
    limit: number
    weight: number      // 0-1，来源权重
  }>
  strategy: 'parallel' | 'sequential' | 'cascade'
  maxRounds: number     // 最多改写轮数
  confidenceThreshold: number  // 置信度阈值，默认 0.7
}

interface RetrievalResult {
  source: string
  content: string
  relevance: number     // 0-1
  citation: string      // 引用标注
  metadata: Record<string, unknown>
}

class AgenticRAGEngine {
  async analyzeComplexity(query: string): Promise<{
    requiresMultiHop: boolean
    requiresCrossValidation: boolean
    requiresExternalSearch: boolean
    estimatedSources: number
  }>

  async planRetrieval(query: string, complexity: ComplexityResult): Promise<RetrievalPlan>

  async executeRetrieval(plan: RetrievalPlan): Promise<RetrievalResult[]>

  async evaluateConfidence(results: RetrievalResult[], query: string): Promise<{
    score: number
    gaps: string[]
    suggestedRewrites: string[]
  }>

  async buildContext(results: RetrievalResult[], agentId: string): Promise<string>
}
```

#### 3.4 与 Hermes 集成

在 `hermes.ts` 中替换现有的被动检索逻辑：

```typescript
// hermes.ts hermesChatStream 准备阶段
// 原来：
//   const memoryCtx = await localRuntime.memory.buildContext(agentId, query)
//   const knowledgeCtx = await buildKnowledgeContext(agentId, query)

// 改为：
const ragEngine = getAgenticRAGEngine()
const ragContext = await ragEngine.buildFullContext({
  agentId,
  query,
  sources: ['memory', 'knowledge_base'],  // 基础来源
  enableWebSearch: true,                   // 可选外部搜索
  enableCrossValidation: true,             // 多来源交叉验证
  maxRounds: 3,
})
systemPromptParts.push(ragContext)
```

#### 3.5 多源检索器

```typescript
// src/lib/rag/retrievers.ts

interface Retriever {
  readonly type: string
  search(query: string, limit: number): Promise<RetrievalResult[]>
}

class KnowledgeBaseRetriever implements Retriever {
  search(query: string, limit: number): Promise<RetrievalResult[]> {
    // 升级：混合 BM25 文本匹配 + 可选 embedding 向量相似度
    // 保留 Prisma contains 作为基础方案，可选 pgvector/faiss 作为升级
  }
}

class MemoryRetriever implements Retriever {
  search(query: string, limit: number): Promise<RetrievalResult[]> {
    // 利用现有 Jaccard 去重 + 时间衰减分数
    // 增加 content summary 字段匹配
  }
}

class WebSearchRetriever implements Retriever {
  search(query: string, limit: number): Promise<RetrievalResult[]> {
    // 利用现有 websearch_search MCP 工具或直接 HTTP API
  }
}

class CodebaseRetriever implements Retriever {
  search(query: string, limit: number): Promise<RetrievalResult[]> {
    // 对工作空间代码文件执行 grep/glob
  }
}
```

### 4. Langfuse/OTel 全链路可观测性（`src/lib/otel-exporter.ts`）

#### 4.1 设计

替换现有 `ObservabilityTrace` 表为基础的追踪方式，引入 OpenTelemetry GenAI 语义约定，通过 Langfuse 导出 Trace 数据。保留现有 `ObservabilityTrace` 表作为自托管备份选项。

#### 4.2 架构

```
hermes.ts
  → OTelTracer.startSpan('hermes.chat')
    → Span 'llm.completion'  (LLM 调用)
    → Span 'tool.execute'    (每次工具调用)
    → Span 'rag.retrieve'    (每次 RAG 检索)
    → Span 'memory.recall'   (记忆召回)
  → OTelTracer.endSpan('hermes.chat')
      → LangfuseExporter.export(spans)
        → Langfuse Cloud / Self-hosted
```

#### 4.3 新组件

```typescript
// src/lib/otel-exporter.ts

import { trace, Span, SpanStatusCode } from '@opentelemetry/api'
import { LangfuseSpanProcessor } from '@vercel/otel'

interface TraceConfig {
  enabled: boolean
  langfusePublicKey?: string
  langfuseSecretKey?: string
  langfuseHost?: string       // 默认 https://cloud.langfuse.com
  sampleRate: number          // 0-1, 默认 1.0
  exportToOTelCollector?: string  // 可选 OTel Collector 端点
}

class TraceManager {
  private tracer: ReturnType<typeof trace.getTracer>

  startAgentTrace(agentId: string, userId: string, input: string): OtelHerTrace

  endAgentTrace(trace: OtelHerTrace, output: string, status: 'ok' | 'error'): void

  // 便捷方法
  async traceLLMCall(trace: OtelHerTrace, model: string, inputTokens: number, outputTokens: number, duration: number): Promise<void>

  async traceToolCall(trace: OtelHerTrace, toolName: string, args: Record<string, unknown>, result: string, duration: number, error?: Error): Promise<void>
}
```

#### 4.4 Span 属性定义

符合 OpenTelemetry GenAI 语义约定：

| Span 名称 | 关键属性 |
|-----------|---------|
| `hermes.chat` | `gen_ai.system`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens` |
| `llm.completion` | `gen_ai.system`, `gen_ai.request.model`, `gen_ai.request.temperature`, `gen_ai.usage.*`, `gen_ai.response.finish_reason` |
| `tool.execute` | `tool.name`, `tool.args` (摘要), `tool.result` (摘要), `tool.duration`, `tool.error` (如有) |
| `rag.retrieve` | `rag.query`, `rag.source`, `rag.results_count`, `rag.top_relevance` |

#### 4.5 集成方式

```typescript
// hermes.ts hermesChatStream 关键节点插入 Trace

export async function* hermesChatStream(agentId: string, messages: ChatMessage[], options: HermesOptions) {
  const tracer = getTraceManager()
  const otTrace = tracer.startAgentTrace(agentId, options.userId, messages[messages.length - 1].content)

  try {
    // RAG 检索
    const ragSpan = otTrace.startChild('rag.retrieve')
    const context = await ragEngine.buildFullContext(...)
    ragSpan.end({ resultsCount: context.length })

    // LLM 调用
    let totalInputTokens = 0, totalOutputTokens = 0
    for await (const chunk of streamChatCompletion(...)) {
      if (chunk.type === 'token') {
        yield chunk
      }
      if (chunk.type === 'done') {
        totalInputTokens = chunk.usage.prompt_tokens
        totalOutputTokens = chunk.usage.completion_tokens
      }
    }

    // 工具调用
    for (const toolCall of pendingToolCalls) {
      const toolSpan = otTrace.startChild('tool.execute')
      try {
        const result = await executeTool(toolCall.name, toolCall.args)
        toolSpan.end({ toolName: toolCall.name, result: truncate(result, 500) })
      } catch (e) {
        toolSpan.end({ error: e.message, status: 'error' })
      }
    }

    await tracer.traceLLMCall(otTrace, model, totalInputTokens, totalOutputTokens, duration)
    tracer.endAgentTrace(otTrace, fullReply, 'ok')
  } catch (e) {
    tracer.endAgentTrace(otTrace, '', 'error')
    throw e
  }
}
```

#### 4.6 前端 Trace 查看

新增 `trace-view.tsx`，替代/增强分析面板中的 Trace 视图：

- **Trace 列表**：按时间倒序，展示 Agent/用户/耗时/Token/成本
- **Trace 详情**：瀑布图展示 Span 时序，每个 Span 可展开看输入输出
- **成本分析**：按 Agent/模型/日期维度聚合 Token 消耗和成本
- **异常检测**：标记 error Span，高亮异常链路

### 5. HITL 审批流增强（`src/lib/hitl-manager.ts`）

#### 5.1 设计

将现有"约束阻断"模式升级为完整的"审批-中断-续接"工作流。当 Agent 计划执行高风险操作时：
1. 暂停执行并持久化快照
2. 向前端推送审批卡片
3. 用户批准/拒绝/修改参数后继续执行

#### 5.2 审批级别定义

```typescript
enum ApprovalLevel {
  LOW = 'low',        // 仅记录日志，不中断（如：读取文件）
  MEDIUM = 'medium',  // 首次请求时审批，同会话后续同类操作自动放行（如：web_fetch）
  HIGH = 'high',      // 每次都需审批（如：写入文件、执行 shell）
  CRITICAL = 'critical' // 需审批 + 二次确认（如：git push、删除文件、数据库变更）
}

interface ApprovalRule {
  toolName: string
  level: ApprovalLevel
  condition?: (args: Record<string, unknown>) => boolean  // 额外条件
  autoApprovePattern?: RegExp  // 自动放行的 args 模式
}
```

#### 5.3 审批流程

```mermaid
graph TD
    TC["Agent 计划调用工具"] --> CHK["检查审批级别"]
    CHK -->|LOW| LOG["记录日志，直接执行"]
    CHK -->|MEDIUM| CACH["检查会话缓存"]
    CACH -->|已批准| EXEC
    CACH -->|首次| PAUSE["暂停执行，创建快照"]
    CHK -->|HIGH/CRITICAL| PAUSE
    PAUSE --> PUSH["推送审批卡片到前端"]
    PUSH --> WAIT["等待用户决策（30 分钟超时）"]
    WAIT -->|批准| EXEC["继续执行"]
    WAIT -->|拒绝| SKIP["跳过该操作，通知 Agent"]
    WAIT -->|修改参数| PMOD["以修改后的参数执行"]
    WAIT -->|超时| CANCEL["自动取消并通知"]
```

#### 5.4 新组件

```typescript
// src/lib/hitl-manager.ts

interface HITLSnapshot {
  id: string
  agentId: string
  conversationId: string
  pendingToolCall: {
    name: string
    args: Record<string, unknown>
  }
  approvalLevel: ApprovalLevel
  status: 'pending' | 'approved' | 'rejected' | 'modified' | 'expired'
  chatMessages: ChatMessage[]  // 完整对话状态快照
  fullReply: string
  fullThinking: string
  createdAt: Date
  expiresAt: Date              // 30 分钟超时
}

class HITLManager {
  // 检查是否需要审批
  async shouldPause(toolName: string, args: Record<string, unknown>, agentId: string): Promise<ApprovalLevel | null>

  // 创建快照
  async createSnapshot(data: Omit<HITLSnapshot, 'id' | 'status' | 'createdAt' | 'expiresAt'>): Promise<HITLSnapshot>

  // 获取待审批列表
  async getPendingApprovals(agentId?: string): Promise<HITLSnapshot[]>

  // 处理审批结果
  async handleDecision(snapshotId: string, decision: 'approved' | 'rejected', modifiedArgs?: Record<string, unknown>): Promise<HITLSnapshot>

  // 续接执行
  async resumeFromSnapshot(snapshotId: string): AsyncGenerator<StreamEvent>
}
```

#### 5.5 与 hermes.ts 集成

在工具调用执行前插入审批检查：

```typescript
// hermes.ts hermesChatStream 工具调用循环

for (const toolCall of pendingToolCalls) {
  const toolName = toolCall.function.name
  const args = JSON.parse(toolCall.function.arguments)

  const hitlManager = getHITLManager()
  const approvalLevel = await hitlManager.shouldPause(toolName, args, agentId)

  if (approvalLevel && (approvalLevel === 'high' || approvalLevel === 'critical')) {
    // 创建快照
    const snapshot = await hitlManager.createSnapshot({
      agentId,
      conversationId,
      pendingToolCall: { name: toolName, args },
      approvalLevel,
      chatMessages: [...chatMessages],
      fullReply,
      fullThinking,
    })

    // 推送审批事件
    yield {
      type: 'hitl_approval_required',
      snapshotId: snapshot.id,
      toolName,
      args,
      approvalLevel,
    }

    // 等待审批（通过 SSE 返回给前端，前端调用 API 触发决策）
    return  // 暂停执行，等待用户从前端发起 resume 请求
  }

  // 无需审批或已自动批准：继续执行
  yield { type: 'tool_start', toolName, args }
  const result = await executeTool(agentId, toolName, args)
  yield { type: 'tool_result', toolName, result }
}
```

#### 5.6 新增 API 端点

| 方法 | 路径 | 功能 |
|------|------|------|
| GET | `/api/hitl/approvals` | 获取待审批列表 |
| GET | `/api/hitl/approvals/:id` | 获取审批详情 |
| POST | `/api/hitl/approvals/:id/decide` | 提交审批决策 |
| POST | `/api/hitl/approvals/:id/resume` | 续接执行（创建新 SSE 流） |
| GET | `/api/hitl/rules` | 获取审批规则 |
| PUT | `/api/hitl/rules` | 更新审批规则 |

#### 5.7 数据模型

```prisma
model HITLSnapshot {
  id              String   @id @default(cuid())
  agentId         String
  conversationId  String
  toolName        String
  toolArgs        String                  // JSON
  approvalLevel   String                  // low/medium/high/critical
  status          String   @default("pending")  // pending/approved/rejected/modified/expired
  modifiedArgs    String?                 // JSON: 用户修改后的参数
  chatMessages    String                  // JSON: 完整对话历史
  fullReply       String   @default("")
  fullThinking    String   @default("")
  userId          String                  // 审批人
  decidedAt       DateTime?
  expiresAt       DateTime
  createdAt       DateTime @default(now())

  @@index([agentId, status])
  @@index([expiresAt])
}

model HITLRule {
  id              String   @id @default(cuid())
  toolName        String                  // 工具名或通配符 *
  approvalLevel   String   @default("high")
  conditionExpr   String?                 // 条件表达式
  autoApprovePattern String?              // 自动批准的正则
  enabled         Boolean  @default(true)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
}
```

### 6. A2A 协议集成（`src/lib/a2a/`）

#### 6.1 设计

实现 Google A2A v1.0 协议的 Client 和 Server 两端，使用 HTTP/JSON-RPC 2.0 + SSE。

#### 6.2 新组件

```
src/lib/a2a/
├── client.ts          # A2A Client（发现 + 任务委派 + 结果接收）
├── server.ts          # A2A Server（暴露 T-agent 能力给外部）
├── agent-card.ts      # Agent Card 生成与解析
├── task-manager.ts    # 任务生命周期管理
└── types.ts           # A2A 协议类型定义
```

**A2A Client 核心接口：**

```typescript
class A2AClient {
  constructor(agentCardUrl: string)

  // 发现阶段：获取远程 Agent Card
  async discover(): Promise<AgentCard>

  // 任务委派
  async sendTask(task: A2ATask): Promise<A2ATaskHandle>

  // 轮询任务状态
  async getTaskStatus(taskId: string): Promise<A2ATaskStatus>

  // SSE 流式接收结果
  subscribeToTask(taskId: string): AsyncGenerator<A2AEvent>

  // 取消任务
  async cancelTask(taskId: string): Promise<void>
}

interface AgentCard {
  name: string
  description: string
  url: string
  version: string
  capabilities: {
    streaming: boolean
    pushNotifications: boolean
    stateTransitionHistory: boolean
  }
  skills: Array<{
    id: string
    name: string
    description: string
    tags: string[]
  }>
  defaultInputModes: string[]
  defaultOutputModes: string[]
}
```

**A2A Server 核心接口：**

```typescript
class A2AServer {
  constructor(agent: Agent)

  // 生成并暴露 Agent Card
  getAgentCard(baseUrl: string): AgentCard

  // 处理传入的任务
  async handleTask(task: A2ATask): Promise<A2ATaskStatus>

  // HTTP 路由处理器（挂载到 Next.js API Route）
  get handlers(): {
    'GET /.well-known/agent.json': (req: NextRequest) => Promise<NextResponse>
    'POST /tasks': (req: NextRequest) => Promise<NextResponse>
    'GET /tasks/:id': (req: NextRequest) => Promise<NextResponse>
    'DELETE /tasks/:id': (req: NextRequest) => Promise<NextResponse>
    'POST /tasks/:id/cancel': (req: NextRequest) => Promise<NextResponse>
  }
}
```

#### 6.3 与现有系统集成

**作为 Client（委派任务给外部 Agent）：**

在工作流引擎中添加 `a2a_task` 节点类型：

```typescript
// workflow-engine.ts

// 新增节点处理器
case 'a2a_task': {
  const client = getA2AClient(nodeConfig.agentCardUrl)
  const taskHandle = await client.sendTask({
    description: nodeConfig.taskDescription,
    input: nodeContext.input,
  })
  // 轮询或 SSE 等待结果
  const result = await client.subscribeToTask(taskHandle.id)
  return result
}
```

**作为 Server（暴露自身能力）：**

```typescript
// src/app/api/a2a/agent.json/route.ts
export async function GET(req: NextRequest) {
  const agent = await getAgentFromRequest(req)
  const server = new A2AServer(agent)
  return NextResponse.json(server.getAgentCard(getBaseUrl(req)))
}

// src/app/api/a2a/tasks/route.ts
export async function POST(req: NextRequest) {
  const task = await req.json()
  const server = new A2AServer(await getAgentFromRequest(req))
  const status = await server.handleTask(task)
  return NextResponse.json(status)
}
```

#### 6.4 Agent Card 配置数据模型

```prisma
model A2AConfig {
  id          String   @id @default(cuid())
  agentId     String   @unique
  enabled     Boolean  @default(false)
  exposeAs    String   @default("agent")    // agent.json 中的 name
  description String?
  allowedCallers String @default("*")       // 逗号分隔的调用者标识
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}

model A2APeer {
  id            String   @id @default(cuid())
  name          String
  agentCardUrl  String
  enabled       Boolean  @default(true)
  autoDiscover  Boolean  @default(true)
  lastDiscovered DateTime?
  cachedCard    String?                      // JSON: 缓存的 Agent Card
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
}

model A2ATask {
  id          String   @id
  peerId      String
  agentId     String                          // 发起任务的本地 Agent
  status      String   @default("submitted")  // submitted/working/completed/failed/cancelled
  description String
  input       String
  output      String?
  error       String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@index([peerId, status])
}
```

## 正确性属性

### 不变量

1. **工具调度透明**：Agent 不应感知工具来源（内置/MCP/A2A），统一通过工具注册表调度
2. **沙箱与宿主机隔离**：沙箱内代码执行不应影响宿主机文件系统或网络（除显式允许的通道）
3. **审批快照完整性**：HITL 快照必须包含完整对话状态，恢复后结果与未中断时一致
4. **Trace 不丢失**：所有 LLM 调用和工具调用的 Span 必须在 Trace 结束前写入
5. **A2A 任务幂等**：相同参数的任务委派应返回已有结果而非重复执行
6. **降级无损**：沙箱提供者降级时，功能可降级但不应丢失数据或产生错误结果

### 约束

1. MCP 工具调用超时：MCP 默认超时，可配置
2. 沙箱最大执行时间：默认 300 秒，可配置
3. RAG 最大改写轮数：3 轮
4. HITL 审批超时：30 分钟
5. A2A 任务最大等待时间：300 秒
6. Trace Span 最大嵌套深度：10 层
7. 单次 Trace 最大 Span 数：1000

## 错误处理

| 场景 | 处理策略 |
|------|---------|
| MCP Server 连接断开 | 自动重试 3 次（指数退避），失败后标记为 degraded，工具列表回退到缓存 |
| E2B 沙箱不可用 | 自动降级到 Docker，再降级到本地受限执行，向用户展示当前风险等级 |
| RAG 检索全部失败 | 返回明确提示"未找到相关信息"，建议优化查询表述 |
| Langfuse 导出失败 | 异步重试，Trace 数据仍写入 ObservabilityTrace 表作为备份，不阻塞主流程 |
| HITL 审批超时 | 自动取消该工具调用，Agent 收到取消通知后可尝试替代方案 |
| A2A 任务超时 | 发送 cancel 请求，记录超时日志，通知用户 |
| A2A Peer Agent Card 不可达 | 使用缓存 Card（如有），标记为 degraded，后台异步重试发现 |

## 测试策略

### 单元测试

- `McpV2Client`：mock Streamable HTTP 端点，测试连接/工具列表/工具调用/流式结果
- `E2bSandboxProvider`：mock E2B SDK，测试沙箱创建/执行/文件同步/销毁
- `AgenticRAGEngine`：mock 各 Retriever，测试策略规划/多轮改写/置信度评估
- `HITLManager`：测试快照创建/审批决策/续接执行/超时处理
- `A2AClient`：mock HTTP 端点，测试 Agent Card 发现/任务委派/SSE 流式接收

### 集成测试

- MCP Tool Adapter 与内置工具系统统一调度（`executeTool` 同时测试 MCP 和 builtin 工具）
- E2B 沙箱本地 Docker 模式端到端测试（执行危险命令，验证隔离性）
- RAG 多轮改写端到端测试（给定模糊查询，验证检索结果质量）
- HITL 审批流端到端测试（模拟中断-续接完整流程）
- A2A Server + Client 互操作测试（本地启动两个 Agent 实例进行任务委派）

### 性能测试

- RAG 多源并行检索耗时（目标：< 2s）
- E2B 沙箱冷启动耗时（目标：< 1s）
- 100 个 MCP 工具注册的内存占用（目标：< 50MB）
- 1000 Span Trace 写入耗时（目标：< 100ms）

## 实施顺序与依赖

```
Phase 1a (Week 1): MCP v2 Client + Tool Adapter
Phase 1b (Week 1-2): E2B Sandbox Adapter
  ↓ (MCP 工具体系就绪后)
Phase 2a (Week 2-3): Agentic RAG Engine
Phase 2b (Week 3): Langfuse/OTel Exporter
  ↓ (RAG + 可观测性就绪后)
Phase 3a (Week 3-4): HITL Approval Flow
Phase 3b (Week 4): A2A Protocol
```

## 参考

[^1]: (Anthropic MCP Spec 2024-11-05) - [Model Context Protocol Specification](https://spec.modelcontextprotocol.io/)
[^2]: (Google A2A v1.0) - [Agent-to-Agent Protocol](https://google.github.io/A2A/)
[^3]: (E2B SDK) - [E2B Code Interpreter SDK](https://github.com/e2b-dev/e2b)
[^4]: (OpenTelemetry GenAI) - [Semantic Conventions for GenAI](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
[^5]: (Langfuse) - [Open Source LLM Engineering Platform](https://github.com/langfuse/langfuse)
[^6]: (src/lib/mcp-client.ts) - 现有 MCP 客户端实现
[^7]: (src/lib/tools.ts) - 现有内置工具系统
[^8]: (src/lib/hermes.ts) - Hermes 对话引擎
[^9]: (src/lib/observability.ts) - 现有可观测性模块
[^10]: (src/lib/constraint/) - 约束引擎与行为检测器
