# 知识库渲染、任务启动与工具循环控制

Feature Name: knowledge-task-loop-control
Updated: 2026-07-31

## Description

知识库详情复用项目既有 Markdown 渲染依赖展示内容。任务卡片为即时和定时任务提供统一启动按钮。Hermes 内建运行时和 SDK 运行时共享工具循环观测逻辑，仅在连续重复的调用与结果表明没有新进展时停止。

## Architecture

```mermaid
flowchart LR
    User["用户"] --> Knowledge["知识库查看"]
    Knowledge --> Markdown["Markdown 渲染"]
    User --> Task["任务启动"]
    Task --> RunApi["任务运行接口"]
    RunApi --> Scheduler["任务调度器"]
    User --> Hermes["Hermes 工具循环"]
    Hermes --> Progress["循环进展检测"]
    Progress --> Tool["执行工具"]
    Progress --> Stop["重复循环停止"]
```

## Components and Interfaces

### 知识库视图

`knowledge-view.tsx` 在详情查看模式使用 `ReactMarkdown` 和 `remarkGfm` 渲染正文。组件只接受字符串内容，Markdown 库保持默认转义行为，链接保留安全的 `target` 与 `rel` 属性。

### 任务视图

`TaskCard` 接收已有的 `onRun` 和 `running` 属性。启动按钮始终可见，运行中状态复用现有 `runningTaskId`，接口保持 `POST /api/tasks/[id]/run`。

### 工具循环进展检测

新增纯 TypeScript 模块管理循环观测。每轮工具执行结束后，将工具名、稳定序列化参数、执行成功状态、输出和错误组成观测项。连续三项完全一致时返回停止原因。内建 Hermes 流式循环与 Hermes SDK 运行时调用同一检测器。

## Data Models

工具循环观测只存在于单次执行内存，不写入数据库。

```typescript
interface ToolLoopObservation {
  signature: string
}
```

## Correctness Properties

1. 任何变化的工具名、参数、成功状态、输出或错误都会重置重复计数。
2. 连续三个完全相同的观测项产生明确停止原因。
3. 停止循环后 Hermes 仍发送最终 `done` 事件。
4. 任务启动复用现有授权检查和任务状态更新。

## Error Handling

- Markdown 内容为空时显示现有空内容提示。
- 任务启动失败时由现有 API 错误响应和前端 toast 展示失败原因。
- 工具循环检测只处理已完成工具结果，检测逻辑故障不阻塞工具执行。

## Test Strategy

- 为循环检测覆盖重复三次停止、参数变化继续、结果变化继续。
- 保留 Hermes 快照和 SSE 类型测试，确保移除固定轮次数后接口可编译。
- 运行 TypeScript 检查、Vitest、lint 和生产构建。

## References

[^1]: (src/components/views/knowledge-view.tsx#L800) - 知识库详情内容预览。
[^2]: (src/components/views/tasks-view.tsx#L740) - 手动启动任务逻辑。
[^3]: (src/lib/hermes.ts#L1217) - 内建 Hermes 工具调用循环。
[^4]: (src/lib/runtime.ts#L493) - Hermes SDK ReAct 循环。
