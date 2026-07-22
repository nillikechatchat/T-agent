# 研究驱动的 Pi 自我进化

Feature Name: research-guided-pi-evolution
Updated: 2026-07-22

## 描述

该设计将既有 `piEvolve()` 的对话后评分路径保留为轻量信号来源，并新增独立的进化运行管道。管道以智能体专属的冻结评测集验证候选配置，依据能力缺口选择训练目标，通过约束检查和发布策略限制配置变更，并将每一步持久化为可审计记录。

TTRL 提供“利用测试时经验优化行为”的方向，自进化课程研究提供“依能力缺口选择下一批训练样本”的方向。两项工作均为研究论文，系统将相关机制设计成可配置并由平台评测确认的能力。

首个版本采用安全优先的范围：候选配置仅包含人格、规则和温度参数；每个发布均需管理员审批；自动评分和用户反馈均先作为评测候选，管理员确认后才进入冻结评测集。工具权限、模型与知识库授权保持现有配置，进化运行不修改这些资源。

## 架构

```mermaid
flowchart TD
    A["完成的对话与反馈"] --> B["评测候选与脱敏"]
    B --> C["智能体专属评测样本"]
    C --> D["能力缺口分析"]
    D --> E["进化运行"]
    E --> F["候选配置生成"]
    F --> G["约束检查"]
    G --> H["冻结评测集执行"]
    H --> I["基线与候选比较"]
    I --> J["发布策略"]
    J --> K["当前智能体配置"]
    J --> L["审计与版本历史"]
```

`hermes.ts` 在对话完成后异步调用既有 Pi 评分，并将可用反馈提交给评测候选服务。独立调度器按频率和预算创建进化运行。进化运行不得阻塞 SSE 的 `done` 事件或消息持久化。

## 组件与接口

### Evaluation Dataset Service

- 接收自动评分和用户反馈，生成脱敏评测候选。
- 管理管理员确认后的评测样本与冻结评测集版本。
- 所有读写以 `agentId` 为作用域。

### Evolution Orchestrator

- 根据评测聚合数据选择能力缺口。
- 生成候选配置，执行评测，比较基线与候选结果。
- 强制候选、样本、调用和时间窗口预算。

### Candidate Policy Guard

- 在候选执行前解析人格与规则变更。
- 复用约束引擎和 Hook 策略生成准入结果。
- 记录拒绝规则与证据摘要。

### Release Controller

- 为每个通过门禁的候选创建待审批发布项。
- 发布时创建 `AgentVersion` 快照，并通过 `agent-config.ts` 原子更新配置文件。
- 支持针对任一发布版本的回滚。

### API 与 SSE

- `POST /api/agents/:agentId/evolution-runs`：由管理员创建手动进化运行。
- `GET /api/agents/:agentId/evolution-runs`：列出运行与聚合结果。
- `GET /api/evolution-runs/:id`：读取单次运行与评测证据。
- `POST /api/evolution-releases/:id/approve`：批准待审批发布项。
- `POST /api/agents/:agentId/evolution-rollbacks`：回滚已发布版本。
- 通知 SSE 使用既有授权路径发送 `evolution_run`、`evolution_release` 和 `evolution_rollback` 事件。

## 数据模型

| 模型 | 关键字段 | 说明 |
|---|---|---|
| `EvaluationCandidate` | `agentId`, `source`, `inputSummary`, `outcome`, `redactionStatus` | 待确认的评测来源 |
| `EvaluationCase` | `agentId`, `datasetVersion`, `category`, `assertions`, `riskLevel` | 可重复执行的评测样本 |
| `EvolutionRun` | `agentId`, `status`, `targetCategory`, `baselineVersion`, `budget` | 一次完整进化流程 |
| `EvolutionCandidate` | `runId`, `parentVersion`, `changeSummary`, `config`, `status` | 待验证配置 |
| `EvolutionEvaluation` | `candidateId`, `caseId`, `score`, `assertionResult`, `evidence` | 候选对评测样本的结果 |
| `EvolutionRelease` | `agentId`, `candidateId`, `status`, `approvedBy`, `publishedVersion` | 发布或审批记录 |

所有模型含创建与更新时间。含 `agentId` 的模型查询必须以 `agentId` 为边界；通过运行标识读取派生资源时，查询必须联接或校验该运行所属的智能体。

## 正确性属性

1. 发布完整性：每个已发布候选均具有通过的约束检查、冻结评测记录和对应 `AgentVersion` 快照。
2. 比较公平性：基线与候选在同一进化运行内使用相同评测集版本、模型解析规则和评分配置。
3. 租户隔离：任何用户只能通过具有管理权限的智能体访问进化资源。
4. 可回滚性：每个发布记录指向一个可恢复的版本快照。
5. 流式完整性：演化副作用只在对话 SSE `done` 事件发出后异步执行。
6. 可追溯性：运行状态、候选变更、门禁结果和发布决定形成可查询审计链。

## 错误处理

| 场景 | 行为 |
|---|---|
| 评测证据不足 | 结束进化运行并标记 `INSUFFICIENT_EVIDENCE` |
| 候选配置解析失败 | 标记候选 `INVALID` 并保存诊断摘要 |
| 约束检查拒绝 | 标记候选 `REJECTED_BY_POLICY` 并终止该候选 |
| 评测调用失败 | 标记运行 `FAILED`，保留已完成结果，不触发发布 |
| 预算耗尽 | 标记运行 `BUDGET_EXHAUSTED`，保存消耗明细 |
| 发布并发冲突 | 重新读取当前版本；基线版本变化时标记候选 `STALE` |

## 测试策略

- 单元测试：能力缺口排序、预算限制、候选准入、基线比较、发布策略和回滚决策。
- 集成测试：Prisma 数据隔离、API 授权、`AgentVersion` 创建、候选发布及回滚。
- 流式测试：验证 `done` 先于进化异步调度，且调度失败不影响已完成对话。
- 回归测试：固定评测集覆盖事实准确性、指令遵循、工具安全和租户边界。
- 属性测试：对任意跨智能体资源标识，访问服务仅返回授权智能体的数据。

## 实施影响

- `src/lib/pi-evolution.ts`：从直接改写配置演进为提交评测信号和调度受控运行。
- `src/lib/agent-config.ts`：提供候选配置验证、原子发布和版本恢复接口。
- `src/lib/hermes.ts`：保持 `done` 后异步调度，检查聊天视图 SSE 处理与通知契约。
- `src/lib/constraint/` 与 `src/lib/agent-hooks.ts`：为候选配置提供可调用的策略准入入口。
- `prisma/schema.prisma`：增加进化、评测和发布记录模型；迁移前需确认生产数据策略。
- `CHANGELOG.md` 与 `.monkeycode/docs/ARCHITECTURE.md`：实施时更新功能说明与版本变更记录。

## 参考资料

[^1]: [Test-Time Reinforcement Learning](https://arxiv.org/abs/2504.16084)，2025 年，访问于 2026-07-22。
[^2]: [Self-Evolving Curriculum for LLM Reasoning](https://arxiv.org/abs/2505.14970)，2025 年，访问于 2026-07-22。
[^3]: [`src/lib/pi-evolution.ts`](../../../src/lib/pi-evolution.ts)：当前对话评分、硬度选择和版本快照实现。
[^4]: [`src/lib/agent-config.ts`](../../../src/lib/agent-config.ts)：智能体人格、规则和工作区配置管理。
[^5]: [`ARCHITECTURE.md`](../../docs/ARCHITECTURE.md)：运行时、SSE、约束和 Pi 进化架构。
