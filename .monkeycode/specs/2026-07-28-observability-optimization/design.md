# 可观测性优化设计

Feature Name: observability-optimization
Updated: 2026-07-28

## Description

当前实现已在 `src/lib/otel-exporter.ts` 中覆盖 Hermes、LLM、工具与 RAG Span，并通过 `src/lib/observability.ts` 将 Trace 落库。设计将内存 Trace 扩展为标准追踪上下文、规范化遥测事件、异步可靠导出、可配置采样和运营 SLO。OTLP 是主出口，Langfuse 作为兼容出口，项目内置 SQLite 维持可查询的近期记录与导出队列。

## Architecture

```mermaid
flowchart LR
    Client["客户端"] --> API["API 路由"]
    API --> Context["追踪上下文中间件"]
    Context --> Hermes["Hermes 运行时"]
    Hermes --> Events["遥测事件工厂"]
    Events --> Store["本地追踪存储"]
    Events --> Queue["持久化导出队列"]
    Queue --> Exporter["异步导出器"]
    Exporter --> OTLP["OTLP Collector"]
    Exporter --> Langfuse["Langfuse"]
    Store --> Query["追踪查询与 SLO 服务"]
    Query --> Console["运营控制台"]
```

请求在 API 入口解析或创建 W3C `traceparent`。Hermes 与工作流引擎从请求上下文创建子 Span，并将标准化字段交给遥测事件工厂。工厂同步写入最近追踪查询所需的摘要记录，并将导出任务追加到持久化队列。导出器采用批量、退避与死信状态处理，避免外部后端故障影响对话 token 和 SSE 输出。

## Components and Interfaces

### Trace Context Middleware

- 新增 `src/lib/trace-context.ts`，提供 `parseTraceparent`、`createTraceContext`、`withTraceContext` 与 `injectTraceHeaders`。
- API 路由通过 `withTraceContext` 建立 AsyncLocalStorage 范围；SSE 路由将 trace ID 添加到响应头和最终 `done` 事件。
- 入口、LLM、工具、MCP、A2A、RAG 和工作流节点使用同一个上下文生成 parent-child Span 关系。

### Telemetry Event Factory

- 重构 `src/lib/otel-exporter.ts`，将 `TraceManager` 拆分为上下文适配、语义映射、存储写入和导出调度职责。
- `TelemetryEvent` 统一含 `traceId`、`spanId`、`parentSpanId`、`kind`、`status`、`startTime`、`endTime`、`resource`、`attributes`、`error`。
- Span 类型扩展为 `http.server`、`agent.run`、`llm.completion`、`workflow.node`、`tool.execute`、`rag.retrieve`、`mcp.call`、`a2a.call`。
- 属性映射以 OpenTelemetry GenAI 语义约定为主，项目属性使用 `t_agent.*` 前缀。

### Export Queue and Workers

- Prisma 新增 `TelemetryExportJob`，保存目标、事件批次、状态、重试次数、下次执行时间与错误摘要。
- `src/lib/telemetry-exporter.ts` 由调度器定期拉取待发送任务；每批最多 100 条事件。
- OTLP 导出器支持 HTTP Protobuf 或 JSON；Langfuse 导出器基于规范化事件转换数据结构。
- 重试间隔为 5 秒、30 秒、2 分钟、10 分钟、30 分钟。五次失败后任务进入 `dead_letter`，运营视图展示修复入口。

### Sampling and Retention Policy

- Prisma 新增 `ObservabilityPolicy`，按环境保存版本化策略。
- 默认规则：错误、超时、约束拒绝、HITL 暂停、高成本事件全量保留；健康成功请求按 10% 保留。
- Collector 部署启用 tail sampling，以错误状态、总耗时、高成本标记和关键工作流标签作为优先采样条件。
- 每日清理任务将超过 30 天的原始 Span 转为聚合桶；聚合桶保留 90 天。

### Query and SLO Service

- 扩展 `/api/analytics/traces`，提供 trace 列表、span 树、按维度聚合与队列健康数据。
- 新增 `/api/analytics/slo`，返回 5 分钟、1 小时和 24 小时窗口的 SLI、阈值和告警事件。
- 所有查询先按 `createdBy` 与智能体归属构建可见范围；管理员可使用用户筛选条件。

## Data Models

```text
ObservabilityTrace
  traceId, agentId, userId, status, duration, totalTokens, totalCost
  rootSpanId, sampled, policyVersion, createdAt

TelemetrySpan
  spanId, traceId, parentSpanId, kind, status, startedAt, endedAt
  attributesJson, errorCategory, createdAt

TelemetryExportJob
  id, target, payloadJson, status, attempts, nextAttemptAt, errorSummary
  createdAt, updatedAt

ObservabilityPolicy
  id, environment, successSampleRate, latencyThresholdMs, costThreshold
  traceRetentionDays, aggregateRetentionDays, version, updatedBy

SloAlert
  id, signal, window, severity, threshold, observedValue, status, createdAt
```

`TelemetrySpan.attributesJson` 保存已脱敏的属性。输入、输出、工具参数和工具结果只保存截断摘要、哈希和长度信息；具备受控调试权限的管理员可通过临时诊断策略启用指定智能体的详细记录。

## Correctness Properties

1. 同一请求链路内每个 Span 的 `traceId` 一致，子 Span 的 `parentSpanId` 指向有效父 Span。
2. 每个终态 Trace 具有 `completed`、`failed`、`cancelled` 或 `timed_out` 状态。
3. 一条遥测事件在每个导出目标最多得到一次成功确认；网络超时通过事件 ID 进行幂等去重。
4. 用户可见的 Trace 集合是用户拥有资源产生的 Trace 集合子集；管理员过滤结果满足指定筛选维度。
5. 原始 Span 清理任务仅处理超过策略保留期且已完成聚合的记录。
6. 导出错误、健康请求采样和队列积压不阻塞 token、thinking、tool_call 或 done SSE 事件。

## Error Handling

| 场景 | 处理方式 |
| --- | --- |
| 无效 traceparent | 创建新上下文，记录 `trace.context.invalid` 事件 |
| 导出端点超时 | 将任务保留在队列，按退避策略重试 |
| 队列容量触顶 | 优先保留异常事件，清理健康采样事件并创建队列告警 |
| 属性包含敏感字段 | 应用字段脱敏器，保留字段名、长度和哈希摘要 |
| 数据库暂时不可用 | 运行时记录结构化日志，内存缓冲受容量控制，下一批恢复写入 |
| Collector 不可用 | 本地查询继续使用 SQLite 追踪数据，运营控制台显示导出延迟 |

## Test Strategy

1. 单元测试验证 `traceparent` 解析、生成、长度校验与下游注入。
2. 单元测试验证 GenAI、工具、MCP、RAG 和工作流节点属性映射与敏感字段脱敏。
3. 集成测试验证聊天、工作流和 MCP 调用生成完整 Span 树，并保持 SSE 事件顺序。
4. 集成测试验证 OTLP 与 Langfuse 转换的事件 ID、批量边界和重试状态。
5. 数据库测试验证采样策略、保留任务、聚合桶、访问控制与导出幂等性。
6. 负载测试验证每秒 100 条 Trace 下 95% 导出延迟低于 30 秒，队列内存保持在策略上限内。
7. 演练测试验证 Collector 断连、Langfuse 断连、数据库短暂失败和队列积压告警。

## Delivery Plan

1. Phase 1：引入 Trace Context、规范化 `TelemetryEvent` 与现有 Hermes/LLM/工具/RAG 适配。
2. Phase 2：接入工作流、MCP、A2A Span 与本地 `TelemetrySpan` 存储。
3. Phase 3：实现导出队列、OTLP 导出、Langfuse 兼容导出和采样策略。
4. Phase 4：实现运营查询、SLO、告警与数据保留任务。
5. Phase 5：执行压测、故障演练、权限审计与逐步启用。

## References

[^1]: OpenTelemetry Collector Architecture: https://opentelemetry.io/docs/collector/architecture/
[^2]: OpenTelemetry Sampling: https://opentelemetry.io/docs/concepts/sampling/
[^3]: W3C Trace Context: https://www.w3.org/TR/trace-context/
[^4]: OpenTelemetry GenAI Semantic Conventions: https://github.com/open-telemetry/semantic-conventions-genai
[^5]: 当前工作区 `src/lib/otel-exporter.ts`：现有 GenAI 属性与 Langfuse 导出实现。
[^6]: 当前工作区 `src/lib/observability.ts`：现有 Trace 持久化与聚合查询实现。
