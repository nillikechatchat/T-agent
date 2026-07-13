# prisma/ - 数据库

SQLite 数据库，通过 Prisma ORM 管理 27 个数据模型。使用 WAL 模式支持并发读写。

## 概述

T-agent 使用 SQLite 作为数据库，单文件部署，无需额外数据库服务。Prisma ORM 提供类型安全的查询接口和迁移管理。

**关键特征**:
- 27 个数据模型，覆盖智能体、对话、记忆、工作流、知识库等全部业务
- 级联删除确保数据完整性
- Prisma 客户端通过 `src/lib/db.ts` 全局单例访问

## 模型列表

| 序号 | 模型 | 用途 | 关联 |
|------|------|------|------|
| 1 | User | 用户账户 | 1:N Session |
| 2 | Session | 会话持久化 | N:1 User |
| 3 | Agent | 智能体 | 1:N Conversation, Task, Memory, Dream, AgentRun, AgentVersion, AgentSkill, KnowledgeBase |
| 4 | Memory | 智能体记忆 | N:1 Agent |
| 5 | Dream | 梦境记录 | N:1 Agent |
| 6 | AgentVersion | 配置版本快照 | N:1 Agent |
| 7 | Conversation | 对话会话 | 1:N Message, N:1 Agent |
| 8 | Message | 对话消息 | N:1 Conversation |
| 9 | Task | 任务 | N:1 Agent |
| 10 | AgentRun | 运行历史 | N:1 Agent |
| 11 | StreamCheckpoint | 流式中断检查点 | (agentId+conversationId 唯一) |
| 12 | NewsArticle | 新闻文章 | - |
| 13 | Paper | 学术论文 | - |
| 14 | Workflow | 工作流定义 | 1:N WorkflowNode, WorkflowEdge, WorkflowRun |
| 15 | WorkflowRun | 工作流执行历史 | N:1 Workflow |
| 16 | WorkflowNode | 工作流节点 | N:1 Workflow |
| 17 | WorkflowEdge | 工作流边 | N:1 Workflow |
| 18 | Setting | 键值设置 | - |
| 19 | CustomProvider | 自定义 LLM 服务商 | - |
| 20 | ModelPricing | 模型价格配置 | - |
| 21 | GroupConversation | 群聊会话 | 1:N GroupMessage |
| 22 | GroupMessage | 群聊消息 | N:1 GroupConversation |
| 23 | Skill | 技能 | N:M Agent (via AgentSkill) |
| 24 | AgentSkill | Agent-Skill 关联 | N:1 Agent, Skill |
| 25 | McpServer | MCP 服务器配置 | - |
| 26 | ToolGuardRule | 工具安全规则 | - |
| 27 | TaskLoop | 任务循环控制 | - |
| 28 | SubagentTask | 子智能体任务 | - |
| 29 | KnowledgeBase | 知识库条目 | N:1 Agent |

## 关系图

```mermaid
erDiagram
    User ||--o{ Session : has
    Agent ||--o{ Conversation : has
    Conversation ||--o{ Message : contains
    Agent ||--o{ Task : owns
    Agent ||--o{ AgentRun : logs
    Agent ||--o{ AgentVersion : versions
    Agent ||--o{ Memory : stores
    Agent ||--o{ Dream : dreams
    Agent ||--o{ KnowledgeBase : contributes
    Agent ||--o{ AgentSkill : associates
    Skill ||--o{ AgentSkill : used_by
    Workflow ||--o{ WorkflowNode : contains
    Workflow ||--o{ WorkflowEdge : connects
    Workflow ||--o{ WorkflowRun : executes
    GroupConversation ||--o{ GroupMessage : contains
```

## 数据库访问

### 客户端单例

```typescript
// src/lib/db.ts
import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }
export const db = globalForPrisma.prisma || new PrismaClient()
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
```

### 查询模式

所有数据查询必须按 `agentId` 隔离：

```typescript
const conversations = await db.conversation.findMany({
  where: { agentId },
  include: { messages: { orderBy: { createdAt: 'asc' } } }
});
```

## 迁移管理

### 命令

```bash
bun run db:generate    # 生成 Prisma 客户端
bun run db:push        # 直接推送 schema 到数据库
bun run db:migrate     # 创建 Prisma 迁移文件
bun run db:reset       # 重置数据库 (删除所有数据)
```

### 开发流程

1. 修改 `prisma/schema.prisma`
2. 运行 `bun run db:generate` 生成客户端
3. 运行 `bun run db:push` 推送变更 (开发环境)
4. 或在生产环境使用 `bun run db:migrate` 创建迁移

## 测试 Mock

测试中数据库通过 `tests/setup.ts` 全量 mock：

```typescript
vi.mock('@/lib/db', () => ({
  db: {
    agent: { findMany: vi.fn(), create: vi.fn(), ... },
    task: { findMany: vi.fn(), ... },
    // ... 所有 27 个模型
  }
}));
```

## 配置

```prisma
datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")  // 默认 file:./db/custom.db
}
```

数据库文件存储在项目根目录的 `db/` 子目录中，可通过 `DATABASE_URL` 环境变量自定义路径。
