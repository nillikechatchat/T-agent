# Agent (智能体)

智能体是 T-agent 平台的核心实体。每个 Agent 代表一个可独立运行的 AI 助手，拥有自己的系统提示词、模型配置、运行时适配和记忆系统。

## 什么是 Agent？

Agent 是平台中执行对话、任务和自动化的基本单元。每个 Agent 具有独立的配置空间（personality、rules、system_prompt、capabilities），通过 Hermes 运行时统一编排 LLM 调用。

**关键特征**:
- 独立的系统提示词和人格配置
- 可选的人格进化 (Pi-Agent) 机制
- 5 类记忆存储 (短期/长期/情景/语义/偏好)
- 独立的文件工作空间
- 支持关联技能 (Skill)、MCP 工具和自定义 LLM 服务商

## 代码位置

| 方面 | 位置 |
|------|------|
| 模型定义 | `prisma/schema.prisma` Agent 模型 |
| CRUD | `src/app/api/agents/route.ts`, `src/app/api/agents/[id]/route.ts` |
| 业务逻辑 | `src/lib/agents.ts`, `src/lib/agent-config.ts` |
| 人格设计 | `src/lib/agent-factory.ts`, `src/lib/agent-factory-shared.ts` |
| 配置管理 | `src/lib/agent-config.ts` (5 个配置文件) |
| 前端视图 | `src/components/views/agents-view.tsx` |
| 测试 | `tests/agent-config.test.ts` |

## 结构

```typescript
model Agent {
  id            String   @id @default(uuid())
  name          String
  description   String?
  type          String   @default("general")
  systemPrompt  String?
  model         String?
  temperature   Float    @default(0.7)
  maxTokens     Int      @default(4096)
  runtime       String   @default("built-in")
  capabilities  String?  // JSON 数组
  tags          String?  // 逗号分隔标签 (用于 Shared Selective Memory)
  successRate   Float    @default(1.0)
  parentId      String?  // 父智能体 (fork)
  workspacePath String?  // 工作空间根目录
  createdBy     String?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
}
```

### 关键字段

| 字段 | 类型 | 描述 | 约束 |
|------|------|------|------|
| `type` | `string` | 智能体类型 | general, hunter, pi, task 等 |
| `runtime` | `string` | 运行时模式 | built-in, hermes, openclaw, kimi-code 等 7 种 |
| `tags` | `string` | 标签（逗号分隔） | 用于 Shared Selective Memory 跨智能体共享 |
| `capabilities` | `string` | 能力列表 (JSON) | 如 `["code","web-search"]` |
| `successRate` | `float` | 运行成功率 | 0-1，每次运行后更新 |
| `parentId` | `string` | 父智能体 | fork 来源 |

## 不变量

1. **模型解析链**: 智能体 model > 平台默认模型 > FALLBACK_MODEL 回退
2. **配置版本快照**: 更新 model/temperature/maxTokens/systemPrompt 时自动保存版本，保留最近 20 个
3. **数据隔离**: 所有关联数据 (记忆/梦境/对话/任务) 按 agentId 隔离
4. **首次初始化**: GET /api/agents 首次调用时，如数据库为空，自动创建 9 个默认智能体模板

## AI 设计工厂

智能体管理视图的“AI 设计智能体”入口会调用受会话保护的 `/api/agent-factory`。工厂将用户的想法、领域和场景交给当前已配置模型，生成受类型、温度、关键规则和推荐技能白名单约束的人格设计。用户确认预览后，前端复用 `/api/agents` 创建智能体，并通过 `/api/agents/[id]/skills` 绑定推荐技能。

## 生命周期

```mermaid
stateDiagram-v2
    [*] --> Active: create()
    Active --> Active: update()
    Active --> Paused: deactivate()
    Paused --> Active: activate()
    Active --> Deleted: delete()
    Deleted --> [*]
```

### 配置生命周期

每次配置变更自动触发版本快照:
```
初始创建 → v1 快照 → 修改配置 → v2 快照 → ... → v20 后覆盖最旧
```

版本回滚时: 当前配置 → vN 快照 (保存为新版本) → 应用目标快照。

## 关系

```mermaid
erDiagram
    Agent ||--o{ Conversation : has
    Agent ||--o{ Task : owns
    Agent ||--o{ Memory : stores
    Agent ||--o{ Dream : dreams
    Agent ||--o{ AgentRun : logs
    Agent ||--o{ AgentVersion : versions
    Agent ||--o{ AgentSkill : associates
    Agent ||--o{ KnowledgeBase : contributes
    Agent ||--o{ SubagentTask : delegates
```

| 关联概念 | 关系 | 描述 |
|---------|------|------|
| Conversation | 拥有 | 每个 Agent 可创建多个对话 |
| Task | 拥有 | 每个 Agent 可创建多个定时/即时任务 |
| Memory | 存储 | 每个 Agent 最多 500 条记忆 |
| Dream | 执行 | 做梦机制处理 Agent 记忆 |
| Skill | 关联 | 通过 AgentSkill 多对多关联 |
| KnowledgeBase | 贡献 | 经验沉淀可升级为知识库条目 |

## 内置智能体模板

| 名称 | 类型 | 描述 |
|------|------|------|
| Atlas | general | 通用助手，处理日常对话和简单任务 |
| Scholar | general | 知识型助手，擅长分析和研究 |
| Forge | general | 开发型助手，代码生成和技术方案 |
| Insight | general | 洞察型助手，数据分析与可视化 |
| Muse | general | 创意型助手，内容生成和文案 |
| Nexus | general | 协调型助手，任务分配和调度 |
| Hermes | general | 底座运行时智能体，管理工具集和执行 |
| Pi | pi | 人格进化智能体，自我优化和对话评分 |
| AI捕手 | hunter | 信息捕手，自动追踪 AI 资讯和论文 |
