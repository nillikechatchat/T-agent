<div align="center">

# ⚡ T-agent

### MoonBit 确定性验证驱动 · 下一代企业级自主进化 AI 智能体平台

*Deterministic Verification · 4-Stage Execution Kernel · Wavefront DAG Orchestration · Constrained Auditable RSI · Outcome-Driven Memory Learning*

[![Version](https://img.shields.io/badge/Version-v8.1.4-10b981?style=for-the-badge)](https://atomgit.com/hongjianjian/T-agent)
[![MoonBit](https://img.shields.io/badge/MoonBit-Deterministic_Core-7c3aed?style=for-the-badge)](https://www.moonbitlang.com)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x_Strict-2563eb?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org)
[![Tests](https://img.shields.io/badge/tests-1372%20passed-brightgreen?style=for-the-badge&logo=vitest)](https://atomgit.com/hongjianjian/T-agent)
[![License](https://img.shields.io/badge/License-MIT-0ea5e9?style=for-the-badge)](https://atomgit.com/hongjianjian/T-agent)

**[** [架构总览](#-系统全景架构) **·** [五大技术突破](#-五大核心技术突破) **·** [智能路由与模型发现](#-智能路由负载与远程模型拉取) **·** [快速开始](#-快速开始) **·** [工程质量门禁](#-工程验证与开发命令) **]**

> 📦 代码仓库：[https://atomgit.com/hongjianjian/T-agent](https://atomgit.com/hongjianjian/T-agent) · 💼 商业化部署：[COMMERCIAL.md](COMMERCIAL.md) · 🚀 部署指南：[DEPLOY.md](DEPLOY.md)

</div>

---

## 🌟 设计哲学：从「提示词自律」走向「确定性物理约束」

> **“Don't trust LLM self-discipline; enforce deterministic boundaries.”**
> 传统 Agent 框架试图通过堆砌长篇 Prompt 祈求大模型“遵守规则”；**T-agent** 采用 **MoonBit 确定性验证内核 + TypeScript 四阶段治理管道** 的混合双内核架构，在状态流转、工具调用、多路路由与回合验收的每一个关键切面实施零妥协的物理级工程约束。

| 演进维度 | 传统 Prompt 驱动型 Agent | ⚡ T-agent 确定性混合内核架构 |
| :--- | :--- | :--- |
| **核心执行架构** | 单体大循环，上下文、工具与后置副作用耦合 | **四阶段执行内核**（Context Compiler → Budget Planner → Governed Tool Gateway → Post-Turn Pipeline） |
| **状态与安全边界** | 依赖 Prompt 软约束，易越权或陷入死循环 | **MoonBit 确定性验证器**：7 态 FSM 强约束 + 9 大行为检测器 + Loop 收敛阻断 |
| **工具调用风险分析** | 仅依赖零散正则，缺少统一风险分级 | **MoonBit 工具风险建议**：路径穿越、敏感文件、破坏命令与凭据外泄统一评分，先观测后启用阻断 |
| **多模型调度机制** | 静态绑定单一模型，通道故障或限流即报错 | **MoonBit 智能路由负载均衡**：实时采集延迟/成功率/成本，自动打分选路与跨厂商无感容灾（Failover） |
| **多智能体协同** | 串行拓扑排队执行，端到端耗时随节点线性膨胀 | **Wavefront DAG 波前并行编排**：Kahn 拓扑分层 + 同层 `Promise.all` 并行扇出 + 结构化子智能体契约 |
| **自我进化闭环** | 依赖人工手动打标，轨迹数据沉睡或缺乏发布约束 | **受约束、可审计、可回滚的 RSI 闭环**：反馈脱敏 → 冻结评测集 → 基线/候选隔离回放 → 质量/安全/预算门禁 → 管理员审批发布与完整回滚 |

---

## 🏛️ 系统全景架构

```mermaid
flowchart TB
    subgraph UI["🖥️ 交互与观测视图层 (React 19 · Next.js 16 · Tailwind 4)"]
        SPA["13 大工作台视图 · Zustand 状态总线"]
        StreamUI["SSE 真流式对话 · Think 思维链折叠 · Mermaid / A2UI 渲染"]
        AnalyticsUI["实时数据中心 · 路由负载健康监控 · Token 与成本精细化账单"]
    end

    subgraph Kernel["⚙️ 四阶段执行内核 (src/lib/execution)"]
        S1["Stage 1 · Context Compiler<br/>多源并发编译 · MemoryBlock 稳定前缀"]
        S2["Stage 2 · Adaptive Budget Planner<br/>MC 复杂度分级 · Prompt Cache · 动态轮次预算"]
        S3["Stage 3 · Governed Tool Gateway<br/>前置物理拦截 · HITL 风险快照 · MCP v2 流式执行"]
        S4["Stage 4 · Post-Turn Pipeline<br/>确定性验证 · 代码归档 · 经验沉淀 · Harness 进化"]
        S1 --> S2 --> S3 --> S4
    end

    subgraph MoonBit["🦀 MoonBit 确定性计算与验证内核 (moonbit/constraint)"]
        MB_FSM["7 态 FSM 状态机 & 9 大行为检测器"]
        MB_Verifier["Output Verifier 回复质量验证 & Loop 收敛检测"]
        MB_DAG["Wavefront DAG 波前拓扑分层规划器"]
        MB_Router["Smart Load Balancer 多策略智能路由评分引擎"]
        MB_ToolSafety["Tool Call Risk Analyzer 路径 / 敏感文件 / 破坏操作 / 外泄"]
    end

    subgraph Infra["🌐 模型路由、记忆与协议生态层"]
        Discovery["Provider Discovery<br/>6 大预设 · /models 一键拉取 · 实时测速"]
        Memory["分层记忆与梦境引擎<br/>5 类记忆 · 4 种梦境 · 前瞻记忆触发"]
        Protocols["开放协议栈<br/>MCP 19 预置服务 · A2A AgentCard · Matrix 联邦通信"]
    end

    UI --> Kernel
    Kernel <--> MoonBit
    Kernel --> Infra
```

---

## 🚀 五大核心技术突破

### 1. 四阶段确定性执行内核（4-Stage Execution Kernel）

我们将传统的单体对话循环彻底解耦为具备完整可观测性与治理边界的四阶段流水线（`src/lib/execution/`）：

```mermaid
sequenceDiagram
    autonumber
    participant User as 用户 / 上游 Agent
    participant S1 as Stage 1: Context Compiler
    participant S2 as Stage 2: Budget Planner
    participant S3 as Stage 3: Tool Gateway
    participant MB as MoonBit 确定性内核
    participant S4 as Stage 4: Post-Turn Pipeline

    User->>S1: 发起请求 (agentId 严格隔离)
    S1->>S1: 组装 Identity / Memory / RAG / Skills / EvolvedSkills (9 源遥测)
    S1->>S2: 输出 CompiledContext + SourceReport
    S2->>S2: 评估会话复杂度 (simple~very_complex) & 分配 Token 预算与 PromptCacheKey
    S2->>MB: 请求 selectOptimalRoute 智能路由选路
    MB-->>S2: 返回最优健康服务商节点 + 备选容灾队列
    S2->>S3: 进入流式 ReAct & 工具调用循环
    S3->>MB: 前置执行 Overreach / BruteForce / Loop 物理检测
    MB-->>S3: 校验通过 / 触发高危阻断或 HITL 人工审批快照
    S3->>S4: 流式输出完成 (yield done)
    S4->>MB: 调用 verifyReply & evaluateHarnessTrajectory
    MB-->>S4: 返回确定性质量评分 + 领域分类 + 双通道工程证据
    S4->>S4: 异步归档代码产物、沉淀失败经验、推进 EvoSkill 自进化飞轮
```

- **Stage 1 · 多源上下文编译器（`context-compiler.ts`）**：并发编排系统提示、常驻核心记忆块（`MemoryBlock`）、运行时人格、长期/短期记忆、前瞻记忆、知识库 RAG（BM25 混合检索 `hybridRank`）、同标签跨智能体共享记忆、静态技能与已进化技能，并将常驻块注入 `stablePrefix` 以最大化 KV-cache 命中。
- **Stage 2 · 自适应复杂度与预算规划器（`budget-planner.ts`）**：基于 MC 记忆增长论文实现对话复杂度四级自适应（`simple` / `moderate` / `complex` / `very_complex`），动态分配最大工具轮次（8～25 轮）、压缩策略与稳定 `promptCacheKey`。
  - **长会话结构化压缩（`session-compaction.ts`）**：当会话历史接近预算上限时，确定性折叠较早消息、提取文件路径与决策钉点（Pinned Facts），并内置防膨胀护栏。
- **Stage 3 · 治理型工具执行网关（`tool-executor.ts`）**：每次工具执行前经过 MoonBit 物理约束检测与 HITL（Human-in-the-Loop）四级风险评估；高危操作自动生成执行快照并挂起等待人工审批，全程输出 OpenTelemetry Span。
  - **延迟工具检索 & MCP 2025 双向交互**：内置 `tool_search` 按需检索工具定义避免提示膨胀；`mcp-v2` 支持服务端发起的 `elicitation / sampling` 请求处理；代码沙箱支持 Firecracker / Docker / Remote HTTP (`RemoteSandboxProvider`) / Local 四级降级。
- **Stage 4 · 回合后置生命周期管道（`post-turn-pipeline.ts`）**：严格遵守流式完整性（在 `done` 事件后异步执行），完成 MoonBit 回复质量验证、代码块语义化自动归档、失败经验向知识库自动晋升，以及 Pi / Harness 技能进化。
  - **回归回放门禁（`replay-runner.ts`）**：支持通过 `POST /api/agents/[id]/evaluation/replay` 重放历史评估案例并按确定性断言（`contains` / `regex` / `max_tokens` / `max_latency_ms`）输出回归报告。

---

### 2. MoonBit 确定性验证与物理约束引擎（`moonbit/constraint/`）

核心纯计算与规则校验模块全部使用 **MoonBit** 编写并编译为零依赖的高性能 JS Target，兼顾函数式代数数据类型（ADT）的模式匹配安全性与毫秒级执行性能：

| MoonBit 内核模块 | 源码文件 | 核心职责 |
| :--- | :--- | :--- |
| **7 态有限状态机** | `moonbit/constraint/fsm.mbt` | 强制校验 `idle` → `thinking` → `acting` → `observing` → `responding` → `done` / `error` 合法状态跃迁 |
| **9 大行为检测器** | `moonbit/constraint/detectors.mbt` | 实时拦截越权操作（`overreach`）、暴力重试（`brute-force`）、工具幻觉（`hallucination`）、死循环（`loop`）、偷懒短复（`laziness`）、Token 浪费（`token-waste`）、过早终止（`premature-termination`）、范围蔓延（`scope-creep`）与上下文丢失（`context-loss`） |
| **输出与收敛验证器** | `moonbit/constraint/verifier.mbt` | `verifyReply` 确定性检测假完成、工具失败隐瞒与未闭环建议；`evaluateLoopProgress` 阻断无进展循环 |
| **确定性文本指标** | `moonbit/constraint/text_metrics.mbt` | `estimateTokens` 统一跨语言 token 估算；`checkCommandSafety` 复用行为检测器与命令规则，供运行时在桥接就绪时优先调用 |
| **DAG 波前规划器** | `moonbit/constraint/harness.mbt` | `planWorkflowLayers` 一次扫描完成环路检测与拓扑波前分层；`evaluateHarnessTrajectory` 生成双通道证据 |
| **智能路由评分器** | `moonbit/constraint/router.mbt` | `selectOptimalRoute` 综合成功率、延迟、成本与负载均衡度，实现确定性选路与连续失败熔断 |

---

### 3. 智能路由负载与远程模型拉取（Smart Router & Model Discovery）

- **6 大主流服务商预设 + 一键远程模型拉取（`src/lib/provider-discovery.ts`）**
  - 内置 **DeepSeek 官方、SiliconFlow 硅基流动、OpenRouter、阿里云百炼 (DashScope)、智谱清言 (BigModel)、OpenAI 官方** 快捷预设。
  - 支持在新建/编辑弹窗或服务商卡片上一键请求远端 `${baseUrl}/models` 接口，自动识别模型 ID、美化名称与输入/输出单价（元/百万 Tokens），支持搜索筛选、勾选导入与连通性延迟测速（ms）。
- **MoonBit 4 策略智能路由与跨服务商自动容灾（`src/lib/protocol-stack/route-engine.ts`）**
  - 支持虚拟路由模型标识：`route:auto`（自动识别任务场景并负载均衡）、`route:code`（代码研发池）、`route:research`（深度调研池）。
  - 支持 4 种实时路由负载策略切换：
    1. `weighted_score`：**MoonBit 综合智能评分**（成功率 35% + 优先级 25% + 响应延迟 20% + 负载均衡 15% + 成本 10%）
    2. `latency_first`：**最低延迟优先**（优先调度近期响应最快的健康通道）
    3. `cost_first`：**最低成本优先**（在健康通道中优选 Token 单价最低的模型）
    4. `round_robin`：**加权负载均衡**（动态平摊各通道调用占比，规避单一服务商 429 限流）
  - **无感故障转移（Failover）**：当某服务商连续失败达到阈值自动进入熔断降级状态；主节点调用异常时，`src/lib/llm.ts` 自动切换至次优健康节点完成请求。
  - **运行时流量治理**：按智能体与平台全局设置分钟级 RPM、并发槽位和连续失败熔断；可选 24 小时 Token / 成本预算，预算存储检查异常时 fail-open，避免监控数据库故障拖垮对话。
  - **网关可观测性**：统一记录模型调用指标，聚合 P50/P95/P99 延迟、错误率、错误分类、每日趋势、热点智能体与最近异常；`GET /api/gateway/status` 为管理员提供实时并发、窗口余量和熔断状态。

---

### 4. Wavefront DAG 多智能体并行编排与自进化 Harness

- **DAG 波前并行扇出 & 持久化断点续跑（Wavefront Fan-out / Fan-in + Checkpoints）**：`src/lib/workflow-engine.ts` 调用 MoonBit `planWorkflowLayers` 将有向无环图拆解为可并行的拓扑波前层（`layers: string[][]`），同层节点使用 `Promise.all` 并行执行并在层边界持久化 `WorkflowRun` 检查点，支持中断后通过 `resumeWorkflowRun` / `POST /api/workflows/runs/[id]/resume` 跳过已完成节点续跑。
- **结构化子智能体契约（Subagent Contract）**：父智能体委派子任务时自动封装【核心任务 + 执行边界 + 验收标准】结构化契约（`buildSubagentContractPrompt`），杜绝子 Agent 越界操作。
- **双通道证据与自动进化闭环**：每次交互后自动识别领域分类（`code_review` / `debugging` / `api_design` / `research` / `writing` / `general`），依据确定性验证得分自动打标 `positive` / `negative` 并记录 `artifact + event` 双通道工程证据，持续驱动 `EvoSkill` 技能提炼与回归验证。

### 5. 受约束、可审计、可回滚的 RSI 闭环

- **反馈数据集**：执行轨迹反馈、用户纠正、手动失败样本与 Pi 自动评分统一进入脱敏的待确认候选；人工确认断言与风险级别后才冻结为 `EvaluationCase`，不会直接改写线上配置。
- **基线/候选对照评测**：课程选择器从冻结样本中选取最弱类别；基线与候选在隔离评测模式下逐案回放，仅允许候选覆盖 `personality` / `rules` / `temperature`，并持久化逐案 `EvolutionEvaluation` 证据。
- **质量安全预算门禁**：最小样本数、目标得分相对基线提升、历史回归与高风险安全样本 100% 通过、延迟/Token 回退上限、模型调用与时间窗口预算、策略守卫与基线漂移检测共同决定候选是否可进入审批。
- **审批发布与回滚**：门禁通过仅生成 `pending_approval` 发布项；管理员审批后创建完整 `AgentVersion` 快照，支持一键回滚、失败补偿与操作人审计备注。详细设计、API 与论文依据见 [`docs/RSI.md`](./docs/RSI.md)。
- **结果驱动的记忆学习**：执行轨迹仅保存实际注入提示词的记忆 ID、来源、排名和归一化归因权重；用户“有用 / 有问题 / 已纠正”反馈按权重更新 `helpfulCredits` / `harmfulCredits`，经 Beta 平滑后温和影响后续混合排序、强化、降权与遗忘保护。反馈可修改且不会重复累加，共享记忆与跨智能体证据不能越权修改；明确纠正会脱敏并按轨迹幂等沉淀为偏好。详见 [`docs/MEMORY_LEARNING.md`](./docs/MEMORY_LEARNING.md)。

---

## 📊 平台能力与生态规模

| 能力域 | 核心指标与技术实现 |
| :--- | :--- |
| **前端工作台** | **14 大核心视图**（仪表盘、智能体管理、流式对话、Personal Agent 工作台、DAG 工作流画布、任务中心、技能中心、知识库、独立工作空间、记忆与梦境、AI 资讯流、数据中心、用户管理、平台设置） |
| **记忆与认知治理** | **5 类记忆** + **前瞻记忆** + **4 种离线梦境** + Jaccard 去重 + 遗忘曲线 + **反馈归因效用排序 / 幂等审计 / 正向证据遗忘保护** |
| **开放协议与工具链** | **12 个内置工具** + **19 个预置 MCP 服务器** + **56 项技能目录** + **7 种运行时适配**（内置 + Hermes / OpenClaw / Kimi-Code / MiniMax-Code / MiMo-Code / Atom-Code） |
| **全链路可观测与计费** | OpenTelemetry 标准 Span 树 + SLO 去重告警与定时巡检 + Token 预算压缩审计 + **网关分位延迟/错误归因/熔断监控与模型级成本账单** |
| **企业级安全防线** | Session + TOTP 两步验证 · **全量写操作强制 CSRF 校验** · 不可伪造的客户端 IP 限流 · AES-256-GCM 密钥加密 · SSRF 内网防护 · 19 类高危 Shell 拦截 · ToolGuard 规则引擎 · `createdBy` / `agentId` 数据隔离 |
| **数据保护** | 管理员可一键备份数据库、工作空间与上传文件（SQLite 在线一致性快照），恢复前自动生成回退快照 |
| **自动化测试覆盖** | **198 个 Vitest 测试套件（1372 项测试）+ 58 项 MoonBit 内核测试全部通过；TypeScript 与生产构建通过** |

---

## 🛠️ 快速开始

### 1. 环境要求

- **Node.js** `>= 20.x`（推荐使用 npm 或 bun）
- **MoonBit Toolchain**（用于编译 `moonbit/` 确定性内核）

### 2. 克隆与启动

```bash
# 1. 克隆仓库
git clone https://atomgit.com/hongjianjian/T-agent.git
cd T-agent

# 2. 安装依赖
npm install

# 3. 配置环境变量并初始化数据库
cp .env.example .env
npx prisma db push

# 4. 启动开发服务器（自动编译 MoonBit 内核并启动 Next.js）
npm run dev
```

启动后浏览器访问 **[http://localhost:19981](http://localhost:19981)**：
- 首次启动自动创建管理员账号 `admin`（初始密码读取自 `.env` 中的 `ADMIN_PASSWORD`，若未设置则会在控制台打印随机生成的初始密码）。
- 登录后前往 **「平台设置 → 自定义 OpenAI 兼容服务商」**，点击任意预设模板（如 DeepSeek / SiliconFlow / OpenRouter），填入 API Key 并点击 **「从服务端拉取模型」** 即可一键启用。

### 3. Docker 容器化部署

```bash
docker compose up -d
```

Compose 会在未配置 `ENCRYPTION_KEY` 时自动生成 48 字节随机密钥，并持久化到 `./data/encryption.key`，避免生产启动失败或误用示例密钥。直接部署时仍建议显式配置该变量。

### 4. API 访问令牌（自动化集成）

登录后进入「设置 → 账号安全 → API 访问令牌」创建令牌（可选只读/读写、30/90/365 天或长期有效）。令牌只保存 SHA-256 摘要，明文仅创建时显示一次；服务端按 `Authorization: Bearer <token>` 鉴权，写操作需要「读写」权限，角色为 `viewer` 的账号仍保持只读。

```bash
curl -H "Authorization: Bearer $TAGENT_TOKEN" http://localhost:19981/api/agents

# 创建会话后向指定会话发送消息
curl -X POST -H "Authorization: Bearer $TAGENT_TOKEN" -H "Content-Type: application/json" \
  -d '{"agentId":"<agentId>","title":"收件箱总结"}' \
  http://localhost:19981/api/conversations
curl -X POST -H "Authorization: Bearer $TAGENT_TOKEN" -H "Content-Type: application/json" \
  -d '{"content":"帮我总结今天的收件箱"}' \
  http://localhost:19981/api/conversations/<conversationId>/messages
```

---

## 📂 目录结构

```
T-agent/
├── moonbit/                        # 🦀 MoonBit 确定性计算与验证内核
│   ├── constraint/
│   │   ├── fsm.mbt                 # 7 态 Agent 运行状态机
│   │   ├── detectors.mbt           # 9 大行为异常检测器与风险评分
│   │   ├── verifier.mbt            # 回复质量确定性验证 & 工具循环收敛评估
│   │   ├── harness.mbt             # Wavefront DAG 波前拓扑分层 & 轨迹评估器
│   │   ├── router.mbt              # 多策略智能路由负载均衡与熔断评分器
│   │   ├── tool_safety.mbt         # 工具调用风险分级与审批建议（ advisory-only ）
│   │   └── constraint_test.mbt     # MoonBit 单元测试套件
│   └── cmd/main/main.mbt           # JS Target 桥接导出入口
├── src/
│   ├── app/api/                    # 110+ REST & SSE 流式 API 路由
│   ├── components/views/           # 13 大核心业务视图与可视化组件
│   └── lib/
│       ├── execution/              # ⚙️ 四阶段执行内核 (Compiler / Planner / Executor / Post-Turn / Compaction)
│       ├── constraint/             # MoonBit 运行时桥接与异步 Hook 编排器
│       ├── evolution/              # 自主进化课程、评估数据集、策略守卫与 Replay 回放门禁
│       ├── protocol-stack/         # 智能模型路由引擎、A2A AgentCard、审计与成本追踪
│       ├── harness-evolution/      # 轨迹脱敏采集、EvoSkill 技能提炼、记忆重平衡
│       ├── rag/                    # Agentic RAG 多源检索器与 BM25 混合重排 (hybrid-search)
│       ├── memory-blocks.ts        # Letta 风格可版本化常驻核心记忆块
│       ├── provider-discovery.ts   # 服务商预设模板与远程 /models 自动发现
│       ├── sandbox-remote.ts       # E2B 风格 HTTP 远程沙箱提供者
│       ├── workflow-engine.ts      # 基于 MoonBit 波前分层的并行 DAG 工作流引擎
│       ├── engineering-harness.ts  # 双通道工程证据流转与子智能体调用契约
│       ├── hermes.ts               # Hermes 流式编排主入口
│       └── llm.ts                  # 统一多模型路由、自动 Failover 与 SSE 流式网关
├── prisma/schema.prisma            # 74 个领域数据模型 (SQLite / PostgreSQL)
├── docs/RSI.md                     # 受约束 RSI 闭环设计、门禁、API 与论文依据
├── tests/                          # 198 个测试文件 / 1372 项自动化单元测试
└── ARCHITECTURE.md                 # 深度架构设计文档
```

---

## 🧪 工程验证与开发命令

```bash
# MoonBit 内核检查、测试与构建
npm run moonbit:check    # MoonBit 静态类型检查 (--deny-warn)
npm run moonbit:test     # 运行 MoonBit 内核单元测试
npm run moonbit:build    # 编译生成 MoonBit JS Release 产物

# 全栈开发与验证
npm run dev              # 启动开发服务器 (0.0.0.0:19981)
npm test                 # 编译 MoonBit 并运行全部 1372 项 Vitest 测试
npx tsc --noEmit         # TypeScript 严格类型检查
npm run build            # 生产环境构建
```

---

## 🗺️ 版本演进里程碑

| 版本 | 核心演进主题 |
| :--- | :--- |
| **v5.0** | OTP 二次认证 + Hermes SDK + Matrix 联邦通信 + 定时任务调度 |
| **v6.0** | ReAct 循环 + Cognitive Rails + Skills 技能体系 + MCP 协议 + ToolGuard |
| **v7.1** | SCALE OS 融合 · 物理约束引擎 + 9 大反惰性检测器 + 生态市场 |
| **v7.3** | Pi-Agent 自我进化 + 5 类分层记忆与 4 种离线梦境引擎激活 |
| **v7.8** | 跨智能体同标签 Shared Memory + TrustX 风险评分 + 前瞻记忆触发 |
| **v8.1** | **MoonBit 确定性验证内核 + 四阶段执行管道 + 波前并行 DAG + 智能路由负载均衡 + 远程模型拉取** |
| **v8.1.2** | **混合检索与中文召回优化 · 配置/定价/密钥派生缓存 · 成本聚合提速 · 工具风险分析与 HTTP 观测补全** |
| **v8.1.3** | **受约束、可审计、可回滚的 RSI 闭环 · 反馈数据集与隔离对照评测 · 质量/安全/预算门禁 · 审批发布与完整回滚 · 权限与可靠性加固** |
| **v8.1.4** | **越用越智能的结果驱动记忆学习 · 检索证据归因 · 反馈幂等冲销 · Beta 平滑效用排序 · 纠正偏好沉淀 · 遗忘保护与界面可观测性** |

---

## 📚 核心文档索引

| 文档 | 说明 |
| :--- | :--- |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | 系统分层架构、四阶段执行内核与 MoonBit 边界设计说明 |
| [`CHANGELOG.md`](./CHANGELOG.md) | 详细版本迭代记录 |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | 研发规范、门禁要求与贡献指南 |
| [`DEPLOY.md`](./DEPLOY.md) | 生产环境与容器化部署指南 |
| [`docs/RSI.md`](./docs/RSI.md) | 受约束、可审计、可回滚的 RSI 闭环：数据模型、门禁、API、安全边界与论文依据 |
| [`docs/MEMORY_LEARNING.md`](./docs/MEMORY_LEARNING.md) | 记忆反馈归因、信用分配、效用公式、幂等审计、隐私隔离与运维升级说明 |

---

## 📄 License

本项目基于 **MIT License** 开源 © 2025–2026 T-agent Contributors.

---

<div align="center">

### 🌟 如果 T-agent 对你的架构设计或智能体研发有所启发，欢迎点亮 Star！

[⭐ Star 本仓库](https://atomgit.com/hongjianjian/T-agent) · [🐞 提交 Issue](https://atomgit.com/hongjianjian/T-agent/issues)

</div>
