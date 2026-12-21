# 🏗️ T-agent 架构文档

> **版本**：v8.1.4 | **更新**：2026-12-21 | **状态**：稳定维护

本文档详细描述 T-agent 的系统架构、模块设计和数据流。

### A2A 与 HITL 安全边界

- A2A 服务按智能体配置显式启用；任务、状态与取消请求通过 Bearer 调用方令牌匹配 `allowedCallers`。
- HITL 暂停事件由对话 SSE 透传，审批快照作为续接检查点；通过审批后的“继续”请求会先执行获批工具，再恢复模型循环。
- Firecracker 沙箱通过 Unix socket HTTP API 管理 microVM 生命周期，SSH 执行命令，文件通过 SCP 传输。

---

## 📐 整体架构

```
┌─────────────────────────────────────────────────────────────────┐
│                        浏览器 / 客户端                            │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐        │
│  │ Dashboard │  │ 对话视图  │  │ 智能体管理 │  │ 工作流画布 │        │
│  └─────┬────┘  └─────┬────┘  └─────┬────┘  └─────┬────┘        │
│        └─────────────┴─────────────┴─────────────┘              │
│                          │ fetch + CSRF                         │
└──────────────────────────┼──────────────────────────────────────┘
                           │
┌──────────────────────────┼──────────────────────────────────────┐
│                    Edge Middleware (proxy.ts)                    │
│        ┌─────────────────┴─────────────────┐                    │
│        │  CSRF 校验 · 鉴权 · 速率限制 · 路由  │                    │
│        └─────────────────┬─────────────────┘                    │
└──────────────────────────┼──────────────────────────────────────┘
                           │
┌──────────────────────────┼──────────────────────────────────────┐
│                     Next.js API Routes                           │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐  │
│  │  /auth  │ │/agents  │ │/conversa│ │ /tasks  │ │/workflows│  │
│  │  /csrf  │ │/skills  │ │ tions   │ │/schedul │ │ /runs   │  │
│  │  /otp   │ │/plugins │ │/stream  │ │ /ed     │ │          │  │
│  └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘  │
│       └───────────┴───────────┴───────────┴───────────┘         │
│                          │                                       │
│  ┌───────────────────────┴───────────────────────────────────┐  │
│  │                    核心库层 (src/lib/)                      │  │
│  │                                                            │  │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐       │  │
│  │  │  约束层      │  │  Hermes     │  │  LLM 路由   │       │  │
│  │  │  constraint/ │  │  运行时     │  │  + 流式     │       │  │
│  │  │  FSM+Hook   │  │  ReAct循环  │  │  15+厂商    │       │  │
│  │  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘       │  │
│  │         │                │                │               │  │
│  │  ┌──────┴────────────────┴────────────────┴──────┐       │  │
│  │  │              反惰性机制 (anti-lazy)             │       │  │
│  │  │         5维检测 + 自动纠正提示注入              │       │  │
│  │  └───────────────────────────────────────────────┘       │  │
│  │                                                            │  │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐    │  │
│  │  │  缓存层   │ │  日志    │ │  指标    │ │  多租户   │    │  │
│  │  │  LRU+TTL │ │  pino兼容│ │  采集    │ │  行级隔离 │    │  │
│  │  └──────────┘ └──────────┘ └──────────┘ └──────────┘    │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────┼──────────────────────────────────────┘
                           │
┌──────────────────────────┼──────────────────────────────────────┐
│                     数据持久层                                    │
│        ┌─────────────────┴─────────────────┐                    │
│        │   Prisma ORM (双模式)              │                    │
│        │   SQLite (开发) / PostgreSQL (生产) │                    │
│        └───────────────────────────────────┘                    │
└─────────────────────────────────────────────────────────────────┘
```

---

## 🔒 物理约束层架构

### 执行内核分层

对标 2026 主流 Agent Harness 架构趋势（Context Engineering、Deterministic Verification、Governed Tool Execution、Durable Post-Turn Evolution），T-agent 将原本集中在 `src/lib/hermes.ts` 的大单体重构为四阶段执行内核（`src/lib/execution/`）+ MoonBit 确定性验证与约束引擎（`moonbit/`）：

```
请求进入
    │
    ▼
[Stage 1] Context Compiler (src/lib/execution/context-compiler.ts)
    ├─ memory      跨会话记忆
    ├─ rag         Agentic RAG 检索
    ├─ workflow    @工作流解析与执行
    ├─ skills      按需技能检索
    ├─ knowledge   知识库参考
    ├─ workspace   工作空间边界
    ├─ rules       人格与行为规则
    └─ memory_blocks 常驻核心记忆块（注入 stablePrefix 保持 KV-cache 命中）
    │  └─ 产出：单一编译系统提示 + stablePrefix + 来源级可观测预算报告
    │
    ▼
[Stage 2] Budget & Complexity Planner (src/lib/execution/budget-planner.ts)
    ├─ 会话复杂度等级评估（agentId 行级隔离）
    ├─ 自适应 Token 预算扩缩容 + 超限自动降级回退
    ├─ 稳定 Prompt Cache Key 生成
    └─ 自适应工具循环轮次上限（Simple/Moderate/Complex/VeryComplex）
    │
    ▼
[Stage 3] Governed Tool Execution Gateway (src/lib/execution/tool-executor.ts)
    ├─ MoonBit 物理约束前置拦截（越权/暴力重试/死循环/幻觉）
    ├─ HITL 风险分级审批（HIGH/CRITICAL 快照暂停续跑，MEDIUM 会话级放行）
    ├─ 内置工具 + MCP v2 流式工具统一调度与 OTEL Span 埋点
    └─ MoonBit 工具循环进展与僵化评估（连续重复 / 连续 5 轮产出递减收敛）
    │
    ▼
[Stage 4] Post-Turn Lifecycle Pipeline (src/lib/execution/post-turn-pipeline.ts)
    ├─ MoonBit 确定性回复验证器（verifyReply：假完成/工具不一致/未闭环/长词幻觉评分）
    ├─ 代码块产物自动语义化归档（output/{date}/{session}/）
    └─ done 事件后异步进化闭环（经验沉淀→知识库晋升、记忆抽取、任务提取、自适应记忆容量、Pi/Harness 轨迹捕获）
```

- 同步与流式入口共用同一上下文编译逻辑，避免行为漂移。
- 任一来源失败只降级该来源，不阻塞主执行链路。
- RAG 命中时不再重复注入原始记忆上下文，控制提示膨胀。
- 编译结果记录来源级可观测指标，便于定位延迟与上下文成本。
- MoonBit 同时承担 FSM 状态转换、9 大行为检测器、风险评分、确定性输出验证器（Output Verifier）与工具循环进展评估器（Loop Progress Evaluator）。

借鉴 SCALE OS 的"物理约束替代提示词自律"哲学，T-agent 实现了完整的物理约束层：

FSM 转换规则、9 大行为检测器及风险评分由 `moonbit/` 中的 MoonBit 实现并编译至 JavaScript；TypeScript 层保留异步 Hook、Action 执行和引擎 API。`npm run dev`、`npm test` 和 `npm run build` 会先构建 MoonBit JS 运行时，独立检查与测试可使用 `npm run moonbit:check` 和 `npm run moonbit:test`。

`tool_safety.mbt` 是 8.1.2 新增的窄边界试点：接收工具名与最多 32KB 的参数 JSON，输出风险等级、0–1 评分、命中原因和审批建议。它当前只写入结构化告警，不改变既有 `checkCommandSafety()`、ToolGuard、工作区校验和 HITL 的最终决策；待真实流量语料验证误报率后，再决定是否将高置信度信号升级为审批条件。该边界遵循“MoonBit 负责确定性规则，TypeScript 负责 I/O、持久化与执行”的原则，跨语言 JSON 序列化成本也计入后续迁移评估。

### 受约束 RSI 闭环

RSI（Recursive Self-Improvement）闭环位于 `src/lib/evolution/`，将反馈采集、冻结评测集、基线/候选对照评测、门禁决策、管理员审批与版本回滚串成可审计链路：

```
执行轨迹 / 用户反馈 / 自动评分
        │  脱敏
        ▼
EvaluationCandidate（pending）
        │  人工确认断言 + 风险级别
        ▼
EvaluationCase（冻结样本，datasetVersion）
        │  课程选择：最低分且样本充足的类别
        ▼
EvolutionRun（baselineVersion / datasetVersion / budget / lease）
        ├─▶ 基线旁路回放（evaluationMode=true）
        ├─▶ 候选草稿生成（仅 personality / rules / temperature）
        ├─▶ 策略守卫（白名单 + 约束引擎）
        ├─▶ 候选旁路回放 → EvolutionEvaluation 逐案证据
        └─▶ 质量 / 安全 / 回归 / 延迟 / Token / 基线漂移门禁
                    │ 通过
                    ▼
            EvolutionRelease（pending_approval）
                    │ 管理员审批
                    ▼
            AgentVersion 完整快照 → published
                    │ 管理员回滚
                    ▼
            新 AgentVersion（restoredFromVersion）+ rolled_back
```

- **受限变更面**：`parseEvolutionCandidateConfig()` 只接受 `personality`、`rules`、`temperature`；模型、工具、权限、安全策略、评测标准与审批规则不在可进化范围内。
- **旁路隔离评测**：`evaluationMode` 强制使用内置运行时，跳过工作流执行、回合后生命周期与 Token 优化记录；候选通过 `evolutionOverrides` 注入，不写线上文件。
- **确定性与预算门禁**：`evaluateEvolutionGates()` 同时检查最小样本数、相对基线提升、历史回归、高风险安全、延迟/Token 回退和基线版本；`parseEvolutionBudget()` 将候选数、样本数、模型调用与时间窗口夹紧在安全范围。
- **并发与审计**：运行通过原子认领与租约防重入，创建运行支持幂等键；候选、逐案评测、发布决策与审批备注全部持久化；启动时恢复中断运行。
- **发布与回滚**：审批、拒绝和发布项回滚仅管理员可操作；发布失败保留原门禁决策并记录 `publishError`；回滚恢复完整快照并补偿文件写入失败。

详细门禁参数、API、权限矩阵与论文依据见 [`docs/RSI.md`](./docs/RSI.md)。

### 结果驱动记忆学习

`src/lib/memory-learning.ts` 与 `src/lib/memory-learning-service.ts` 在既有 BM25、重要性和时间衰减之上增加了一条显式反馈学习链路：

```
实际进入提示词的记忆证据（最多 8 条，仅 ID/来源/排名/权重）
        ▼
ExecutionTrace.retrievalEvidence
        ▼
用户 positive / negative / corrected 反馈
        ▼
MemoryFeedback（traceId + memoryId 唯一，当前状态可重算）
        ▼
helpfulCredits / harmfulCredits → 排序修正、强化、降权、遗忘保护
```

- 归因权重来自 RAG 相关度或直接记忆注入顺序，并在本轮实际使用的当前智能体记忆之间归一化；只被检索但未进入最终提示词的记忆不参与归因。
- 效用使用 Beta 平滑，反馈量不足时接近中性；排序修正有界且不覆盖记忆原始 `importance`。正向证据保护记忆不被常规长期遗忘，强负向证据阻止低质量记忆被仅因访问频繁而强化。
- 反馈修改后按当前 `MemoryFeedback` 重算信用，而不是再次追加增量；跨智能体共享记忆只保留证据，不会被当前智能体的反馈修改。明确纠正文本经脱敏、长度限制和 `traceId` 去重后才沉淀为偏好，请求可传 `rememberCorrection: false` 关闭。
- 完整公式、数据模型、API 与升级注意事项见 [`docs/MEMORY_LEARNING.md`](./docs/MEMORY_LEARNING.md)。

### FSM 状态机

```
┌──────┐     ┌──────────┐     ┌────────┐     ┌───────────┐
│ idle │ ──▶ │ thinking │ ──▶ │ acting │ ──▶ │ observing │
└──────┘     └──────────┘     └────────┘     └─────┬─────┘
                                                   │
                              ┌────────────────────┤
                              │                    │
                              ▼                    ▼
                        ┌──────────┐         ┌───────────┐
                        │responding│         │   error   │
                        └─────┬────┘         └───────────┘
                              │
                              ▼
                        ┌──────────┐
                        │   done   │
                        └──────────┘
```

**合法转换**：
- `idle` → `thinking`
- `thinking` → `acting` | `responding` | `error`
- `acting` → `observing` | `error`
- `observing` → `thinking` | `responding` | `error`
- `responding` → `done` | `error`
- `error` → `idle` | `done`
- `done` → `idle`

### Hook 拦截器执行流程

```
请求进入
    │
    ▼
┌─────────────┐
│ pre-action  │ ──▶ allow:false → 中止
└──────┬──────┘
       │ allow
       ▼
┌─────────────┐
│  pre-tool   │ ──▶ allow:false → 跳过工具
└──────┬──────┘
       │ allow
       ▼
┌─────────────┐
│  执行 Action │
└──────┬──────┘
       │
       ▼
┌─────────────┐
│ post-tool   │ ──▶ 修改结果
└──────┬──────┘
       │
       ▼
┌─────────────┐
│ post-action │ ──▶ 修改上下文
└──────┬──────┘
       │
       ▼
┌─────────────┐
│ 检测器检查   │ ──▶ critical → 标记失败
└──────┬──────┘
       │
       ▼
    完成
```

### 9 大检测器

| 检测器 | 触发条件 | 严重度 | 纠正建议 |
|--------|---------|--------|---------|
| 偷懒检测 | 回复过短/未调用工具 | medium | 提示调用工具 |
| 暴力重试 | 同工具连续失败 3+ 次 | high | 建议换策略 |
| 越权检测 | rm -rf / /etc/passwd 等 | critical | 阻止操作 |
| 幻觉检测 | 声称调用未调用的工具 | high | 要求重新执行 |
| 死循环检测 | 状态序列重复 3+ 次 | high | 建议终止 |
| 循环进展检测 | 连续三次工具、参数和结果相同 | high | 终止无进展循环 |
| Token浪费 | 单步 >8000 token | medium | 建议精简 |
| 上下文丢失 | 重复相似操作 | medium | 提示回顾 |
| 过早终止 | 未执行工具就声明完成 | high | 要求继续 |
| 范围蔓延 | 超出初始 scope | medium | 提示聚焦 |

---

## 🔄 ReAct 循环数据流

```
用户输入
    │
    ▼
┌─────────────────┐
│ 1. 构建上下文     │  ← 记忆模块 + 工作流解析 + 系统提示
│    (hermes.ts)   │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ 2. LLM 调用      │  ← streamChatCompletion (真流式)
│    (llm.ts)     │     ├─ streamOpenAICompatible
└────────┬────────┘     ├─ streamAnthropic
         │               └─ streamGoogle
         ▼
┌─────────────────┐
│ 3. 解析响应      │  ← parseToolCall (正则 + JSON)
│    (hermes.ts)  │
└────────┬────────┘
         │
    ┌────┴────┐
    │         │
    ▼         ▼
┌──────┐  ┌──────────┐
│ 文本  │  │ 工具调用  │
│ 输出  │  │          │
└──┬───┘  └────┬─────┘
   │            │
   │            ▼
   │      ┌──────────┐
   │      │ ToolGuard │ ──▶ 拦截危险操作
   │      │  安全检查  │
   │      └────┬─────┘
   │            │ allow
   │            ▼
   │      ┌──────────┐
   │      │ 执行工具  │ ──▶ file/shell/web/memory
   │      └────┬─────┘
   │            │
   │            ▼
   │      ┌──────────┐
   │      │ 观察结果  │
   │      └────┬─────┘
   │            │
   └─────┬──────┘
         │
         ▼
┌─────────────────┐
│ 4. 下一轮循环    │  ← 有新进展时回到步骤 1
└─────────────────┘
```

`tool-loop-progress.ts` 为内建流式 Hermes 与 Hermes SDK ReAct 路径提供同一套循环进展检测。每轮工具执行结束后，系统按工具名、稳定序列化参数、成功状态、输出和错误形成观测项；连续三次观测完全相同时，运行时停止循环并保留已发送的流式事件。平台不为外部 CLI 运行时注入默认最大轮次。

---

## 🏗️ 模块依赖关系

```
                    ┌──────────────┐
                    │  version.ts  │ (版本管理)
                    └──────┬───────┘
                           │
                    ┌──────┴───────┐
                    │   logger.ts  │ (结构化日志)
                    └──────┬───────┘
                           │
        ┌──────────────────┼──────────────────┐
        │                  │                  │
┌───────┴───────┐  ┌───────┴───────┐  ┌───────┴───────┐
│  db.ts        │  │  cache.ts     │  │  metrics.ts   │
│  (数据库)      │  │  (LRU缓存)    │  │  (指标采集)    │
└───────┬───────┘  └───────────────┘  └───────────────┘
        │
        ├──────▶ tenant.ts (多租户)
        │
┌───────┴───────┐
│  hermes.ts    │ ◀──── constraint/ (物理约束层)
│  (运行时入口)  │ ◀──── anti-lazy.ts (反惰性)
└───────┬───────┘
        │
        ├──────▶ llm.ts (LLM 路由 + 真流式)
        │
        ├──────▶ workflow-engine.ts (工作流)
        │
        ├──────▶ memory-context.ts (记忆上下文)
        │
        ├──────▶ tools.ts (工具执行)
        │              │
        │              ├──────▶ tool-guard.ts (安全拦截)
        │              │
        │              └──────▶ sandbox.ts (WASM 沙箱)
        │
        └──────▶ scheduler.ts (定时任务)
```

---

## 🔐 安全架构

### 多层防护体系

```
┌─────────────────────────────────────────────┐
│                 请求入口                      │
├─────────────────────────────────────────────┤
│ 第1层: Edge Middleware (proxy.ts)            │
│   ├─ CSRF 校验 (Double Submit Cookie)        │
│   ├─ Session 鉴权                            │
│   ├─ 速率限制 (固定窗口)                      │
│   └─ 公开路径白名单                          │
├─────────────────────────────────────────────┤
│ 第2层: API 路由层                            │
│   ├─ requireSession() 鉴权                   │
│   ├─ 输入验证                                │
│   └─ OTP 二次验证（敏感操作）                 │
├─────────────────────────────────────────────┤
│ 第3层: 业务逻辑层                            │
│   ├─ ToolGuard 工具安全拦截                  │
│   ├─ 多租户行级隔离                          │
│   ├─ 物理约束层 (FSM + Hook + 检测器)        │
│   └─ 反惰性机制                              │
├─────────────────────────────────────────────┤
│ 第4层: 执行层                                │
│   ├─ WASM 沙箱 (子进程隔离)                  │
│   ├─ 工具权限系统 (ToolCapability)           │
│   ├─ 路径安全校验 (assertPathWithinWorkspace)│
│   └─ SSRF 防护 (isSSRFSafe)                 │
├─────────────────────────────────────────────┤
│ 第5层: 数据层                                │
│   ├─ API Key 加密存储 (AES-256-GCM)         │
│   ├─ 密钥常量时间比较 (timingSafeEqual)      │
│   └─ 环境变量脱敏                            │
└─────────────────────────────────────────────┘
```

`src/lib/trace-context.ts` 为服务端执行链路提供 W3C `traceparent` 上下文。它校验入站头、为当前请求生成 Span 标识，并以 AsyncLocalStorage 维持异步调用链中的 Trace 关联；单聊和群聊 SSE 路由在该作用域内执行，通过 `X-Trace-Id`、响应 `traceparent` 和最终 `done` 事件返回关联标识；下游 HTTP 调用通过 `injectTraceHeaders()` 传递当前上下文。

`src/lib/otel-exporter.ts` 使用标准化 `TelemetryEvent` 作为遥测模型，统一记录 trace、span、父子关系、状态、资源、属性和错误信息。Hermes 在当前 W3C 上下文下创建 agent 根 Span，LLM、RAG 与工具调用作为子 Span 记录实际耗时和工具失败信息；遥测写入通过非阻塞调用保持 token、thinking、tool_call 与 done 的实时顺序。遥测属性会将凭据、个人信息、输入输出、工具参数与结果转换为长度和 SHA-256 摘要；工作流节点、MCP 和 A2A 调用复用当前 trace 并将下游 `traceparent` 注入 HTTP 请求。

`src/lib/telemetry-exporter.ts` 将终态 Span 异步加入持久化 `TelemetryExportJob`。导出器按 100 条批次处理 OTLP HTTP JSON 与 Langfuse 数据，失败时按五档退避转入死信；内存缓冲优先保留异常遥测。`ObservabilityPolicy`、`TelemetryAggregateBucket`、`SloAlert` 与 `TelemetryAccessAudit` 支持环境采样、原始数据聚合保留、SLO 告警和详情访问审计。分析 API 以用户范围返回 Trace 和 Span 树，管理员支持跨用户聚合与死信重试。

### 模型网关治理与监控

`src/lib/protocol-stack/gateway-policy.ts` 在统一模型入口提供进程内治理：默认每个 Agent 每分钟 60 次、并发 8 次、平台每分钟 600 次；连续 5 次失败后熔断 30 秒，半开冷却期允许重新探测。`GATEWAY_AGENT_DAILY_TOKEN_BUDGET` 与 `GATEWAY_DAILY_COST_BUDGET_CNY` 默认关闭，开启后基于最近 24 小时 `ModelCallLog` 预检；预算查询失败只记录告警并放行。限流、并发与熔断状态均为单实例内存状态，多实例部署应替换为 Redis 等共享存储。

`recordModelCallAsync()` 同时更新进程指标、成功/失败熔断状态和持久化调用日志。`getRoutingLoadAnalytics()` 在路由负载之外计算总调用量、错误率、输入/输出 Token、成本、P50/P95/P99 延迟、错误类别、Agent 排行、UTC 日趋势与最近错误摘要。`/api/analytics` 和 `/api/analytics/cost` 要求登录，普通用户仅能查看自己及系统默认 Agent；全局服务商分析与 `/api/gateway/status` 仅管理员可访问。SLO 巡检每 5 分钟随调度器执行，相同 `signal + window` 的未恢复告警不会重复创建。

`src/lib/token-optimization.ts` 在模型调用前将系统提示、当前用户消息和可选历史上下文构造成可排序片段，以必需性、优先级、相关性与新鲜度在作用域预算内选择内容。聊天调用基于当前请求识别高风险、创意、确定性和常规任务，分别选择保守、平衡、激进的预算档位；缓存归因键仅由智能体、策略版本和稳定系统前缀摘要派生。`token-optimization-service.ts` 按智能体策略、全局策略、内置默认策略的顺序解析预算，并将上下文摘要、估算节省、回退使用、质量状态、任务等级、压缩档位和缓存归因异步持久化。Hermes、群聊、工作流和子智能体共享基础规划；主预算无法容纳必需上下文时仅扩展到策略声明的回退预算。`/api/analytics/token-optimization` 按智能体可见范围查询指标，策略写入限管理员权限。

### 检索、配置缓存与请求观测

`src/lib/rag/hybrid-search.ts` 对候选文档建立词频、文档频率和长度索引，以内容指纹复用未变化文档的分词结果；索引按候选 ID 集合进行 60 秒 TTL 与 100 组容量限制，超过 200 个候选时不进入缓存。记忆检索先按 `agentId` 和扩展后的中英文词项取最多 100 条候选，再使用 BM25、重要性与访问时效统一排序；RAG 调用通过 `trackAccess: false` 避免检索本身改写记忆访问计数。知识检索保留当前智能体与 `agentId=null` 的全局共享范围，并扩大候选集后重排，避免仅按更新时间截断低相关结果。

`src/lib/provider-config-cache.ts` 仅缓存同一服务商 ID、同一密文解密后的明文 10 秒，密钥更新或删除时主动失效。`crypto.ts` 缓存 scrypt 派生密钥，避免重复执行高成本 KDF。`models.ts` 提供 60 秒定价缓存、同模型并发请求合并和写后失效；数据库不可用时的查询失败不会被当作有效空价格长期缓存。成本接口并行加载本次运行涉及的模型价格，并在模型与按天聚合之间复用结果，消除逐日循环中的重复定价查询。

`proxy.ts` 通过内部 `x-tagent-request-start` 请求头传递可信的进程内开始时间，`withApiMetrics()` 在响应返回前记录状态类、归一化路由和耗时；查询参数、资源 ID 与长动态段不会进入路径标签。指标覆盖分析、成本、网关、路由、服务商、定价和 `/api/metrics` 自身，为后续 P95 与错误率看板提供数据。多实例部署时，这些进程内指标仍需通过 OpenTelemetry 或共享指标后端汇聚。

`src/lib/engineering-harness.ts` 提供风险分级工程流程：低风险改动从实现阶段开始，标准和高风险改动依次经过需求、设计、实现和验证。每个必经阶段同时要求工件路径和工具事件，阶段推进失败会返回明确原因；状态事件可用于后续接入持久化审计与门禁。

`src/lib/agent-factory.ts` 通过 `resolveModel()` 和统一的 `chatCompletion()` 生成受类型白名单约束的智能体人格设计；`agent-factory-shared.ts` 保持前端可安全导入的提示词组装与建议数据。`/api/agent-factory` 仅向已登录用户提供领域、场景建议和设计生成能力，前端预览确认后复用既有 `/api/agents` 与技能关联接口创建智能体，模型解析、授权和智能体归属规则保持一致。

### 工程化扩展能力（耐久性、会话压缩、检索与隔离）

- **工作流持久化检查点与断点续跑（`src/lib/workflow-engine.ts`）**：`WorkflowRun` 维护 `status`、`resumable` 与 JSON `checkpoint`（含 `completedNodeIds`、`outputs`、`stepByNodeId`、`totalTokens`）。每次波前层执行完毕即持久化层检查点；通过 `resumeWorkflowRun()` 或 `POST /api/workflows/runs/[id]/resume` 恢复时跳过已完成节点，直接复用已有输出继续执行。
- **确定性会话压缩（`src/lib/execution/session-compaction.ts`）**：在 `hermesChat` 与 `hermesChatStream` 进入上下文编译前，若对话历史超过预算触发阈值（默认 `48,000 * 0.7` 字符），折叠较早消息为确定性摘要并提取文件路径与决策钉点（Pinned Facts），同时保留 `system` 消息、首条 `user` 消息与最近 `keepRecent` 条消息，并带防膨胀护栏（摘要不短于被折叠内容时自动放弃压缩）。
- **常驻核心记忆块（`src/lib/memory-blocks.ts`）**：基于 `MemoryBlock` 模型按 `agentId + label` 维护版本化记忆块（`persona` / `user_prefs` / `active_project`），通过 `/api/agents/[id]/memory-blocks` 管理，并由 Context Compiler 注入 `stablePrefix`，避免在长会话压缩中丢失并维持 Prompt Cache 命中。
- **延迟工具检索与 MCP 2025 双向交互（`src/lib/tools.ts` · `src/lib/mcp-v2/`）**：新增内置工具 `tool_search`（`searchAvailableTools`）按关键词检索内置与 MCP 工具，降低每轮系统提示膨胀；`McpV2Client` 在 stdio 传输中支持处理服务端主动发起的 JSON-RPC 请求（`onServerRequest`，覆盖 `elicitation / sampling`）。
- **BM25 混合重排与评估回放门禁（`src/lib/rag/hybrid-search.ts` · `src/lib/evolution/replay-runner.ts`）**：`KnowledgeBaseRetriever` 使用单遍 BM25 + 重要性 + 时效衰减（`hybridRank`）重排检索候选；`runEvaluationReplay()` 配合 `POST /api/agents/[id]/evaluation/replay` 重放历史评估案例并按 `contains` / `not_contains` / `regex` / `max_tokens` / `max_latency_ms` 输出回归得分。
- **受约束 RSI 闭环（`src/lib/evolution/`）**：`evaluation-dataset.ts` 负责反馈脱敏与冻结样本；`curriculum.ts` 选择最弱类别；`run-executor.ts` 执行基线与候选对照评测；`types.ts` 执行多目标门禁；`release-controller.ts` 与 `agent-config.ts` 完成审批、完整快照和回滚补偿。该闭环仅修改受白名单约束的智能体配置，不修改代码、工具、模型权重或安全策略。
- **HTTP 远程代码沙箱（`src/lib/sandbox-remote.ts`）**：实现 E2B 风格 HTTP 沙箱网关客户端 `RemoteSandboxProvider`；配置 `REMOTE_SANDBOX_URL` 后自动注册到 `sandbox-provider.ts`（优先级 `firecracker → docker → remote → local`），未配置或不可用时自动降级本地受限沙箱。

---

## 📊 可观测性架构

```
┌─────────────────────────────────────────────┐
│              请求生命周期                      │
├─────────────────────────────────────────────┤
│                                             │
│  请求进入 → withRequestTracking()            │
│              │                              │
│              ├─ 生成 requestId              │
│              ├─ 注入 AsyncLocalStorage      │
│              │                              │
│              ▼                              │
│  ┌─────────────────┐  ┌─────────────────┐  │
│  │  logger.ts      │  │  metrics.ts     │  │
│  │  结构化日志      │  │  指标采集        │  │
│  │  JSON/彩色双模式 │  │  请求数/响应时间 │  │
│  └────────┬────────┘  └────────┬────────┘  │
│           │                    │            │
│           ▼                    ▼            │
│  ┌─────────────────────────────────────┐   │
│  │       /api/health (公开)             │   │
│  │  数据库检查 · 内存检查 · 运行时检查   │   │
│  └─────────────────────────────────────┘   │
│                                             │
│  ┌─────────────────────────────────────┐   │
│  │       /api/metrics (需登录)          │   │
│  │  请求数 · 错误率 · 响应时间分布      │   │
│  │  内存使用 · 路径计数 · 运行时间      │   │
│  └─────────────────────────────────────┘   │
│                                             │
└─────────────────────────────────────────────┘
```

---

## 🌐 多租户架构

```
┌─────────────────────────────────────────────┐
│                 请求入口                      │
│              X-Tenant-ID header              │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│         extractTenantId(req)                 │
│  1. X-Tenant-ID header                       │
│  2. ?tenantId=xxx 查询参数                   │
│  3. 默认租户 'default'                       │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│      runWithTenant(context, fn)              │
│  AsyncLocalStorage 注入租户上下文             │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│      Prisma Middleware (createTenantMiddleware)│
│  自动为以下模型注入 tenantId：                │
│  · Agent · Conversation · Task · Workflow    │
│  · GroupConversation · Skill · McpServer     │
│  · ToolGuardRule · TaskLoop                  │
│                                              │
│  findMany: where.tenantId = current          │
│  create:    data.tenantId = current          │
│  update:    where.tenantId = current         │
│  delete:    where.tenantId = current         │
└─────────────────────────────────────────────┘
```

工作流 API 在创建、更新和执行阶段校验智能体与工作流的创建者；运行历史、运行详情、提及候选和定时任务按当前用户可见范围查询。Hermes 将对话用户上下文传入工作流解析和执行层，使工作流名称解析仅访问该用户资源与系统默认资源。

---

## 🔄 数据库双模式

```
┌─────────────────────────────────────────────┐
│            DATABASE_URL 环境变量              │
└──────────────────────┬──────────────────────┘
                       │
           ┌───────────┴───────────┐
           │                       │
    postgresql://           file:./prisma/dev.db
           │                       │
           ▼                       ▼
┌──────────────────┐    ┌──────────────────┐
│  PostgreSQL 模式  │    │   SQLite 模式    │
│                  │    │                  │
│  · 连接池         │    │  · 单文件        │
│  · 行级安全       │    │  · 开发友好      │
│  · 生产推荐       │    │  · 零配置        │
│                  │    │                  │
│  schema.postgres │    │  schema.prisma   │
│  ql.prisma       │    │                  │
└──────────────────┘    └──────────────────┘
```

---

## 🧩 技能生态架构

```
┌─────────────────────────────────────────────┐
│            skills-catalog.ts                 │
│         54 个技能定义（元数据）               │
├─────────────────────────────────────────────┤
│                                             │
│  ┌─────────────┐  ┌─────────────┐          │
│  │ 核心必装(72) │  │ 推荐(264)   │          │
│  │  · autopilot│  │  · ultra-qa │          │
│  │  · ralph    │  │  · ccg      │          │
│  │  · ultrawork│  │  · learner  │          │
│  └─────────────┘  └─────────────┘          │
│                                             │
│  ┌─────────────┐  ┌─────────────┐          │
│  │ 可选(15)    │  │ 内置(4)     │          │
│  │  · aws-cli  │  │  · research │          │
│  │  · gcloud   │  │  · review   │          │
│  │  · sentry   │  │  · writing  │          │
│  └─────────────┘  └─────────────┘          │
│                                             │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│              skills.ts (运行时)               │
│         从 DB 加载 + 从 catalog 匹配          │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│           hermes.ts (执行时)                  │
│      根据技能定义构建系统提示                  │
└─────────────────────────────────────────────┘
```

---

## 🚀 CI/CD 流水线

```
┌─────────────────────────────────────────────┐
│              GitHub Push / PR                │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│              Job: test                       │
│  · Node.js 20.x / 22.x 矩阵                 │
│  · npm ci                                    │
│  · npx vitest run --coverage                 │
│  · 上传 coverage artifact                    │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│              Job: build                      │
│  · npm run build                             │
│  · 验证 Next.js 生产构建                     │
│  · 上传 build artifact                       │
└──────────────────────┬──────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────┐
│              Job: security                   │
│  · npm audit (漏洞扫描)                      │
│  · gitleaks (密钥泄露扫描)                   │
│  · 生成 SARIF 报告                           │
└─────────────────────────────────────────────┘
```

---

## 📈 性能优化策略

| 策略 | 实现 | 效果 |
|------|------|------|
| **LRU 缓存** | TTL + LRU 淘汰 + 命中率统计 | 减少重复计算 |
| **真流式输出** | token-by-token SSE 透传 | 首字延迟 <500ms |
| **cron 跳跃算法** | 字段级跳转替代逐分钟扫描 | CPU 占用降低 90% |
| **连接池** | PostgreSQL connection_limit | 并发能力提升 |
| **分页 API** | parsePagination + buildPaginatedResponse | 大数据集可控 |
| **AsyncLocalStorage** | 请求追踪零开销 | 无额外序列化 |

---

## 🔮 未来架构演进

### v7.2.0 - v7.7.0（已发布）
- v7.2.0：Think 流式折叠 + 群聊 SSE + 常量集中 + 文件限制 + 代码拆分 + 测试补全
- v7.3.0：Pi-Agent 自我进化 + 记忆/做梦模块激活
- v7.4.0：整体 Review 修复（版本统一、硬编码清理、死代码删除、模块拆分等）
- v7.5.0：Chat 体验升级（对标 DeepSeek/飞书/Trae）+ 模块关联打通 + 一致性对齐
- v7.5.1：彻底清理硬编码 glm-4.6 + provider 状态修复 + fetch failed 中文提示 + 工作空间文件归档
- v7.6.0：对话状态显示修复 + 消息操作（复制/重发/终止）+ MiniMax-M3 内置模型
- v7.6.1：resolveModel 统一模型 fallback + sidebar 显示模型名称 + done 事件解阻塞
- v7.7.0：hermes 运行时 thinking 支持 + 流式平滑滚动 + 开发门禁 + 一键优化改进覆盖 + 知识库隔离 + 对话中切换模型
- v7.7.1：门禁全量排查修复（13 项违规闭环：SSE error 补 done、searchKnowledge 隔离、pi-evolution refactor 接入、agents route resolveModel）
- v7.8.0：执行闭环 + 记忆治理（validateReply 结果验证、失败重试降温度、sedimentExperience 经验沉淀、Jaccard 去重、时间衰减遗忘、防污染校验）
- WebSocket 实时通信（规划中）
- PWA 离线支持（规划中）

### v8.0.0（规划中）
- 分布式部署：Kubernetes + Helm
- Prometheus + Grafana 监控
- Redis 分布式缓存
- 消息队列（RabbitMQ / Kafka）
- 真正的 WASM 沙箱（Wasmtime / wasmer）

---

## 📚 相关文档

- [README.md](./README.md) — 项目简介
- [CHANGELOG.md](./CHANGELOG.md) — 更新日志
- [CONTRIBUTING.md](./CONTRIBUTING.md) — 贡献指南
- [docs/RSI.md](./docs/RSI.md) — 受约束 RSI 闭环设计与运维手册
- [SCALE OS](https://scale-os.hongmaple.top/) — 方法论参考

---

*Built with Heart and AI · T-agent v8.1.4*
