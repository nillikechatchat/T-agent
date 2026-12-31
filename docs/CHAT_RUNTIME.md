# 聊天与 Personal Agent 运行时

本文档说明聊天对话、Personal Agent 指令与后台任务循环共用的执行链路。

## 请求级执行策略

- 客户端在输入框底部通过 `ChatExecutionSettings` 选择授权级别与工具轮次；策略随消息发送到
  `POST /api/conversations/[id]/messages/stream`。
- 服务端在 `src/lib/chat-execution-policy.ts` 中严格校验，拒绝非法值，不信任客户端默认。
- 授权级别：`confirm_each` / `on_exception` / `post_audit` / `full_access`。
- 工具轮次：`auto` / `limited`（1-200）/ `unlimited`，由 `budget-planner` 与 MoonBit 进展追踪器共同约束。

## 模型路由与重试

- `src/lib/llm.ts` 统一解析候选端点：智能路由优先，未命中时回退到显式模型配置。
- `resolveSmartRouteCandidates()` 对指定 `custom:provider:model` 返回分级候选：
  1. 精确服务商 + 模型；
  2. 其他服务商的同名模型；
  3. 同任务类型的其他模型（兜底）。
- `src/lib/llm-retry.ts` 对错误分类：
  - 可重试：`rate_limit`、`timeout`、`network`、`upstream_5xx`；
  - 不重试但可换通道：`authentication`、`billing`、404；
  - 不换通道：`aborted`、400/422 等请求错误。
- 429 且存在其他候选时立即切换通道；否则按 `Retry-After` 或指数退避重试同一通道。
- 流式请求只有尚未输出 token/thinking/tool_call 时才允许重试或切换，避免重复内容。
- 重试/切换通过 SSE `retry` 事件通知前端；超过网关短等待上限时，错误事件携带 `retryAfter`，
  前端倒计时后自动发送「继续」从检查点恢复。

相关环境变量（可选）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LLM_MAX_ROUTE_ATTEMPTS` | 4 | 最多尝试的候选端点数 |
| `LLM_MAX_ATTEMPTS_PER_CANDIDATE` | 2 | 单候选最多尝试次数 |
| `LLM_RETRY_BASE_DELAY_MS` | 300 | 指数退避基数 |
| `LLM_RETRY_MAX_DELAY_MS` | 5000 | 单次退避上限 |
| `LLM_GATEWAY_MAX_ATTEMPTS` | 3 | 网关限流等待重试次数 |
| `LLM_GATEWAY_MAX_WAIT_MS` | 5000 | 网关限流最长等待 |

## 断点与恢复

- `hermesChatStream()` 在工具轮次之间、异常与取消时保存 `StreamSnapshot` 到 `streamCheckpoint`。
- 纯文本生成中断时，快照会把已生成部分与「继续输出、不要重复」指令写入上下文。
- `POST /api/conversations/[id]/messages/stream` 接受 `resume: true` 或内容「继续」恢复；
  HITL 审批通过后同样通过该检查点继续执行原工具。
- 流式路由最长生命周期为 300 秒，避免长任务被 120 秒截断。
- 任务循环（`src/lib/task-loop.ts`）单次最多 100 轮；可重试错误会把循环置为 `paused`
  并保留 `currentTurn`/`result`，通过 `POST /api/task-loops/[id]/resume` 继续。
- 服务重启时 `recoverInterruptedTaskLoops()` 把 `running` 改为 `paused`，不再直接标为失败。

## 前端流消费

- `src/lib/sse-client.ts` 提供统一的 SSE 解析与消费器，单聊与群聊共用，避免重复分帧逻辑。
- 单聊：`retry` 事件提示路由重试；429/可重试错误自动倒计时恢复；支持停止、重发、重新生成/继续。
- 群聊：同样消费 `retry` 与错误事件，按 `agentId` 路由 token 到对应智能体消息。
- Personal Agent 工作台通过 `PersonalCommandBar` 直接创建会话并携带提示词进入聊天视图，
  复用同一套流式执行、授权策略与恢复能力。
