# 自适应 Token 优化设计

Feature Name: adaptive-token-optimization
Updated: 2026-07-29

## Description

方案在现有 `token-optimization.ts` 预算规划器之上新增自适应决策层。第一层将稳定前缀与动态尾部分离并利用服务商缓存能力；第二层依据任务风险和复杂度选择压缩档位；第三层通过确定性信号进行一次质量升级，并以离线分层评测校准策略。

近期依据包括：LLMLingua 的预算控制与逐级压缩方法、LongLLMLingua 的相关性和位置感知重排，以及 OpenAI 近期文档对稳定前缀、缓存键、缓存读写指标和显式断点的要求。方案将缓存能力抽象为服务商特性，避免绑定单一模型服务商。

## Architecture

```mermaid
flowchart LR
    Request["Model request"] --> Classifier["Task classifier"]
    Classifier --> Fragments["Context fragments"]
    Fragments --> Planner["Adaptive planner"]
    Planner --> Prefix["Stable prefix"]
    Planner --> Tail["Dynamic tail"]
    Prefix --> Provider["Provider adapter"]
    Tail --> Provider
    Provider --> Signals["Usage and quality signals"]
    Signals --> Metrics["Optimization metrics"]
    Signals --> Evaluator["Offline evaluator"]
    Evaluator --> Policy["Policy calibration"]
    Policy --> Planner
```

## Components and Interfaces

### AdaptivePolicy

在现有 `TokenOptimizationPolicy` 基础上增加任务等级阈值、压缩档位预算系数、质量升级阈值、缓存能力开关和摘要复用窗口。策略继续遵守智能体优先、全局作用域回退和默认策略回退顺序。

```ts
type AdaptivePolicy = TokenPolicy & {
  cacheEnabled: boolean
  compression: Record<'conservative' | 'standard' | 'aggressive', number>
  highValueFallbackThreshold: number
  summaryReuseTurns: number
}
```

### TaskClassifier

输入请求来源、当前消息、工作流节点配置、工具风险与上下文估算，输出任务等级和压缩档位。首发使用确定性规则：高风险工具、代码生成、工作流关键节点和用户要求引用原文归为高价值；其他请求由输入长度和历史长度区分轻量与标准。后续可在离线数据充分后引入学习型分类器。

### CacheAwarePromptAssembler

将系统指令、固定技能、固定工具定义和版本化知识块组成稳定前缀，将当前用户消息、近期历史、RAG、记忆和工具结果组成动态尾部。服务商适配器从模型或自定义服务商元数据读取缓存能力，并选择是否传递缓存键或断点参数。缓存键只使用 `agentId`、策略版本和稳定内容摘要，避免包含用户原文。

### ConversationSummaryService

对超过历史预算的已确认消息范围生成摘要，保存覆盖范围、事实引用、摘要版本、原始估算 token 与摘要估算 token。摘要进入 `history` 候选片段；当前用户引用早期事实或高价值任务会把对应原文作为更高优先级候选。

### QualityEscalationService

消费现有 `validateReply()`、工具失败、工作流节点结果与用户反馈。首次失败仅执行一次升级，扩展到策略配置的输入和输出预算，并复用同一上下文来源。离线评测按任务等级、压缩档位和失败状态分层抽样，以冻结样本集计算质量阈值。

## Data Models

新增或扩展字段：

| 实体 | 字段 | 用途 |
|---|---|---|
| TokenOptimizationPolicy | `adaptiveConfig` | JSON 保存压缩、缓存和升级阈值 |
| TokenOptimizationRun | `taskTier`、`compressionLevel`、`cacheReadTokens`、`cacheWriteTokens`、`escalationRunId` | 效果归因与升级关联 |
| ConversationSummary | `conversationId`、`messageStart`、`messageEnd`、`content`、`facts`、`tokenEstimate` | 长会话摘要复用 |
| TokenQualityEvaluation | `runId`、`rubricVersion`、`sampleTier`、`score` | 异步分层评测 |

全文上下文继续只保存片段 SHA-256 摘要。历史摘要保存于会话授权边界内，并遵循智能体与用户可见范围。

## Execution Flow

1. 请求入口解析作用域、用户、智能体和已有 Trace 上下文。
2. 任务分类器确定任务等级和压缩档位。
3. 上下文工厂构建片段，并加载可复用历史摘要。
4. 预算规划器按档位系数选择片段，组装稳定前缀和动态尾部。
5. 服务商适配器传递输出上限及支持的缓存字段。
6. 完成事件后异步保存 token、缓存、摘要和质量运行记录。
7. 确定性质量失败触发一次质量升级；离线任务完成抽样评分和策略告警。

## Correctness Properties

1. 每个请求保留完整安全约束与当前用户消息。
2. 每个缓存键由授权范围内的稳定内容摘要组成。
3. 每个升级请求复用首次请求的授权上下文范围。
4. SSE 事件维持 token、thinking、tool_call、done 顺序；持久化、摘要和评测均在 done 后执行。
5. 缓存效果、裁剪节省和输出限制分别计量，聚合结果不混合归因来源。

## Rollout Plan

1. 第一阶段：扩展运行模型和遥测字段，接入稳定前缀排序与缓存指标读取，保留现有预算行为。
2. 第二阶段：实现任务等级规则、压缩档位与历史摘要缓存，在内部智能体灰度启用。
3. 第三阶段：接入质量升级、离线评测与 15 分钟质量告警，按模型和作用域逐步扩大覆盖。
4. 第四阶段：使用冻结评测集和线上聚合指标调优阈值，形成可回滚的策略版本。

## Test Strategy

1. 单元测试覆盖稳定前缀排序、缓存键隔离、档位预算、摘要范围和升级限制。
2. 集成测试覆盖单聊、群聊、工作流和子智能体的缓存字段与 SSE 顺序。
3. 权限测试覆盖摘要、运行、评测和策略查询的用户与智能体范围。
4. 回归评测验证各档位的输入 token、缓存读取、首 token 延迟和质量通过率。

## References

[^1]: [LLMLingua](https://arxiv.org/abs/2310.05736)
[^2]: [LongLLMLingua](https://arxiv.org/abs/2310.06839)
[^3]: [OpenAI Prompt Caching](https://platform.openai.com/docs/guides/prompt-caching)
[^4]: [现有 Token 高效推理设计](../2026-07-28-token-efficient-inference/design.md)
