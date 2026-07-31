# Knowledge Base (知识库)

知识库是 T-agent 的持久化知识管理系统，支持 RAG (检索增强生成) 检索和跨智能体 Shared Selective Memory。

## 什么是 Knowledge Base？

Knowledge Base 存储结构化知识条目，包括标题、分类、标签、Markdown 内容和自动计算的摘要。在对话构建上下文时，相关条目通过关键词搜索注入系统提示词，提供检索增强生成能力。

**关键特征**:
- Markdown 格式富文本内容，详情默认按 GitHub Flavored Markdown 渲染
- 自动计算摘要和字数
- 按 agentId 隔离查询（每个 Agent 可见自己创建的 + 同 tag 的 + 全局条目）
- Shared Selective Memory: 同 tag 智能体知识条目自动可见
- 经验自动升华: 累计 3 条以上经验记忆时可自动创建知识条目

## 代码位置

| 方面 | 位置 |
|------|------|
| 模型定义 | `prisma/schema.prisma` KnowledgeBase 模型 |
| 业务逻辑 | `src/lib/knowledge.ts` (322 行) |
| API 端点 | `src/app/api/knowledge/route.ts`, `src/app/api/knowledge/[id]/route.ts` |
| 上下文构建 | `src/lib/knowledge.ts:buildKnowledgeContext()` |
| 前端视图 | `src/components/views/knowledge-view.tsx` |
| 自动升华 | `src/lib/hermes.ts:promoteExperienceToKnowledge()` |

## 结构

```typescript
model KnowledgeBase {
  id          String   @id @default(uuid())
  title       String
  description String?
  category    String?  // 分类: "AI进化论", "技术文档", "开发经验" 等
  tags        String?
  content     String   // Markdown 格式
  summary     String?  // 自动生成摘要
  source      String?  // 来源: "manual", "agent", "import"
  sourceUrl   String?
  wordCount   Int      @default(0)
  status      String   @default("published")  // draft | published | archived
  agentId     String?  // 关联智能体
  createdBy   String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}
```

### 关键字段

| 字段 | 类型 | 描述 | 约束 |
|------|------|------|------|
| `category` | `string` | 分类 | 支持中文分类名称 |
| `content` | `string` | Markdown 正文 | 富文本 |
| `summary` | `string` | 自动摘要 | 创建时由 `createKnowledge()` 自动生成 |
| `wordCount` | `int` | 字数统计 | 创建时自动计算 |
| `source` | `string` | 来源 | manual / agent / import |
| `agentId` | `string` | 关联智能体 | 为 null 时表示全局条目 |
| `status` | `string` | 状态 | draft / published / archived |

## RAG 上下文构建

```mermaid
flowchart LR
    Query["用户查询"] --> Search["searchKnowledge(query)"]
    Search --> AgentKB["Agent 专属条目"]
    Search --> SharedKB["同 tag 智能体条目"]
    Search --> GlobalKB["全局条目 (agentId=null)"]
    AgentKB --> Sort["按相关度排序"]
    SharedKB --> Sort
    GlobalKB --> Sort
    Sort --> Format["格式化上下文文本"]
    Format --> Inject["注入系统提示词"]
```

### 搜索范围

`searchKnowledge(agentId, query)` 按以下优先级检索:
1. 当前 agentId 创建的条目
2. 同 tag 智能体创建的条目 (Shared Selective Memory)
3. 全局条目 (agentId = null)

## 不变量

1. **自动摘要**: 创建和更新时自动计算 `summary` (取前 200 字符)
2. **自动字数**: 创建和更新时自动计算 `wordCount`
3. **查询隔离**: 搜索和列表 API 按 agentId 隔离，确保数据安全
4. **经验升学**: `promoteExperienceToKnowledge()` 仅当累计 >= 3 条未整合经验且总重要性 >= 2.0 时触发
5. **Markdown 展示**: 知识库详情查看模式使用 `react-markdown` 和 `remark-gfm` 渲染正文；编辑模式保留 Monaco Markdown 编辑器

## 生命周期

```mermaid
stateDiagram-v2
    [*] --> Draft: create()
    Draft --> Published: publish
    Draft --> Draft: update
    Published --> Archived: archive
    Published --> Published: update
    Published --> Draft: unpublish
    Archived --> Published: restore
    Draft --> Deleted: delete
    Published --> Deleted: delete
    Archived --> Deleted: delete
    Deleted --> [*]
```
