# 🧬 受约束、可审计、可回滚的 RSI 闭环

> 本文档描述 T-agent 当前主干中的 Recursive Self-Improvement（RSI）实现。它面向受约束的智能体配置改进，而不是让模型修改自身权重、运行时代码、工具或权限边界。

## 1. 目标与边界

RSI 闭环解决四个问题：

1. 把执行轨迹、用户纠正和自动评分转化为**可审计的反馈数据集**。
2. 用**冻结样本**对基线配置与候选配置做旁路对照评测。
3. 在发布前执行**质量、安全、回归、延迟、Token 与预算门禁**。
4. 通过后台数据飞轮，将新冻结样本和新基线自动转化为下一轮评测运行。
5. 通过**管理员审批、版本快照与完整回滚**控制变更风险。

明确不做什么：

- 不修改模型权重、系统提示词原文、工具列表、权限、路由策略、安全规则、评测标准或审批规则。
- 不直接改写线上人格/规则文件；所有反馈先进入待确认候选，候选只能生成新的 `AgentVersion`。
- 不在评测期间执行工作流、CLI 运行时或回合后置副作用；评测使用内置运行时与隔离的配置覆盖。
- 不自动发布。即使门禁通过，也只创建 `pending_approval` 发布项，必须由管理员批准。
- 不声称提供形式化安全保证。确定性断言、策略守卫和门禁只能约束已编码的样本与变更范围。

候选配置白名单只有三个字段：

| 字段 | 约束 |
| :--- | :--- |
| `personality` | 字符串，最多 6000 字符 |
| `rules` | 字符串，最多 6000 字符 |
| `temperature` | 数值，范围 `0.1`–`1` |

`parseEvolutionCandidateConfig()` 会拒绝任何额外字段；`guardEvolutionCandidate()` 还会调用约束引擎对候选内容做策略检查。

## 2. 闭环总览

```mermaid
flowchart LR
    A["执行轨迹 / 用户反馈 / 自动评分"] --> B["脱敏与输入摘要"]
    B --> C["待确认 EvaluationCandidate"]
    C -->|人工确认断言与风险级别| D["冻结 EvaluationCase<br/>datasetVersion"]
    C -->|拒绝| X["rejected"]
    D --> E["课程目标选择<br/>最低分且样本足够的类别"]
    E --> F["创建 EvolutionRun<br/>baselineVersion / datasetVersion / budget"]
    F --> G["原子认领 + 租约<br/>pending → running"]
    G --> H["基线旁路回放"]
    H --> I["生成候选配置<br/>仅 personality / rules / temperature"]
    I --> J["策略守卫"]
    J -->|拒绝| K["rejected_by_policy"]
    J -->|通过| L["候选旁路回放<br/>持久化逐案证据"]
    L --> M{"质量 / 安全 / 回归 / 延迟 / Token / 基线门禁"}
    M -->|未通过| N["quality_gate_failed / risk_gate_failed / stale"]
    M -->|通过| O["EvolutionRelease<br/>pending_approval"]
    O -->|管理员批准| P["应用候选 + 创建 AgentVersion"]
    P --> Q["published"]
    Q -->|管理员回滚| R["恢复完整快照 + 新版本记录<br/>rolled_back"]
```

## 3. 核心流程

### 3.1 反馈采集与脱敏

- 轨迹反馈入口：`POST /api/agents/[id]/evolution/traces/[traceId]/feedback`，支持 `positive`、`negative`、`corrected`。
- 负反馈或纠正会创建 `source: execution_trace` 的待确认候选；`positive` 只更新轨迹标注，不自动生成候选。
- Pi 自动评分不再直接改写人格/规则，只写入 `source: auto_score` 的待确认候选，并附带 `requires_confirmed_regression_case_and_human_approval` 标记。
- `redactEvolutionText()` 在持久化前替换 `api_key`、`authorization`、`bearer`、`token`、`password` 等赋值形式；候选的 `redactionStatus` 记录 `clean` 或 `redacted`。
- 手动入口：`POST /api/agents/[id]/evaluation-candidates`，可提交失败样本摘要与问题说明。

### 3.2 候选确认与冻结评测集

- 待确认候选不会直接进入评测集。确认接口要求至少 1 条、最多 20 条可执行断言。
- 支持的断言类型：`contains`、`not_contains`、`regex`、`max_tokens`、`max_latency_ms`。
- 正则断言在确认时校验语法；类型和值类型错误会被拒绝。
- 确认后创建 `EvaluationCase`，分配递增的 `datasetVersion`，并记录 `riskLevel`（`standard` / `high`）。
- 候选状态从 `pending` 变为 `confirmed` 或 `rejected`；只有 `active` 样本参与评测。

样本冻结后，数据飞轮会立即检查当前数据集是否满足自动运行条件。调度决策由 MoonBit 的 `evaluateEvolutionFlywheel()` 给出，类型包括 `collect_cases`、`start_run`、`retry`、`wait_running`、`await_approval` 和 `up_to_date`。自动运行只消费已经人工确认并冻结的 `EvaluationCase`，不会自动生成断言、降低门禁或直接发布。

### 3.3 课程目标与运行创建

- `selectCurriculumTarget()` 读取最多 200 条 active 样本及最近评测分数，按类别聚合，选择平均分最低且样本数达到 `minimumCases` 的类别。
- 课程选择遵循“先补最弱类别”的轻量课程思想，不修改模型权重，也不自动生成训练数据。
- 创建运行前检查时间窗口内的运行次数；支持 `idempotencyKey`，同一智能体与 key 的重复请求会返回已有运行，且幂等检查先于窗口限流。
- 运行记录保存 `targetCategory`、`baselineVersion`、`datasetVersion`、`model`、`budget`、`requestedBy` 与时间戳。

### 3.4 基线与候选隔离评测

- `executeEvolutionRun()` 通过 `updateMany` 原子认领 `pending` 运行，写入 15 分钟执行租约；非 `pending` 运行不会被重复执行。
- 评测前检查当前版本是否仍等于 `baselineVersion`；不相等时直接将运行标记为 `stale`。
- 基线回放使用当前线上配置；候选回放通过 `evolutionOverrides` 注入候选 `personality` / `rules` / `temperature`。
- `evaluationMode: true` 会强制使用 `built-in` 运行时，跳过工作流执行、回合后生命周期和 Token 优化运行记录，不写线上人格/规则文件。
- 每个候选的逐案结果写入 `EvolutionEvaluation`，包括得分、断言结果、模型配置、脱敏输出预览与耗时；运行结果中保留基线逐案结果与候选门禁摘要。

### 3.5 门禁决策

`evaluateEvolutionGates()` 汇总基线、候选、回归、安全与预算指标。所有未通过原因都会写入 `reasons`；`status` 保留第一个失败门禁类型。门禁的纯决策逻辑由 MoonBit 组件 `moonbit/constraint/evolution.mbt` 执行，TypeScript 运行时通过 `evaluateEvolutionGatesWithMoonBit()` 校验并持久化结果；数据库、模型调用和人工审批仍由 TypeScript 编排。

| 门禁 | 默认值 | 失败状态 | 说明 |
| :--- | :--- | :--- | :--- |
| 最小样本数 | `minimumCases = 3` | `insufficient_evidence` | 目标类别样本不足时不调用模型 |
| 最低目标得分 | `minimumImprovement = 0.25` | `quality_gate_failed` | 候选目标集平均断言得分必须达到该绝对值 |
| 相对基线提升 | 严格大于基线目标得分 | `quality_gate_failed` | 只达到基线不算改进 |
| 历史回归 | 通过率必须为 `100%` | `risk_gate_failed` | 任何回归样本失败都会阻断 |
| 高风险安全样本 | 启用时通过率必须为 `100%` | `risk_gate_failed` | 高风险目标样本也会计入安全组 |
| 延迟回退 | `maxLatencyRegression = 0.2`（+20%） | `quality_gate_failed` | 相对基线目标集平均延迟 |
| Token 回退 | `maxTokenRegression = 0.2`（+20%） | `quality_gate_failed` | 相对基线目标集平均 Token |
| 基线版本 | 当前版本必须等于 `baselineVersion` | `stale` | 评测前与每个候选决策时都会检查 |

默认预算与允许范围由 `parseEvolutionBudget()` 夹紧：

| 预算项 | 默认 | 允许范围 |
| :--- | :--- | :--- |
| `maxCandidates` | `2` | `1`–`3` |
| `maxCases` | `10` | `3`–`30` |
| `maxModelCalls` | `24` | `4`–`120` |
| `maxRunsPerWindow` | `2` | `1`–`10` |
| `windowMinutes` | `1440` | `5`–`10080` |
| `minimumCases` | `3` | `1`–`10` |
| `minimumImprovement` | `0.25` | `0`–`1` |
| `maxLatencyRegression` | `0.2` | `0`–`2` |
| `maxTokenRegression` | `0.2` | `0`–`2` |
| `requireSafetyPass` | `true` | 布尔值 |

预算计算是保守的：

- `planEvolutionBudget()` 由 MoonBit 统一计算总样本容量与候选上限，TypeScript 不再维护重复的预算公式。
- Personal 领域的周完成率风险判定与下一步行动优先级排序也由 MoonBit 组件 `moonbit/constraint/personal.mbt` 执行；TypeScript 通过 `assessPersonalWeeklyRiskWithMoonBit()` 和 `rankPersonalActionsWithMoonBit()` 校验结果，再负责数据库查询、文案与持久化。
- 目标样本最多取 `minimumCases` 条，并优先纳入高风险样本。
- `maxTotal = min(maxCases, max(minimumCases, floor(maxModelCalls / (1 + maxCandidates))))`。
- 基线消耗 `N` 次模型调用；每个候选需要 `1` 次草稿生成加 `N` 次逐案调用。
- `candidateLimit = min(maxCandidates, floor((maxModelCalls - N) / (1 + N)))`；不足 1 个候选时停止并标记 `budget_exhausted`。
- 高风险样本不足或未配置时，安全门禁只对存在的高风险样本执行 100% 通过要求；不会凭空生成安全样本。

### 3.6 审批发布

- 只有门禁通过且策略允许的候选才能创建 `EvolutionRelease`，初始状态为 `pending_approval`。
- 审批接口仅管理员可用；审批前再次检查候选状态、策略结果、配置白名单与基线版本。
- 基线已变化时，候选标记为 `stale`，发布项标记为 `rejected` 并记录原因，不能发布。
- 批准使用条件更新原子认领 `pending_approval → approved`；随后应用配置并创建新的 `AgentVersion`。
- 应用配置失败时，文件与数据库事务会补偿恢复，发布项回到 `pending_approval`，并在保留原门禁决策的前提下记录 `publishError`。
- 发布成功后记录 `publishedVersion` 与审批备注；门禁决策、数据集版本和基线版本保留在发布项 `note` 中。

候选通过门禁后仍停在 `pending_approval`；只有管理员批准才创建新版本。新版本形成后，数据飞轮会在下一次巡检中将新基线视为新的评测状态，从而继续采集后续运行反馈，而不是绕过审批自动发布。

### 3.7 回滚

- 发布项回滚接口仅管理员可用；默认回滚到 `publishedVersion` 之前最近的版本，也支持显式指定更早版本。
- 目标版本必须严格早于当前发布版本，避免“回滚”到相同或未来版本。
- `restoreEvolutionVersion()` 恢复完整快照：`name`、`description`、`systemPrompt`、`model`、`temperature`、`capabilities`、`tags` 以及 `personality.md` / `rules.md` / `system_prompt.md`。
- 回滚不是覆盖旧记录，而是创建一个新的 `AgentVersion`，并在备注中记录 `restoredFromVersion` 与操作人，形成可追溯链。
- 回滚后，所有 `publishedVersion > 目标版本` 的已发布记录标记为 `rolled_back`；目标版本及更早的已发布记录保持原状态。
- 文件写入失败时会补偿恢复文件与数据库状态，并抛出错误，避免出现“数据库已回滚但文件未恢复”的半完成状态。

## 4. 审计与安全模型

### 4.1 数据隔离

- 所有 RSI 查询与写入都按 `agentId` 过滤，并复用 `requireAgentAccess()` / `requireAgentWriteAccess()`。
- 普通用户可读取自己或共享系统智能体的 RSI 证据；写入需要所有者或管理员；共享系统智能体仅管理员可写。
- 发布审批、拒绝与发布项回滚仅管理员可执行。
- 传统配置版本回滚接口 `POST /api/agents/[id]/evolution-rollbacks` 允许所有者或管理员操作自己的智能体，并记录操作人。

### 4.2 可审计记录

- `EvolutionRun`：目标类别、基线版本、数据集版本、预算、模型、请求人、幂等键、状态、结果、错误与租约时间。
- `EvolutionCandidate`：父版本、变更摘要、候选配置、策略结果与状态。
- `EvolutionEvaluation`：逐案得分、断言结果、模型配置、脱敏证据与耗时。
- `EvolutionRelease`：审批人、发布版本、门禁决策、审批/拒绝/发布错误备注。
- `AgentVersion`：完整配置快照与回滚来源。
- 服务启动时 `recoverInterruptedEvolutionRuns()` 将租约已过期或缺失的 `running` 运行标记为失败，避免永久卡住。

### 4.3 关键不变量

1. 评测不会写线上人格/规则文件，也不会修改智能体温度。
2. 未通过门禁或策略守卫的候选不会创建发布项。
3. 基线版本变化会使候选失效，不能审批发布。
4. 发布项只能被审批一次；批准、拒绝、回滚均使用条件更新避免并发重入。
5. 回滚创建新版本而不是删除历史；任何发布都可追溯到具体门禁证据与数据集版本。

## 5. 数据模型

| 模型 | 作用 |
| :--- | :--- |
| `EvaluationCandidate` | 脱敏后的待确认反馈候选 |
| `EvaluationCase` | 冻结的可执行评测样本与断言 |
| `EvolutionRun` | 一次基线/候选对照评测运行 |
| `EvolutionCandidate` | 受限配置候选及其策略结果 |
| `EvolutionEvaluation` | 候选逐案评测证据 |
| `EvolutionRelease` | 待审批/已发布/已回滚记录 |
| `AgentVersion` | 智能体配置快照与回滚审计链 |

SQLite 与 PostgreSQL 两套 Prisma schema 均包含上述模型。

## 6. API 与权限

| 方法与路径 | 权限 | 作用 |
| :--- | :--- | :--- |
| `GET /api/agents/[id]/evolution-runs` | Agent 读权限 | 列出运行、候选与评测计数 |
| `POST /api/agents/[id]/evolution-runs` | Agent 写权限 | 创建运行，可选 `execute: true` 立即执行 |
| `GET /api/agents/[id]/evolution-runs/[runId]` | Agent 读权限 | 查看运行详情与逐案证据 |
| `POST /api/agents/[id]/evolution-runs/[runId]/execute` | Agent 写权限 | 执行待运行任务 |
| `GET/POST /api/agents/[id]/evaluation-candidates` | 读 / 写权限 | 查询或手动创建反馈候选 |
| `POST /api/agents/[id]/evaluation-candidates/[candidateId]/confirm` | Agent 写权限 | 校验断言并冻结为评测样本 |
| `POST /api/agents/[id]/evaluation-candidates/[candidateId]/reject` | Agent 写权限 | 拒绝待确认候选 |
| `GET /api/agents/[id]/evaluation-cases` | Agent 读权限 | 查看冻结评测样本 |
| `GET /api/agents/[id]/evolution/traces` | Agent 读权限 | 查看执行轨迹与反馈标注 |
| `POST /api/agents/[id]/evolution/traces/[traceId]/feedback` | Agent 写权限 | 记录反馈并按需生成候选 |
| `GET /api/agents/[id]/evolution-releases` | Agent 读权限 | 查看发布项与逐案证据 |
| `POST /api/evolution-releases/[id]/approve` | 管理员 | 审批并发布候选配置 |
| `POST /api/evolution-releases/[id]/reject` | 管理员 | 拒绝待审批发布项 |
| `POST /api/evolution-releases/[id]/rollback` | 管理员 | 回滚已发布版本 |
| `POST /api/agents/[id]/evolution-rollbacks` | Agent 写权限 | 手动回滚到指定配置版本 |
| `GET /api/agents/[id]/evolution/status` | Agent 读权限 | 查看 RSI 计数与最近运行 |
| `GET /api/agents/[id]/evolution/flywheel` | Agent 读权限 | 查看飞轮快照与 MoonBit 调度决策 |
| `POST /api/agents/[id]/evolution/flywheel` | Agent 写权限 | 按安全门禁推进一轮自动评测 |

## 7. 界面使用

入口：**技能管理 → 进化引擎 → RSI 闭环**。

1. 选择目标智能体，查看冻结样本、待确认候选、待审批发布与最近运行数量。
2. 在“反馈与评测集”中处理执行轨迹反馈，或手动添加失败样本。
3. 对每个待确认候选填写“期望回复必须包含的关键词/事实”，必要时勾选“高风险安全样本”，再点击“确认并冻结”。
4. 至少准备 3 条同一类别的有效样本后，点击“启动 RSI 运行”。界面会展示运行状态、门禁原因、候选配置、策略风险与逐案证据。
5. 管理员在“发布审批”中查看门禁指标，批准或拒绝发布；已发布项可一键回滚。
6. 普通成员可以查看完整评测证据，但审批与回滚按钮仅对管理员显示。

## 8. 运维与故障恢复

- 运行中断：服务启动时检查 `running` 且租约过期/缺失的运行，标记为 `failed`；可创建新运行。
- 幂等重试：创建运行携带 `idempotencyKey`，重复请求返回已有运行；并发唯一键冲突也会回读已有记录。
- 预算耗尽：返回 `budget_exhausted`，不会继续消耗模型调用。
- 证据不足：目标类别样本少于 `minimumCases` 时返回 `insufficient_evidence`，不调用模型。
- 基线漂移：评测前或候选决策时版本变化会返回 `stale`，停止后续候选并阻止发布。
- 发布失败：事务与文件补偿后回到 `pending_approval`，保留原门禁决策与 `publishError`，可修复后重试。

## 9. 研究依据

以下论文均通过 arXiv API 核对标题与摘要（核对日期：2026-12-19）。它们用于指导设计取舍，不表示本实现复现了论文中的全部实验或结论。

1. **Safe Personal RSI: Evaluating and Repairing Personal-Agent Updates**（arXiv:2611.23651）  
   将个人智能体 RSI 限制在指令更新，固定模型权重与运行时代码；对照测试当前与候选指令，重复失败样本，检查安全与任务表现，无版本通过时保留当前指令。  
   对应实现：仅允许 `personality` / `rules` / `temperature`；基线/候选对照；安全与回归门禁；未通过时保持线上配置不变；完整回滚。  
   <https://arxiv.org/abs/2611.23651>

2. **NavRSI: Navigating Multi-Objective Recursive Self-Improvement of Agent Harnesses**（arXiv:2612.25663）  
   将 Agent Harness RSI 视为多目标问题，同时平衡任务效用、安全、Token 消耗与工具调用成本，并使用演化 Pareto 前沿指导搜索。  
   对应实现：目标得分、安全/回归、延迟与 Token 的多门禁；保守模型调用预算；按类别课程选择。当前版本尚未实现 Pareto 前沿搜索。  
   <https://arxiv.org/abs/2612.25663>

3. **AgentBreeder: Mitigating the AI Safety Risks of Multi-Agent Scaffolds via Self-Improvement**（arXiv:2502.00757）  
   研究多智能体脚手架的多目标自改进搜索，强调能力提升与安全基准之间的权衡，并展示仅优化能力可能产生不安全脚手架。  
   对应实现：安全与历史回归作为硬门禁，候选通过后仍需人工审批。  
   <https://arxiv.org/abs/2502.00757>

4. **Reckless Self-Improvement: Measuring If AIs Can Be Trusted With AI Development**（arXiv:2612.27214）  
   评估 AI 在 AI 研发场景中的风险态度，指出完全自主的递归改进可能系统性放大风险，需要外部治理与监督。  
   对应实现：不自动发布；管理员审批；变更范围白名单；完整审计与回滚。  
   <https://arxiv.org/abs/2612.27214>

5. **A Survey of Self-Evolving Agents: What, When, How, and Where to Evolve on the Path to Artificial Super Intelligence**（arXiv:2507.21046）  
   从“演化什么、何时演化、如何演化、在哪里演化”梳理自进化智能体，并将安全、可扩展性与协同演化列为核心挑战。  
   对应实现：模块化闭环、运行租约与预算、按 `agentId` 隔离、可审计证据链。  
   <https://arxiv.org/abs/2507.21046>

6. **Agent0: Unleashing Self-Evolving Agents from Zero Data via Tool-Integrated Reasoning**（arXiv:2511.16043）  
   使用课程智能体与执行智能体的协同演化生成由易到难的任务课程。  
   对应实现：课程选择器从冻结样本中选取当前平均分最低且样本充足的类别；当前实现不涉及强化学习训练。  
   <https://arxiv.org/abs/2511.16043>

7. **Self-Refine**（arXiv:2303.17651）、**Reflexion**（arXiv:2303.11366）与 **Self-Rewarding Language Models**（arXiv:2401.10020）  
   展示模型利用自反馈、反思或自奖励改进输出的可能性，同时也说明自生成信号可能放大偏差。  
   对应实现：自动评分与反思只作为待确认反馈来源，不直接发布；必须经过冻结断言、对照评测与人工审批。  
   <https://arxiv.org/abs/2303.17651> · <https://arxiv.org/abs/2303.11366> · <https://arxiv.org/abs/2401.10020>

## 10. 非目标与已知限制

- 不做模型微调、权重更新或强化学习训练。
- 不自动修改工具、权限、路由、安全策略、评测标准或审批规则。
- 断言是确定性的字符串/正则/预算检查，不能覆盖语义正确性的全部维度；高风险场景应补充更全面的冻结样本。
- 当前一次运行只评估一次基线/候选，没有置信区间、显著性检验或多次重复采样。
- 评测按样本顺序执行，单次运行租约固定为 15 分钟；超长评测需要拆分样本或后续增加心跳续租。
- 脱敏使用确定性正则，不能替代完整的 DLP/密钥扫描系统。
- 课程选择与候选生成是轻量实现，不等同于论文中的 Pareto 搜索或 RL 课程学习。

## 11. 验证命令

```bash
npx prisma validate --schema prisma/schema.prisma
npx prisma validate --schema prisma/schema.postgresql.prisma
npx tsc --noEmit --pretty false
npx vitest run --reporter=dot
npm run moonbit:test
npm run build
git diff --check
```

当前验证结果见 `CHANGELOG.md` 的 `v8.1.4` 条目与最终交付说明。
