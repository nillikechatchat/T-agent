# 多租户安全加固设计

Feature Name: tenant-security-hardening
Updated: 2026-07-21

## 描述

本设计将会话身份验证、Agent 所有权校验和资源访问约束收敛为可复用的服务端边界。范围覆盖 Agent 派生资源、工作区文件操作、通知 SSE、对话 SSE 和 GitHub Actions 质量门禁。

平台沿用现有 Prisma `Agent.createdBy` 数据模型和 `requireSession()` 会话验证，不新增表、不迁移数据、不改变管理员的跨租户管理权限。

## 架构

```mermaid
flowchart LR
    Client["客户端请求"] --> Route["API 路由"]
    Route --> Session["会话验证"]
    Session --> Access["Agent 访问授权"]
    Access --> Resource["资源查询或操作"]
    Resource --> Response["受限响应或 SSE 事件"]
    Access --> Denied["404 授权失败响应"]
```

每个带 Agent ID 或通过 Agent 关联资源的路由依次完成会话验证、资源所有权验证和业务处理。普通用户收到与资源缺失一致的 404 响应，管理员通过角色分支访问所有资源。

## 组件和接口

### Agent 访问授权

新增 `src/lib/agent-access.ts`，提供一个服务端复用函数：

```ts
type AuthorizedAgent = { id: string; createdBy: string | null }

async function requireAgentAccess(
  agentId: string,
  session: { userId: string; role: string },
): Promise<AuthorizedAgent | null>
```

函数使用 Prisma 查询 Agent，并执行以下规则：

- 管理员可获取存在的 Agent。
- 普通用户可获取 `createdBy` 等于会话用户 ID 的 Agent。
- 其他情况返回 `null`，调用路由统一映射为 404。

首批接入路由：

- `api/workspace` 与 `api/workspace/[agentId]`。
- `api/agents/[id]/memories`、`versions`、`stats`、`runtime-stats`。
- `api/group-chat/[id]/messages` 及 `messages/stream`。
- `api/workflows/run`。

### 工作区路径约束

`src/lib/workspace.ts` 接收经过授权的 Agent ID。路径函数采用 `path.resolve(workspacesRoot, agentId)`，并通过 `path.relative(workspacesRoot, resolvedPath)` 验证目录关系。

符号链接检查使用相同的相对路径算法。目标路径或父目录满足以下任一条件时，工作区函数抛出路径越界错误：

- 相对结果为 `..`。
- 相对结果以 `..${path.sep}` 开头。
- 相对结果为绝对路径。

### 通知 SSE

通知路由的 `GET` 接收 `NextRequest` 并调用 `requireSession()`。普通用户的查询条件通过该用户拥有的 Agent ID 构造；管理员沿用全局统计。SSE 控制器仅在授权完成后创建。

### 对话 SSE 终止

对话流定义局部 `finish()` 函数，确保一次请求最多发送一个 `done` 事件。输入错误、会话缺失、授权失败、模型错误和外围数据库错误调用该函数。

模型输出完成后先发送 `done`，再通过隔离的异步函数持久化消息、成本、运行记录和更新时间。异步持久化函数捕获异常并使用既有 logger 记录上下文。

### CI 质量门禁

工作流将测试命令切换为 `npm run test:coverage`，保持覆盖率产物与执行结果一致。安全审计移除容错退出和 `continue-on-error`，并追加每周计划触发器。敏感信息检测保持失败阻断语义。

## 数据模型

现有数据模型满足本功能，无需 Prisma 迁移。

| 模型 | 使用字段 | 作用 |
|---|---|---|
| `Agent` | `id`, `createdBy` | Agent 所有权验证 |
| `Conversation` | `agentId`, `createdBy` | 对话与流式消息授权 |
| `GroupConversation` | `id`, `createdBy` | 群聊消息授权 |
| `Task` | `agentId` | 通知数据范围 |
| `AgentRun` | `agentId` | 通知与统计数据范围 |

## 正确性属性

1. 普通用户的数据库查询结果不包含归属于其他用户 Agent 的派生资源。
2. 管理员访问范围包含全部存在的 Agent 资源。
3. 每个工作区文件系统操作的实际目标路径位于对应 Agent 工作区根目录内。
4. 每个成功建立的通知 SSE 流关联一个已验证会话。
5. 每个已建立的对话 SSE 流在结束前发送恰好一个 `done` 事件。
6. 持久化失败不会改变已发送的成功流式终止事件。

## 错误处理

| 场景 | HTTP 或 SSE 响应 | 服务端行为 |
|---|---|---|
| 会话缺失或无效 | HTTP 401 | 终止路由处理 |
| Agent 资源缺失或无权访问 | HTTP 404 | 避免返回归属信息 |
| 工作区路径越界 | HTTP 400 | 拒绝文件系统操作 |
| 通知流查询失败 | SSE error | 保留心跳，记录错误 |
| 对话流业务错误 | SSE error 后 SSE done | 关闭控制器 |
| 后台持久化失败 | 已发送 SSE done | 记录结构化错误 |
| CI 安全审计失败 | 失败作业 | 阻止合并门禁通过 |

## 测试策略

- 为 `requireAgentAccess()` 编写单元测试，覆盖资源所有者、管理员、资源缺失和跨用户访问。
- 为工作区路径函数编写单元测试，覆盖有效 ID、`..`、绝对路径、同前缀相邻目录和符号链接。
- 为所有接入路由编写集成测试，验证普通用户得到 404、管理员得到成功响应。
- 为通知 SSE 编写测试，验证无效会话返回 401，普通用户的 Prisma 查询包含拥有 Agent 的过滤条件。
- 为对话 SSE 编写测试，验证资源缺失与授权失败都输出 `error` 和单个 `done`。
- 为完成后的持久化失败编写测试，验证客户端先收到 `done`。
- 在 CI 中执行 lint、覆盖率测试、构建和 high/critical 依赖审计。

## 参考

[^1]: (`src/lib/session-guard.ts`) - 会话验证接口。
[^2]: (`src/lib/workspace.ts:32`) - Agent 工作区根路径计算。
[^3]: (`src/app/api/conversations/[id]/messages/stream/route.ts:49`) - 提前终止流式对话分支。
[^4]: (`src/app/api/notifications/stream/route.ts:39`) - 通知流查询范围。
[^5]: (`.github/workflows/ci.yml:50`) - CI 测试与安全审计配置。
