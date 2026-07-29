# Token 高效推理设计

Feature Name: token-efficient-inference
Updated: 2026-07-28

## Description

本设计在现有 Hermes 请求组装链路前增加 Token 优化编排层。该层将系统指令、当前消息、对话历史、记忆、Agentic RAG、知识库、技能、工作流结果和工具定义转换为带来源、优先级、相关性、token 估算值和选择原因的上下文片段，根据策略预算生成模型请求。

首发范围覆盖单聊、群聊、工作流节点和子智能体调用。首发目标为同一任务类别的输入 token 中位数降低至少 30%，并让纳入质量门禁的任务类别保持至少 95% 通过率。结构化断言与用户反馈用于实时质量信号，LLM-as-a-judge 仅在异步分层抽样评测中运行。

## Architecture

```mermaid
flowchart LR
    Request["User request"] --> Sources["Context sources"]
    Sources --> Fragments["Context fragments"]
    Fragments --> Planner["Budget planner"]
    Planner --> Prompt["Optimized prompt"]
    Prompt --> LLM["Model stream"]
    LLM --> Signals["Usage and quality signals"]
    Signals --> Telemetry["Trace and policy metrics"]
    Signals --> Evaluation["Offline quality evaluation"]
    Evaluation --> Policy["Policy version"]
    Policy --> Planner
```

`hermesChat()` 和 `hermesChatStream()` 保持现有的记忆、RAG、工作流、知识库与技能加载职责。每个来源改为产出 `ContextFragment`，再由 `TokenBudgetPlanner` 决定进入请求的内容。`streamChatCompletion()` 接收解析后的 `maxTokens`，将输出预算传递给 OpenAI 兼容模型调用。已有 Trace 记录扩展 token 构成、策略版本、选择原因、质量结果与回退信息。

## Components and Interfaces

### TokenPolicyService

负责读取和验证策略，按请求来源、智能体和任务类别返回有效策略。

```ts
type TokenPolicy = {
  id: string
  version: number
  scope: 'chat' | 'group-chat' | 'workflow' | 'subagent' | 'default'
  agentId: string | null
  inputBudget: number
  outputBudget: number
  historyBudget: number
  retrievalBudget: number
  skillBudget: number
  toolBudget: number
  fallbackInputBudget: number
  fallbackOutputBudget: number
  qualityPassThreshold: number
  enabled: boolean
}
```

匹配顺序为智能体与任务类别策略、任务类别全局策略、默认策略。每次请求记录已解析的策略版本，历史运行可复现预算决策。

### ContextFragmentFactory

将每个上下文来源转换为统一片段，保留安全和当前请求的完整性要求。

```ts
type ContextFragment = {
  id: string
  source: 'system' | 'user' | 'history' | 'memory' | 'rag' | 'knowledge' | 'skill' | 'tool' | 'workflow'
  content: string
  tokenEstimate: number
  relevance: number
  priority: number
  freshness: number
  required: boolean
  citation?: string
  selectionReason?: string
}
```

`system`、当前 `user`、安全约束及工具参数约束的 `required` 值为 `true`。其余片段依来源预算、相关性、时间新鲜度和确定性优先级排序。RAG 保留当前 `RetrievalResult.relevance` 与 citation；技能复用 `retrieveSkillsByQuery()` 的排序结果；对话历史以最近有效轮次和事实摘要作为候选片段。

### TokenBudgetPlanner

输入为策略和上下文片段，输出模型消息、选择清单、排除清单、输入 token 估算与回退条件。

```ts
type TokenPlan = {
  messages: ChatMessage[]
  selected: ContextFragment[]
  excluded: ContextFragment[]
  inputTokensEstimated: number
  outputBudget: number
  strategyVersion: number
}
```

规划过程按以下固定顺序执行：

1. 预留必需片段和输出预算。
2. 为历史、检索、技能与工具分配策略中的独立子预算。
3. 在每个子预算中按优先级、相关性、新鲜度和 token 密度选择片段。
4. 将历史候选内容压缩为带覆盖范围的摘要，直到符合历史子预算。
5. 生成合并后的系统消息和原有角色消息序列。

token 估算器首发使用模型返回用量更新统计，同时采用可配置字符至 token 比率做请求前估算。该估算可替换为模型专用 tokenizer，接口保持稳定。

### QualityGateService

实时质量门禁接收现有的结构化断言结果、工具执行结果、工作流节点结果和用户显式反馈。异步评测任务在每个任务类别按 token 区间和结果状态抽样，将优化运行与同类基线运行交给受控 LLM 评分器。评测记录包含评分标准版本、样本标识、评分结果和 token 消耗。

回退仅在结构化门禁失败、工具调用失败或高价值工作流节点失败时触发。回退复用本次上下文来源，提升该任务类别的输入与输出预算，避免重复检索和重复注入。

### Telemetry Integration

在现有 `traceLLMCall()` 记录中增加以下属性：

- `gen_ai.token_optimization.policy_version`
- `gen_ai.token_optimization.input_estimated`
- `gen_ai.token_optimization.input_actual`
- `gen_ai.token_optimization.saved_tokens`
- `gen_ai.token_optimization.selected_sources`
- `gen_ai.token_optimization.fallback`
- `gen_ai.token_optimization.quality_gate`

聚合视图按策略、模型、智能体和任务类别展示输入 token、输出 token、节省率、P95 延迟、回退率及质量通过率。查询继续采用现有用户和智能体范围过滤。

## Data Models

```ts
type TokenOptimizationRun = {
  id: string
  traceId: string
  agentId: string | null
  userId: string
  policyId: string
  policyVersion: number
  scope: string
  inputEstimated: number
  inputActual: number | null
  outputActual: number | null
  savedTokens: number | null
  fallbackUsed: boolean
  qualityStatus: 'PENDING' | 'PASS' | 'FAIL' | 'UNAVAILABLE'
  createdAt: Date
}

type TokenOptimizationFragment = {
  id: string
  runId: string
  source: string
  tokenEstimate: number
  relevance: number | null
  priority: number
  selected: boolean
  selectionReason: string
  contentDigest: string
}
```

`TokenOptimizationRun` 关联 `ObservabilityTrace`，用于以 trace 视图定位一次预算决策。`TokenOptimizationFragment` 保存内容摘要和元数据，避免持久化完整上下文。策略、评测结果和审计事件采用独立表，全部查询按 `agentId` 与授权用户范围隔离。

## Correctness Properties

1. 每个模型请求包含完整的系统安全约束、当前用户消息和相应策略版本。
2. 每个 `TokenPlan` 的输入 token 估算值小于等于有效输入预算，必需片段总量超过预算时请求状态为 `BUDGET_EXCEEDED` 并附带可行动错误信息。
3. 每个优化运行可通过 `traceId`、策略版本和片段选择清单复现上下文决策。
4. 每个运行的实际 token 使用量来自模型响应时，`savedTokens` 使用同任务类别基线的中位数计算。
5. 回退请求只使用同一用户、智能体和会话授权范围内的上下文片段。
6. 质量评测任务与用户请求执行解耦，评测执行延迟不会阻塞 SSE token、thinking、tool_call 和 done 事件。

## Error Handling

| 场景 | 处理 |
|---|---|
| 策略缺失 | 使用受版本控制的默认策略并记录策略解析事件。 |
| 必需片段超出预算 | 返回带预算构成的可行动错误，保留 Trace。 |
| token 估算器异常 | 使用配置的字符比率估算并标记估算来源。 |
| 历史摘要生成异常 | 使用最近有效轮次和历史子预算继续构建请求。 |
| 质量信号缺失 | 记录 `UNAVAILABLE` 并将运行纳入异步抽样。 |
| 回退调用异常 | 保留初始结果、回退原因和异常分类。 |

## Test Strategy

1. 单元测试覆盖策略优先级、预算分配、必需片段保留、相关性排序、历史摘要覆盖范围和 token 估算降级。
2. Hermes 集成测试覆盖单聊、群聊、工作流和子智能体四个入口产生相同的 `TokenOptimizationRun` 结构。
3. SSE 集成测试验证优化规划与异步质量评测不会改变 token、thinking、tool_call、done 的事件顺序。
4. 权限测试验证普通用户只能读取授权智能体的优化运行和片段元数据。
5. 回归评测使用冻结样本集，验证输入 token 中位数降低至少 30%，质量门禁通过率至少 95%。
6. 负载测试验证启用策略后 P95 首 token 延迟增量小于 100 毫秒。

## References

[^1]: (Website) - [LLMLingua: Compressing Prompts for Accelerated Inference of Large Language Models](https://arxiv.org/abs/2310.05736)
[^2]: (Website) - [LongLLMLingua: Accelerating and Enhancing LLMs in Long Context Scenarios via Prompt Compression](https://arxiv.org/abs/2310.06839)
[^3]: (src/lib/hermes.ts#L414) - 现有记忆、RAG、工作流、技能和知识库上下文组装入口。
[^4]: (src/lib/agentic-rag.ts#L177) - 现有检索结果按相关性排序和上下文串联逻辑。
[^5]: (src/lib/skills.ts#L439) - 现有按需技能检索与 top-k 策略。
[^6]: (src/lib/llm.ts#L750) - 现有统一模型流式调用入口。
[^7]: (src/lib/constants.ts#L14) - 现有全局最大输出 token 常量。
