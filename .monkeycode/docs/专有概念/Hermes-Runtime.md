# Hermes Runtime (Hermes 运行时)

Hermes 运行时是 T-agent 的底座 LLM 调用编排引擎，统一管理所有对话的流式处理、工具调用、约束检查和经验沉淀。

## 什么是 Hermes Runtime？

Hermes Runtime (`src/lib/hermes.ts`) 是智能体与 LLM 之间的核心中间层。它接收对话请求，构建智能体的完整上下文（记忆、工作流、技能、知识库、工作空间），调用 LLM 生成回复，执行工具调用，并通过约束引擎确保行为安全。

**关键特征**:
- 真流式 SSE 输出，逐 token yield
- OpenAI function calling 工具执行循环，以重复调用与无进展检测终止
- 工作流自动解析和执行 (@工作流名 语法)
- 软拷问 (Context Grill) 确保 LLM 正确理解任务
- 执行闭环 (validateReply) 检测回复质量
- 经验沉淀 (sedimentExperience) 记录失败经验

## 代码位置

| 方面 | 位置 |
|------|------|
| 核心实现 | `src/lib/hermes.ts` (1221 行) |
| LLM 调用 | `src/lib/llm.ts` |
| 工具系统 | `src/lib/tools.ts` |
| 约束引擎 | `src/lib/constraint/index.ts` |
| 运行时适配 | `src/lib/runtime.ts` |
| 测试 | `tests/hermes.test.ts` |

## 核心接口

```typescript
interface HermesOptions {
  model: string;
  temperature?: number;
  agentId: string;
  conversationId?: string;
  resumeSnapshot?: StreamSnapshot;
  onCheckpoint?: (snapshot: StreamSnapshot) => Promise<void>;
  userId?: string;
}

interface StreamSnapshot {
  chatMessages: ChatMessage[];
  fullReply: string;
  fullThinking: string;
  toolTurn: number;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
}
```

## 执行流程

```mermaid
sequenceDiagram
    participant API as API 路由
    participant H as Hermes Runtime
    participant M as 记忆系统
    participant W as 工作流引擎
    participant K as 知识库
    participant L as LLM 调用层
    participant C as 约束引擎
    participant T as 工具系统

    API->>H: hermesChatStream(options)
    H->>M: buildContext(agentId, query)
    H->>W: parseWorkflowMentions()
    H->>K: buildKnowledgeContext()
    H->>H: 构建系统提示词
    H->>H: pre_message Hook 检查
    H->>L: streamChatCompletion()
    L-->>H: token/thinking 事件
    H-->>API: SSE 流式推送

    loop 工具调用循环 (持续产生新进展)
        H->>C: ConstraintEngine.run(toolCall)
        C->>C: pre-tool Hook + 9 检测器 + riskScore
        C-->>H: 通过/拒绝
        H->>T: executeTool(name, args)
        T->>T: 熔断器 + 安全检查 + ToolGuard
        T-->>H: 工具结果
        H->>L: 继续流式调用
        L-->>H: 下一轮响应
    end

    H->>H: validateReply() 执行闭环
    H->>H: sedimentExperience() 经验沉淀
    H->>API: done 事件
```

## 关键机制

### 软拷问 (Context Grill)
当检测到任务关键词（重构、实现、开发、设计等）时，在调用 LLM 前先发送确认消息要求 LLM 复述理解，避免误解需求。

### 执行闭环 (validateReply)
检测回复质量问题：
- 回复过短 (< 10 字符)
- 包含错误关键词 (抱歉、无法、不能)
- 假完成 (声称完成但未调用工具)
- 重复内容检测

### 工具循环进展检测

`tool-loop-progress.ts` 将每轮的工具名称、规范化参数、成功状态、输出和错误组成观测项。连续三次相同观测项会终止循环并返回明确原因；参数、工具或结果变化会继续执行。该检测器同时服务内建流式 Hermes 和 Hermes SDK 运行时，避免固定轮次数中断仍有进展的任务。

### 经验沉淀 (sedimentExperience)
失败经验自动写入记忆 (category: 'experience', type: 'episodic')。当累计 >= 3 条未整合经验且总重要性 >= 2.0 时，自动升华为知识库条目并标记为已整合。

### 流式中断恢复
通过 `resumeSnapshot` 参数恢复中断的流式对话，从检查点继续生成。

## 依赖

| 依赖 | 用途 |
|------|------|
| `llm.ts` | LLM 流式/非流式调用 |
| `runtime.ts` | CLI 运行时适配器 |
| `tools.ts` | 内置工具注册和执行 |
| `local-runtime.ts` | 记忆构建和上下文检索 |
| `workflow-engine.ts` | 工作流解析/解析/执行 |
| `knowledge.ts` | 知识库 RAG 上下文构建 |
| `constraint/index.ts` | 物理约束引擎 |
| `agent-hooks.ts` | Hook 拦截器 (pre_message/post_message) |
| `pi-evolution.ts` | 人格进化触发 |
| `workspace.ts` | 工作空间文件操作 |
| `skills.ts` | 技能上下文加载 |
| `memory-context.ts` | 任务提取和记忆提取 |
