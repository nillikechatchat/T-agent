# Memory & Dream (记忆与梦境)

记忆与梦境系统是 T-agent 智能体的"大脑"，负责知识的存储、检索、维护和离线优化。

## 什么是 Memory & Dream？

Memory 系统管理 5 种类型的智能体记忆（短期/长期/情景/语义/偏好），通过 Jaccard 相似度去重和时间衰减自动治理。Dream 系统在离线时对记忆进行整理、洞察、排练和清理。

**关键特征**:
- 5 类记忆覆盖完整认知模型
- Jaccard 相似度去重 (阈值 0.7)
- 时间衰减 (30 天未访问)
- 总量上限 500 条，超出时批次遗忘 50 条
- 4 种梦境类型对应不同整理策略
- LLM 驱动对话记忆提取
- Shared Selective Memory 跨智能体共享 (同 tag)

## 代码位置

| 方面 | 位置 |
|------|------|
| 记忆模块 | `src/lib/local-runtime.ts` (925 行) |
| 记忆上下文 | `src/lib/memory-context.ts` (91 行) |
| API 端点 | `src/app/api/agents/[id]/memories/route.ts` |
| 梦境 API | `src/app/api/agents/[id]/dreams/route.ts` |
| 前端视图 | `src/components/views/memory-view.tsx` |
| 前端统计 | `src/components/views/runtimes-section.tsx` |

## 记忆结构

```typescript
interface MemoryItem {
  id: string;
  agentId: string;
  type: MemoryType;       // short_term | long_term | episodic | semantic | preference
  category: string;       // experience, conversation, task, preference, dream_insight
  content: string;        // 5-2000 字符
  summary?: string;
  importance: number;     // 0-1
  accessCount: number;
  decay: number;          // 衰减系数
  source?: string;
  sourceId?: string;
  tags?: string;
  metadata?: any;
  consolidated: boolean;  // 是否已整合到知识库
  createdAt: Date;
  lastAccessed: Date;
}
```

## 5 种记忆类型

| 类型 | 用途 | 典型内容 |
|------|------|---------|
| `short_term` | 对话上下文 | 最近对话的关键信息 |
| `long_term` | 持久知识 | 用户偏好、积累的经验 |
| `episodic` | 事件记录 | 特定任务的成功/失败经验 |
| `semantic` | 概念知识 | 学习到的事实和概念 |
| `preference` | 用户偏好 | 风格偏好、常用配置 |

## 记忆治理

### 去重 (Deduplication)
Jaccard 相似度计算，阈值 0.7。当两条记忆相似度 >= 阈值时，保留 importance 较高的那条并删除另一条。

### 遗忘 (Forget)
触发条件: 总量 > 500。策略: 按 `(1 - importance) × decay` 排序，批次删除 50 条。时间衰减: 30 天未访问的记忆 decay 增加。

### 抗污染
创建时校验: 内容长度 5-2000 字符，过滤纯空格和单字符。

### 对话记忆提取
LLM 驱动: `extractFromConversation()` 分析对话内容，提取关键事实、偏好和任务信息，自动创建记忆条目。

## 4 种梦境类型

| 梦境 | 描述 | 触发方式 |
|------|------|---------|
| **consolidation** (整合) | 合并相似记忆，强化重要记忆 | 手动或调度器触发 |
| **insight** (洞察) | 从历史记忆中生成新洞察 (3-5 条) | 手动触发 |
| **rehearsal** (排练) | 复习重要记忆 (选 5 条强化) | 手动触发 |
| **nightmare** (噩梦) | 识别并清理低价值记忆 | 手动触发 |

梦境执行通过 LLM 分析记忆内容，生成结构化结果（整合摘要、洞察列表、排练记录或清理清单）。

## Shared Selective Memory (共享选择记忆)

通过 Agent 的 `tags` 字段实现跨智能体记忆共享:

- 同 tag 智能体的经验记忆 (importance >= 0.6, 最多 5 条) 自动出现在上下文构建中
- 前缀标记为 `[共享经验]`
- 知识库条目同 tag 共享 (前缀 `[共享]`)

## 数据流

```mermaid
flowchart LR
    Dialog["对话内容"] --> Extract["LLM 记忆提取"]
    Extract --> Create["create() 创建"]
    Create --> Dedup["deduplicate() 去重"]
    Dedup --> Forget["forget() 遗忘"]
    Forget --> Store["DB 存储"]

    Query["用户查询"] --> Retrieve["retrieve() 检索"]
    Retrieve --> Shared["Shared Selective Memory"]
    Shared --> Context["buildContext() 上下文"]
    Context --> LLM["LLM 调用"]

    Trigger["手动/调度器触发"] --> Dream["dream() 梦境"]
    Dream --> Insight["insight 洞察"]
    Dream --> Consolidation["consolidation 整合"]
    Insight --> Knowledge["升级为知识库条目"]
```
