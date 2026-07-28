# Requirements Document

## Introduction

本需求定义 T-agent 的可观测性优化范围。目标是以 OpenTelemetry、W3C Trace Context 和 GenAI 语义约定为互操作基础，为聊天、工作流、MCP、RAG 与工具调用提供可关联、可检索、可告警、可控成本的追踪、指标和日志数据。

## Glossary

- **追踪上下文**：关联一次用户请求及其下游操作的 trace ID、span ID 与采样决策。
- **根 Span**：表示一次用户触发的聊天、工作流或任务执行的最高层 Span。
- **执行 Span**：表示 LLM 调用、工具调用、RAG 检索、MCP 调用或工作流节点执行的时间区间。
- **遥测事件**：追踪、指标或结构化日志中的单条可观测数据。
- **OTLP**：OpenTelemetry Protocol 遥测数据传输协议。
- **采样策略**：决定遥测事件持久化与导出的规则集合。
- **敏感字段**：API 密钥、授权头、Cookie、密码、个人身份信息与完整工具参数。
- **SLO**：服务等级目标，包含延迟、成功率、错误预算与成本阈值。

## Requirements

### Requirement 1: 统一追踪上下文

**User Story:** AS 平台运维人员, I want 跨聊天、工作流和外部调用关联执行记录, so that 平台可以定位一次请求的完整执行路径。

#### Acceptance Criteria

1. WHEN HTTP 请求包含有效的 `traceparent`，T-agent SHALL 解析追踪上下文并将关联标识传递给同一次请求产生的执行 Span。
2. WHEN HTTP 请求缺少有效的 `traceparent`，T-agent SHALL 创建符合 W3C 格式要求的追踪上下文。
3. WHEN T-agent 调用 LLM、工具、RAG、MCP 或工作流节点，T-agent SHALL 在根 Span 下记录对应的执行 Span。
4. WHEN T-agent 发起支持 HTTP 头的下游请求，T-agent SHALL 传递当前追踪上下文。
5. IF 入站追踪头超过 512 字符或格式校验失败，T-agent SHALL 创建新的追踪上下文并记录上下文校验事件。

### Requirement 2: GenAI 与智能体语义

**User Story:** AS AI 平台开发人员, I want 统一的智能体遥测语义, so that 多个可观测后端可以解释模型、工具和协议调用。

#### Acceptance Criteria

1. WHEN T-agent 执行模型调用，T-agent SHALL 记录模型标识、请求模型参数、输入 token、输出 token、终止原因、耗时和成本属性。
2. WHEN T-agent 执行工具、MCP 或 A2A 调用，T-agent SHALL 记录协议类型、操作名称、目标标识、执行结果、耗时和错误分类属性。
3. WHEN T-agent 执行 RAG 检索，T-agent SHALL 记录检索器名称、结果数量、相关性摘要和检索耗时属性。
4. WHILE 工作流运行，T-agent SHALL 为每个节点记录节点标识、智能体标识、依赖节点标识和执行结果属性。
5. WHEN 遥测属性包含敏感字段，T-agent SHALL 保存脱敏后的摘要和值长度元数据。

### Requirement 3: 可靠采集与导出

**User Story:** AS 平台运维人员, I want 可恢复的遥测导出, so that 可观测后端短暂不可用时核心请求保持可用且遥测可追溯。

#### Acceptance Criteria

1. WHEN 一条执行 Span 完成，T-agent SHALL 将遥测事件写入本地持久化队列并由异步导出器发送。
2. WHEN OTLP 导出端点可用，T-agent SHALL 以 OTLP HTTP 或 OTLP gRPC 格式导出追踪、指标和日志。
3. WHEN Langfuse 导出配置启用，T-agent SHALL 从同一规范化遥测事件生成 Langfuse 兼容导出数据。
4. IF 外部导出失败，T-agent SHALL 按指数退避策略重试最多 5 次并记录失败原因、重试次数和下次重试时间。
5. IF 本地队列达到容量阈值，T-agent SHALL 保留错误、超时和高成本事件，并按采样策略移除健康请求事件。

### Requirement 4: 采样与数据生命周期

**User Story:** AS 平台管理员, I want 可配置的采样和保留策略, so that 可观测性成本与排障价值保持平衡。

#### Acceptance Criteria

1. T-agent SHALL 为每个环境提供成功请求采样率、错误全量采样、高延迟阈值和高成本阈值配置。
2. WHEN 一次执行产生错误、超时、拒绝、审批暂停或高成本结果，T-agent SHALL 保存完整追踪。
3. WHEN 一次成功执行满足健康条件，T-agent SHALL 按 10% 默认采样率保存完整追踪。
4. WHEN 追踪记录达到 30 天保留期限，T-agent SHALL 将追踪聚合数据保留 90 天并清理原始 Span 数据。
5. WHEN 导出策略或阈值变更，T-agent SHALL 为后续遥测事件应用新配置并记录配置版本。

### Requirement 5: 运营视图与 SLO 告警

**User Story:** AS 平台运维人员, I want 统一的服务质量和成本视图, so that 可以在用户体验受影响前定位异常趋势。

#### Acceptance Criteria

1. T-agent SHALL 提供按时间范围、智能体、模型、工作流、工具、MCP 服务器和结果状态过滤追踪的查询能力。
2. T-agent SHALL 提供请求量、成功率、P50 延迟、P95 延迟、token 消耗、成本、工具失败率和导出队列积压指标。
3. WHEN 5 分钟窗口内错误率达到 2%，T-agent SHALL 创建严重级别告警事件。
4. WHEN 5 分钟窗口内 P95 延迟达到 15 秒，T-agent SHALL 创建警告级别告警事件。
5. WHEN 24 小时累计模型成本达到管理员配置预算的 80%，T-agent SHALL 创建成本告警事件。

### Requirement 6: 访问控制与审计

**User Story:** AS 平台用户, I want 仅查看授权资源的遥测数据, so that 执行内容和成本信息保持隔离。

#### Acceptance Criteria

1. WHILE 普通用户查询遥测数据，T-agent SHALL 仅返回该用户拥有的智能体、会话、工作流和任务产生的记录。
2. WHILE 管理员查询遥测数据，T-agent SHALL 支持跨用户聚合和按用户筛选。
3. WHEN 用户读取完整 Span 详情，T-agent SHALL 记录访问用户、追踪标识和读取时间审计事件。
4. WHEN 查询请求包含敏感字段筛选条件，T-agent SHALL 拒绝该字段并返回可筛选字段列表。

## Quality Review

- 每条验收标准使用事件、状态或异常条件与可验证结果。
- 术语采用本文件 Glossary 定义。
- 性能与告警阈值使用明确数值。
- 需求描述业务结果，技术设计文件定义实现结构。
